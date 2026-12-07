import {
  BusEntity,
  CoordinatorPermissionEntity,
  dataStore,
  nextId,
  NotificationEntity,
  STATIC_COLLEGE_FEE,
  UserEntity
} from '../db/store';
import { sendFcmToUser } from './fcm.service';

export type CoordinatorPermissionKey =
  | 'can_control_trip'
  | 'can_manage_approvals'
  | 'can_manage_complaints'
  | 'can_manage_lost_found'
  | 'can_view_fee_receipts'
  | 'can_create_announcements'
  | 'can_manage_breakdowns'
  | 'can_view_emergencies';

export function getBusSeatSplit(bus: BusEntity) {
  const capacity = Number(bus.capacity) || 50;
  const staffSeats =
    typeof bus.staff_seats === 'number' && bus.staff_seats >= 0
      ? Math.min(bus.staff_seats, capacity)
      : Math.min(8, Math.floor(capacity * 0.15));
  const studentSeats =
    typeof bus.student_seats === 'number' && bus.student_seats >= 0
      ? Math.min(bus.student_seats, capacity)
      : Math.max(0, capacity - staffSeats);
  return { capacity, studentSeats, staffSeats };
}

export function getCoordinatorPermissions(coordinatorUserId: number): CoordinatorPermissionEntity {
  const coordProfile = dataStore.coordinatorProfiles.find(c => c.user_id === coordinatorUserId);
  const assignedBusId = coordProfile?.assigned_bus_id ?? null;

  const tripPerm = assignedBusId
    ? dataStore.tripPermissions.find(
        p => p.bus_id === assignedBusId && p.coordinator_user_id === coordinatorUserId
      )
    : dataStore.tripPermissions.find(p => p.coordinator_user_id === coordinatorUserId);

  let record = dataStore.coordinatorPermissions.find(
    p => p.coordinator_user_id === coordinatorUserId
  );

  if (!record) {
    record = {
      id: nextId(dataStore.coordinatorPermissions),
      coordinator_user_id: coordinatorUserId,
      can_control_trip: tripPerm ? Boolean(tripPerm.is_permitted) : false,
      can_manage_approvals: false,
      can_manage_complaints: true,
      can_manage_lost_found: true,
      can_view_fee_receipts: true,
      can_create_announcements: true,
      can_manage_breakdowns: true,
      can_view_emergencies: true,
      updated_by_admin_id: null,
      updated_at: new Date().toISOString()
    };
    dataStore.coordinatorPermissions.push(record);
  } else if (tripPerm) {
    record.can_control_trip = Boolean(tripPerm.is_permitted);
  }

  return record;
}

export function hasCoordinatorPermission(
  user: UserEntity,
  key: CoordinatorPermissionKey
): boolean {
  if (user.role === 'ADMIN') return true;
  if (user.role !== 'COORDINATOR') return false;
  const perms = getCoordinatorPermissions(user.id);
  return Boolean(perms[key]);
}

export function getCoordinatorAssignedBusId(userId: number): number | null {
  const cp = dataStore.coordinatorProfiles.find(c => c.user_id === userId);
  if (cp?.assigned_bus_id) return cp.assigned_bus_id;
  const bus = dataStore.buses.find(b => b.coordinator_user_id === userId);
  return bus?.id ?? null;
}

export function getUserAssignedBusId(user: UserEntity): number | null {
  if (user.role === 'STUDENT') {
    return dataStore.studentProfiles.find(s => s.user_id === user.id)?.assigned_bus_id ?? null;
  }
  if (user.role === 'STAFF') {
    return dataStore.staffProfiles.find(s => s.user_id === user.id)?.assigned_bus_id ?? null;
  }
  if (user.role === 'DRIVER') {
    const dp = dataStore.driverProfiles.find(d => d.user_id === user.id);
    if (dp?.assigned_bus_id) return dp.assigned_bus_id;
    return dataStore.buses.find(b => b.driver_user_id === user.id)?.id ?? null;
  }
  if (user.role === 'COORDINATOR') {
    return getCoordinatorAssignedBusId(user.id);
  }
  if (user.role === 'PARENT') {
    const link = dataStore.parentStudentLinks.find(l => l.parent_user_id === user.id);
    if (!link) return null;
    return dataStore.studentProfiles.find(s => s.user_id === link.student_user_id)?.assigned_bus_id ?? null;
  }
  return null;
}

export function pushNotification(params: {
  user_id: number;
  bus_id?: number | null;
  trip_id?: number | null;
  title: string;
  message: string;
  type: NotificationEntity['type'];
}) {
  const nowMs = Date.now();
  const isDuplicate = dataStore.notifications.some(n => {
    if (n.user_id !== params.user_id || n.type !== params.type) return false;
    if (params.trip_id && n.trip_id === params.trip_id && n.title === params.title) return true;
    const ageMs = nowMs - new Date(n.created_at).getTime();
    return ageMs >= 0 && ageMs < 60_000 && n.title === params.title && n.message === params.message;
  });
  if (isDuplicate) return;

  dataStore.notifications.unshift({
    id: nextId(dataStore.notifications),
    user_id: params.user_id,
    bus_id: params.bus_id ?? null,
    trip_id: params.trip_id ?? null,
    title: params.title,
    message: params.message,
    type: params.type,
    is_read: false,
    created_at: new Date().toISOString()
  });

  sendFcmToUser(params.user_id, params.title, params.message, {
    type: params.type,
    bus_id: params.bus_id ? String(params.bus_id) : '',
    trip_id: params.trip_id ? String(params.trip_id) : ''
  }).catch(() => null);
}

export function notifyAllAdmins(params: {
  bus_id?: number | null;
  trip_id?: number | null;
  title: string;
  message: string;
  type: NotificationEntity['type'];
  excludeUserId?: number;
}) {
  const admins = dataStore.users.filter(
    u => u.role === 'ADMIN' && u.is_active && u.id !== params.excludeUserId
  );
  for (const admin of admins) {
    pushNotification({
      user_id: admin.id,
      bus_id: params.bus_id ?? null,
      trip_id: params.trip_id ?? null,
      title: params.title,
      message: params.message,
      type: params.type
    });
  }
}

export function logAudit(params: {
  actor_user_id: number | null;
  action: string;
  target_type: string;
  target_id?: number | null;
  details: string;
  ip_address?: string | null;
}) {
  dataStore.auditLogs.unshift({
    id: nextId(dataStore.auditLogs),
    actor_user_id: params.actor_user_id,
    action: params.action,
    target_type: params.target_type,
    target_id: params.target_id ?? null,
    details: params.details,
    ip_address: params.ip_address ?? null,
    created_at: new Date().toISOString()
  });
}

export function buildFleetStats() {
  const seatTotals = dataStore.buses.reduce(
    (acc, b) => {
      const split = getBusSeatSplit(b);
      acc.totalCapacity += split.capacity;
      acc.totalStudentSeats += split.studentSeats;
      acc.totalStaffSeats += split.staffSeats;
      return acc;
    },
    { totalCapacity: 0, totalStudentSeats: 0, totalStaffSeats: 0 }
  );

  const pendingReceipts = dataStore.studentReceipts.filter(r => r.status === 'PENDING').length;
  const pendingStaff = dataStore.staffProfiles.filter(s => s.transport_status === 'PENDING').length;

  return {
    students: dataStore.users.filter(u => u.role === 'STUDENT' && u.is_active).length,
    staff: dataStore.users.filter(u => u.role === 'STAFF' && u.is_active).length,
    parents: dataStore.users.filter(u => u.role === 'PARENT' && u.is_active).length,
    drivers: dataStore.users.filter(u => u.role === 'DRIVER' && u.is_active).length,
    coordinators: dataStore.users.filter(u => u.role === 'COORDINATOR' && u.is_active).length,
    buses: dataStore.buses.length,
    activeBuses: dataStore.buses.filter(b => b.is_active).length,
    routes: dataStore.routes.length,
    totalCapacity: seatTotals.totalCapacity,
    totalStudentSeats: seatTotals.totalStudentSeats,
    totalStaffSeats: seatTotals.totalStaffSeats,
    allocatedStudentSeats: dataStore.studentProfiles.filter(s => s.fee_status === 'APPROVED').length,
    allocatedStaffSeats: dataStore.staffProfiles.filter(s => s.transport_status === 'APPROVED').length,
    activeTrips: dataStore.trips.filter(t => t.status === 'ACTIVE').length,
    pendingReceipts,
    pendingStaff,
    pendingApprovals: pendingReceipts + pendingStaff,
    staticCollegeFee: STATIC_COLLEGE_FEE,
    pendingComplaints: dataStore.complaints.filter(c => (c.approval_status || 'PENDING') === 'PENDING').length,
    openComplaints: dataStore.complaints.filter(c => c.status !== 'RESOLVED').length,
    openLostFound: dataStore.lostFound.filter(l => l.status === 'OPEN').length,
    activeBreakdowns: dataStore.breakdowns.filter(b => b.status !== 'RESOLVED').length,
    activeEmergencies: dataStore.emergencyAlerts.filter(e => e.status !== 'RESOLVED').length
  };
}

export function applyReceiptDecision(params: {
  reviewerId: number;
  reviewerRole: string;
  receiptId: number;
  decision: 'APPROVED' | 'REJECTED';
  busId?: number;
  rejectionReason?: string;
  ip?: string;
}) {
  const { reviewerId, reviewerRole, receiptId, decision, busId, rejectionReason, ip } = params;
  const receipt = dataStore.studentReceipts.find(r => r.id === receiptId);
  if (!receipt) return { error: 'Fee receipt not found.', status: 404 as const };

  receipt.status = decision;
  receipt.reviewed_by_admin_id = reviewerId;
  receipt.reviewed_at = new Date().toISOString();
  receipt.rejection_reason =
    decision === 'REJECTED' ? rejectionReason || 'Incomplete details or invalid receipt' : null;

  const profile = dataStore.studentProfiles.find(s => s.id === receipt.student_profile_id);
  if (profile) {
    profile.fee_status = decision;
    profile.rejection_reason = receipt.rejection_reason;

    let assignedBus = null;
    if (decision === 'APPROVED') {
      assignedBus =
        (busId ? dataStore.buses.find(b => b.id === busId) : null) ||
        (profile.assigned_bus_id ? dataStore.buses.find(b => b.id === profile.assigned_bus_id) : null) ||
        dataStore.buses.find(b => b.is_active) ||
        dataStore.buses[0] ||
        null;
      if (assignedBus) {
        const seatSplit = getBusSeatSplit(assignedBus);
        const currentStudents = dataStore.studentProfiles.filter(
          s => s.assigned_bus_id === assignedBus!.id && s.fee_status === 'APPROVED' && s.id !== profile.id
        ).length;
        const currentStaff = dataStore.staffProfiles.filter(
          s => s.assigned_bus_id === assignedBus!.id && s.transport_status === 'APPROVED'
        ).length;
        if (currentStudents + currentStaff >= seatSplit.capacity || currentStudents >= seatSplit.studentSeats) {
          receipt.status = 'PENDING';
          receipt.reviewed_by_admin_id = null;
          receipt.reviewed_at = null;
          return {
            error: `Bus ${assignedBus.bus_number} has reached its student seat capacity (${currentStudents}/${seatSplit.studentSeats} student seats, ${currentStudents + currentStaff}/${seatSplit.capacity} total). Allocate another bus first.`,
            status: 409 as const
          };
        }
        profile.assigned_bus_id = assignedBus.id;
        if (assignedBus.route_id && !profile.assigned_route_id) {
          profile.assigned_route_id = assignedBus.route_id;
        }
      }
      profile.can_reupload_receipt = false;
    }

    const studentUser = dataStore.users.find(u => u.id === profile.user_id);

    pushNotification({
      user_id: profile.user_id,
      bus_id: profile.assigned_bus_id,
      title: decision === 'APPROVED' ? 'Bus Fee Approved ✅' : 'Bus Fee Rejected ❌',
      message:
        decision === 'APPROVED'
          ? `Your transport fee receipt has been approved for Bus ${assignedBus?.bus_number || 'Assigned Bus'}! Live bus tracking is now active.`
          : `Your fee receipt was rejected: ${receipt.rejection_reason}.`,
      type: 'FEE_STATUS'
    });

    if (decision === 'APPROVED' && assignedBus) {
      // Notify linked parents
      for (const link of dataStore.parentStudentLinks.filter(l => l.student_user_id === profile.user_id)) {
        pushNotification({
          user_id: link.parent_user_id,
          bus_id: assignedBus.id,
          title: 'Child Bus Fee Approved ✅',
          message: `${studentUser?.full_name || 'Your child'} has been approved for Bus ${assignedBus.bus_number}.`,
          type: 'FEE_STATUS'
        });
      }

      // Notify assigned Driver and Coordinator of the updated sorted student roster
      if (assignedBus.driver_user_id) {
        pushNotification({
          user_id: assignedBus.driver_user_id,
          bus_id: assignedBus.id,
          title: 'Student Added to Bus Roster 📋',
          message: `${studentUser?.full_name || 'Student'} (${studentUser?.phone || ''}) approved for ${assignedBus.bus_number} • Pickup: ${profile.pickup_point}.`,
          type: 'GENERAL'
        });
      }
      if (assignedBus.coordinator_user_id) {
        pushNotification({
          user_id: assignedBus.coordinator_user_id,
          bus_id: assignedBus.id,
          title: 'Student Added to Bus Roster 📋',
          message: `${studentUser?.full_name || 'Student'} (${studentUser?.phone || ''}) approved for ${assignedBus.bus_number} • Pickup: ${profile.pickup_point}.`,
          type: 'GENERAL'
        });
      }
    }
  }

  logAudit({
    actor_user_id: reviewerId,
    action: decision === 'APPROVED' ? 'APPROVE_FEE_RECEIPT' : 'REJECT_FEE_RECEIPT',
    target_type: 'STUDENT_RECEIPT',
    target_id: receipt.id,
    details: `${reviewerRole} ${decision} fee receipt #${receipt.id} for student profile #${profile?.id || 'Unknown'}.`,
    ip_address: ip
  });

  dataStore.saveToDisk();
  return { receipt };
}

export function applyStaffDecision(params: {
  reviewerId: number;
  reviewerRole: string;
  staffProfileId: number;
  decision: 'APPROVED' | 'REJECTED';
  busId?: number;
  reason?: string;
  ip?: string;
}) {
  const { reviewerId, reviewerRole, staffProfileId, decision, busId, reason, ip } = params;
  const profile = dataStore.staffProfiles.find(s => s.id === staffProfileId);
  if (!profile) return { error: 'Staff request not found.', status: 404 as const };

  const targetBusId = busId || profile.assigned_bus_id || dataStore.buses[0]?.id;
  const bus = targetBusId ? dataStore.buses.find(b => b.id === targetBusId) : null;

  if (decision === 'APPROVED' && bus) {
    const seatSplit = getBusSeatSplit(bus);
    const currentStudents = dataStore.studentProfiles.filter(
      s => s.assigned_bus_id === bus.id && s.fee_status === 'APPROVED'
    ).length;
    const currentStaff = dataStore.staffProfiles.filter(
      s => s.assigned_bus_id === bus.id && s.transport_status === 'APPROVED' && s.id !== profile.id
    ).length;
    if (currentStudents + currentStaff >= seatSplit.capacity || currentStaff >= seatSplit.staffSeats) {
      return {
        error: `Bus ${bus.bus_number} has reached its staff seat capacity (${currentStaff}/${seatSplit.staffSeats} staff seats, ${currentStudents + currentStaff}/${seatSplit.capacity} total). Allocate another bus first.`,
        status: 409 as const
      };
    }
  }

  profile.transport_status = decision;
  if (decision === 'APPROVED' && bus) {
    profile.assigned_bus_id = bus.id;
    if (bus.route_id && !profile.assigned_route_id) profile.assigned_route_id = bus.route_id;
    const staffUser = dataStore.users.find(u => u.id === profile.user_id);
    if (bus.coordinator_user_id) {
      pushNotification({
        user_id: bus.coordinator_user_id,
        bus_id: bus.id,
        title: 'Staff Added to Bus Roster 📋',
        message: `${staffUser?.full_name || 'Staff'} (${staffUser?.phone || ''}) approved for ${bus.bus_number} • Pickup: ${profile.pickup_point}.`,
        type: 'GENERAL'
      });
    }
  }

  pushNotification({
    user_id: profile.user_id,
    bus_id: profile.assigned_bus_id,
    title: decision === 'APPROVED' ? 'Staff Transport Approved ✅' : 'Staff Transport Rejected ❌',
    message:
      decision === 'APPROVED'
        ? `Your staff transport request is approved for ${bus?.bus_number || 'assigned bus'}.`
        : `Your staff transport request was rejected.${reason ? ` Reason: ${reason}` : ''}`,
    type: 'FEE_STATUS'
  });

  logAudit({
    actor_user_id: reviewerId,
    action: decision === 'APPROVED' ? 'APPROVED_STAFF_TRANSPORT' : 'REJECTED_STAFF_TRANSPORT',
    target_type: 'STAFF_PROFILE',
    target_id: profile.id,
    details: `${reviewerRole} ${decision} staff transport for user #${profile.user_id}${
      bus ? ` on ${bus.bus_number}` : ''
    }.`,
    ip_address: ip
  });

  dataStore.saveToDisk();
  return { profile };
}

export function validateDriverAssignment(
  driverUserId: number,
  targetBusId?: number | null
): { valid: boolean; error?: string; status?: 400 | 404 | 409 } {
  const user = dataStore.users.find(u => u.id === driverUserId);
  if (!user) {
    return { valid: false, error: 'Selected driver user not found.', status: 404 };
  }
  if (user.role !== 'DRIVER') {
    return { valid: false, error: `${user.full_name} is not a DRIVER account.`, status: 400 };
  }
  if (!user.is_active) {
    return { valid: false, error: `Driver ${user.full_name} is currently inactive/unavailable.`, status: 400 };
  }

  const conflictingBus = dataStore.buses.find(
    b => b.id !== targetBusId && b.driver_user_id === driverUserId
  );
  if (conflictingBus) {
    return {
      valid: false,
      error: `Driver ${user.full_name} is already assigned to Bus ${conflictingBus.bus_number}. Unassign them first or select an available driver.`,
      status: 409
    };
  }

  const dp = dataStore.driverProfiles.find(d => d.user_id === driverUserId);
  if (dp?.assigned_bus_id && dp.assigned_bus_id !== targetBusId) {
    const otherBus = dataStore.buses.find(b => b.id === dp.assigned_bus_id);
    if (otherBus) {
      return {
        valid: false,
        error: `Driver ${user.full_name} is already allocated to Bus ${otherBus.bus_number}.`,
        status: 409
      };
    }
  }

  return { valid: true };
}

export function validateCoordinatorAssignment(
  coordinatorUserId: number,
  targetBusId?: number | null
): { valid: boolean; error?: string; status?: 400 | 404 | 409 } {
  const user = dataStore.users.find(u => u.id === coordinatorUserId);
  if (!user) {
    return { valid: false, error: 'Selected coordinator user not found.', status: 404 };
  }
  if (user.role !== 'COORDINATOR') {
    return { valid: false, error: `${user.full_name} is not a COORDINATOR account.`, status: 400 };
  }
  if (!user.is_active) {
    return { valid: false, error: `Coordinator ${user.full_name} is currently inactive/unavailable.`, status: 400 };
  }

  const conflictingBus = dataStore.buses.find(
    b => b.id !== targetBusId && b.coordinator_user_id === coordinatorUserId
  );
  if (conflictingBus) {
    return {
      valid: false,
      error: `Coordinator ${user.full_name} is already assigned to Bus ${conflictingBus.bus_number}. A coordinator cannot be assigned to multiple buses simultaneously.`,
      status: 409
    };
  }

  const cp = dataStore.coordinatorProfiles.find(c => c.user_id === coordinatorUserId);
  if (cp?.assigned_bus_id && cp.assigned_bus_id !== targetBusId) {
    const otherBus = dataStore.buses.find(b => b.id === cp.assigned_bus_id);
    if (otherBus) {
      return {
        valid: false,
        error: `Coordinator ${user.full_name} is already assigned to Bus ${otherBus.bus_number}.`,
        status: 409
      };
    }
  }

  return { valid: true };
}

export function assignDriverToBus(bus: BusEntity, newDriverUserId: number | null): { previousDriverId: number | null } {
  const previousDriverId = bus.driver_user_id ?? null;

  // Clear previous driver's profile if changing
  if (previousDriverId && previousDriverId !== newDriverUserId) {
    const prevDp = dataStore.driverProfiles.find(d => d.user_id === previousDriverId);
    if (prevDp && prevDp.assigned_bus_id === bus.id) {
      prevDp.assigned_bus_id = null;
      prevDp.assigned_route_id = null;
    }
  }

  // Also clear any stray driverProfile pointing to this bus
  for (const dp of dataStore.driverProfiles) {
    if (dp.assigned_bus_id === bus.id && dp.user_id !== newDriverUserId) {
      dp.assigned_bus_id = null;
      dp.assigned_route_id = null;
    }
  }

  bus.driver_user_id = newDriverUserId;
  if (newDriverUserId) {
    let dp = dataStore.driverProfiles.find(d => d.user_id === newDriverUserId);
    if (!dp) {
      dp = {
        id: nextId(dataStore.driverProfiles),
        user_id: newDriverUserId,
        assigned_bus_id: bus.id,
        assigned_route_id: bus.route_id ?? null,
        license_number: 'PENDING'
      };
      dataStore.driverProfiles.push(dp);
    } else {
      dp.assigned_bus_id = bus.id;
      dp.assigned_route_id = bus.route_id ?? null;
    }
  }

  return { previousDriverId };
}

export function assignCoordinatorToBus(
  bus: BusEntity,
  newCoordUserId: number | null
): { previousCoordinatorId: number | null } {
  const previousCoordinatorId = bus.coordinator_user_id ?? null;

  if (previousCoordinatorId && previousCoordinatorId !== newCoordUserId) {
    const prevCp = dataStore.coordinatorProfiles.find(c => c.user_id === previousCoordinatorId);
    if (prevCp && prevCp.assigned_bus_id === bus.id) {
      prevCp.assigned_bus_id = null;
      prevCp.assigned_route_id = null;
    }
  }

  for (const cp of dataStore.coordinatorProfiles) {
    if (cp.assigned_bus_id === bus.id && cp.user_id !== newCoordUserId) {
      cp.assigned_bus_id = null;
      cp.assigned_route_id = null;
    }
  }

  bus.coordinator_user_id = newCoordUserId;
  if (newCoordUserId) {
    let cp = dataStore.coordinatorProfiles.find(c => c.user_id === newCoordUserId);
    if (!cp) {
      cp = {
        id: nextId(dataStore.coordinatorProfiles),
        user_id: newCoordUserId,
        assigned_bus_id: bus.id,
        assigned_route_id: bus.route_id ?? null,
        department: 'Transport Coordination'
      };
      dataStore.coordinatorProfiles.push(cp);
    } else {
      cp.assigned_bus_id = bus.id;
      cp.assigned_route_id = bus.route_id ?? null;
    }
  }

  return { previousCoordinatorId };
}

export function syncParentStudentLinksForStudent(studentUserId: number, parentPhone: string): void {
  const clean = String(parentPhone || '').trim();
  const matchingParents = clean
    ? dataStore.users.filter(u => u.role === 'PARENT' && u.phone === clean)
    : [];

  // Remove stale links where the parent's phone no longer matches this student's parent_phone
  dataStore.parentStudentLinks = dataStore.parentStudentLinks.filter(link => {
    if (link.student_user_id !== studentUserId) return true;
    const parent = dataStore.users.find(u => u.id === link.parent_user_id);
    return Boolean(parent && clean && parent.phone === clean);
  });

  // Ensure links exist for all matching parents
  for (const parent of matchingParents) {
    const exists = dataStore.parentStudentLinks.some(
      l => l.parent_user_id === parent.id && l.student_user_id === studentUserId
    );
    if (!exists) {
      dataStore.parentStudentLinks.push({
        id: nextId(dataStore.parentStudentLinks),
        parent_user_id: parent.id,
        student_user_id: studentUserId
      });
    }
  }
}

export function syncParentPhoneAcrossStudents(parentUserId: number, newPhone: string): void {
  const clean = String(newPhone || '').trim();
  if (!clean) return;
  const linkedStudentIds = dataStore.parentStudentLinks
    .filter(l => l.parent_user_id === parentUserId)
    .map(l => l.student_user_id);
  for (const sp of dataStore.studentProfiles) {
    if (linkedStudentIds.includes(sp.user_id)) {
      sp.parent_phone = clean;
    }
  }
}
