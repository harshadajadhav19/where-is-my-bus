import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import { authenticate, requireRole, AuthenticatedRequest } from '../middleware/auth';
import { CURRENT_ACADEMIC_YEAR, dataStore, nextId, STATIC_COLLEGE_FEE } from '../db/store';
import { computeStudentFees, getDirectionalStops, isValidEmail, isValidPhone, validateSingleDropPoint } from '../utils/validation';
import { calculateDistanceMeters, calculateETA, isTripLocationFresh } from '../services/geofence.service';
import {
  applyReceiptDecision,
  applyStaffDecision,
  assignCoordinatorToBus,
  assignDriverToBus,
  buildFleetStats,
  CoordinatorPermissionKey,
  getBusSeatSplit,
  getCoordinatorAssignedBusId,
  getCoordinatorPermissions,
  logAudit,
  notifyAllAdmins,
  pushNotification,
  syncParentPhoneAcrossStudents,
  syncParentStudentLinksForStudent,
  validateCoordinatorAssignment,
  validateDriverAssignment
} from '../services/permissions.service';

const router = Router();

// All admin routes require ADMIN role
router.use(authenticate, requireRole('ADMIN'));

function enrichBus(b: (typeof dataStore.buses)[number]) {
  const driverProf = b.driver_user_id
    ? dataStore.driverProfiles.find(d => d.user_id === b.driver_user_id)
    : dataStore.driverProfiles.find(d => d.assigned_bus_id === b.id);
  const driverUser = driverProf ? dataStore.users.find(u => u.id === driverProf.user_id) : null;

  const coordProf = b.coordinator_user_id
    ? dataStore.coordinatorProfiles.find(c => c.user_id === b.coordinator_user_id)
    : dataStore.coordinatorProfiles.find(c => c.assigned_bus_id === b.id);
  const coordUser = coordProf ? dataStore.users.find(u => u.id === coordProf.user_id) : null;

  const route = b.route_id
    ? dataStore.routes.find(r => r.id === b.route_id) || null
    : null;
  const activeTrip = dataStore.trips.find(t => t.bus_id === b.id && t.status === 'ACTIVE');
  const seatSplit = getBusSeatSplit(b);
  const assignedStudents = dataStore.studentProfiles.filter(
    s => s.assigned_bus_id === b.id && s.fee_status === 'APPROVED'
  ).length;
  const assignedStaff = dataStore.staffProfiles.filter(
    s => s.assigned_bus_id === b.id && s.transport_status === 'APPROVED'
  ).length;

  const sortedStops = route
    ? [...(route.stops || [])].sort((a, b2) => a.stop_order - b2.stop_order)
    : [];
  const pickupPoints =
    sortedStops.length >= 2
      ? sortedStops.slice(0, sortedStops.length - 1).map(s => s.stop_name)
      : sortedStops.map(s => s.stop_name);
  const dropPoint = route
    ? route.primary_drop_point ||
      route.end_point ||
      sortedStops[sortedStops.length - 1]?.stop_name ||
      '-'
    : '-';

  return {
    ...b,
    student_seats: seatSplit.studentSeats,
    staff_seats: seatSplit.staffSeats,
    assigned_students_count: assignedStudents,
    assigned_staff_count: assignedStaff,
    driver_user_id: driverUser?.id ?? b.driver_user_id ?? null,
    driver_name: driverUser?.full_name || 'Unassigned',
    driver_phone: driverUser?.phone || '',
    coordinator_user_id: coordUser?.id ?? b.coordinator_user_id ?? null,
    coordinator_name: coordUser?.full_name || 'Unassigned',
    coordinator_phone: coordUser?.phone || '',
    route_id: route?.id ?? null,
    route_name: route?.route_name || 'Unassigned',
    pickup_points: pickupPoints,
    drop_point: dropPoint,
    student_fee: route ? route.bus_fee ?? 0 : 0,
    staff_fee: route ? route.staff_fee ?? 8000 : 0,
    is_allocated: Boolean(route),
    is_trip_active: !!activeTrip
  };
}

function enrichReceipt(r: (typeof dataStore.studentReceipts)[number]) {
  const sp = dataStore.studentProfiles.find(s => s.id === r.student_profile_id);
  const user = sp ? dataStore.users.find(u => u.id === sp.user_id) : null;
  const bus = sp?.assigned_bus_id ? dataStore.buses.find(b => b.id === sp.assigned_bus_id) : null;
  const route = sp?.assigned_route_id ? dataStore.routes.find(rt => rt.id === sp.assigned_route_id) : null;
  const fees = computeStudentFees(route);
  const reviewer = r.reviewed_by_admin_id
    ? dataStore.users.find(u => u.id === r.reviewed_by_admin_id)
    : null;
  return {
    ...r,
    receipt_number: `RCPT-${String(r.id).padStart(4, '0')}`,
    college_fee: r.college_fee ?? fees.college_fee,
    bus_fee: r.bus_fee ?? fees.bus_fee,
    student_name: user?.full_name || 'N/A',
    student_email: user?.email || 'N/A',
    student_phone: user?.phone || 'N/A',
    academic_year: sp?.academic_year || CURRENT_ACADEMIC_YEAR,
    pickup_point: sp?.pickup_point || 'N/A',
    drop_location: sp?.drop_location || 'N/A',
    trip_direction: sp?.trip_direction || 'TO_COLLEGE',
    route_name: route?.route_name || 'Unassigned',
    bus_id: sp?.assigned_bus_id || null,
    bus_number: bus?.bus_number || 'Unassigned',
    reviewed_by_name: reviewer?.full_name || null
  };
}

// GET /api/admin/dashboard (Unified admin dashboard payload)
router.get('/dashboard', (_req: AuthenticatedRequest, res: Response) => {
  const receipts = dataStore.studentReceipts.map(enrichReceipt);

  const studentsList = dataStore.studentProfiles
    .map(sp => {
      const user = dataStore.users.find(u => u.id === sp.user_id);
      const bus = sp.assigned_bus_id ? dataStore.buses.find(b => b.id === sp.assigned_bus_id) : null;
      const route = sp.assigned_route_id
        ? dataStore.routes.find(r => r.id === sp.assigned_route_id)
        : null;
      const fees = computeStudentFees(route);
      const receipt = dataStore.studentReceipts.find(r => r.student_profile_id === sp.id) || null;
      const parentLink = dataStore.parentStudentLinks.find(l => l.student_user_id === sp.user_id);
      const linkedParent = parentLink
        ? dataStore.users.find(u => u.id === parentLink.parent_user_id)
        : sp.parent_phone
        ? dataStore.users.find(u => u.role === 'PARENT' && u.phone === sp.parent_phone)
        : null;
      return {
        ...sp,
        full_name: user?.full_name || 'N/A',
        email: user?.email || 'N/A',
        phone: user?.phone || 'N/A',
        parent_name: linkedParent?.full_name || 'Not Linked',
        parent_phone: linkedParent?.phone || sp.parent_phone || 'N/A',
        is_active: user?.is_active ?? true,
        created_at: user?.created_at || '',
        bus_number: bus?.bus_number || 'Unassigned',
        route_name: route?.route_name || 'Unassigned',
        academic_year: sp.academic_year || CURRENT_ACADEMIC_YEAR,
        trip_direction: sp.trip_direction || 'TO_COLLEGE',
        college_fee: fees.college_fee,
        bus_fee: fees.bus_fee,
        total_fee: fees.total_fee,
        has_receipt: Boolean(receipt),
        receipt_status: receipt ? receipt.status : 'NOT_UPLOADED',
        receipt_original_name: receipt?.receipt_original_name || null,
        receipt_url: receipt?.receipt_url || null
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const staffList = dataStore.staffProfiles
    .map(s => {
      const user = dataStore.users.find(u => u.id === s.user_id);
      const bus = s.assigned_bus_id ? dataStore.buses.find(b => b.id === s.assigned_bus_id) : null;
      const route = s.assigned_route_id
        ? dataStore.routes.find(r => r.id === s.assigned_route_id)
        : null;
      return {
        ...s,
        designation: s.designation || 'Staff',
        full_name: user?.full_name || 'N/A',
        email: user?.email || 'N/A',
        phone: user?.phone || 'N/A',
        is_active: user?.is_active ?? true,
        created_at: user?.created_at || '',
        bus_number: bus?.bus_number || 'Unassigned',
        route_name: route?.route_name || 'Unassigned'
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const driversList = dataStore.driverProfiles
    .map(d => {
      const user = dataStore.users.find(u => u.id === d.user_id);
      const bus = d.assigned_bus_id ? dataStore.buses.find(b => b.id === d.assigned_bus_id) : null;
      const route = d.assigned_route_id
        ? dataStore.routes.find(r => r.id === d.assigned_route_id)
        : null;
      return {
        ...d,
        full_name: user?.full_name || 'N/A',
        email: user?.email || 'N/A',
        phone: user?.phone || 'N/A',
        is_active: user?.is_active ?? true,
        created_at: user?.created_at || '',
        bus_number: bus?.bus_number || 'Unassigned',
        route_name: route?.route_name || 'Unassigned'
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const coordinatorsList = dataStore.coordinatorProfiles
    .map(c => {
      const user = dataStore.users.find(u => u.id === c.user_id);
      const bus = c.assigned_bus_id ? dataStore.buses.find(b => b.id === c.assigned_bus_id) : null;
      const route = c.assigned_route_id
        ? dataStore.routes.find(r => r.id === c.assigned_route_id)
        : null;
      const perms = getCoordinatorPermissions(c.user_id);
      return {
        ...c,
        full_name: user?.full_name || 'N/A',
        email: user?.email || 'N/A',
        phone: user?.phone || 'N/A',
        is_active: user?.is_active ?? true,
        created_at: user?.created_at || '',
        bus_number: bus?.bus_number || 'Unassigned',
        route_name: route?.route_name || 'Unassigned',
        permissions: perms
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const parentsList = dataStore.users
    .filter(u => u.role === 'PARENT')
    .map(p => {
      const links = dataStore.parentStudentLinks.filter(l => l.parent_user_id === p.id);
      const linkedIds = new Set(links.map(l => l.student_user_id));
      // Also include students whose parent_phone matches p.phone if not already linked
      for (const sp of dataStore.studentProfiles) {
        if (sp.parent_phone && sp.parent_phone === p.phone) {
          linkedIds.add(sp.user_id);
        }
      }
      const linkedChildrenDetails = Array.from(linkedIds)
        .map(studentUserId => {
          const su = dataStore.users.find(u => u.id === studentUserId);
          const sp = dataStore.studentProfiles.find(s => s.user_id === studentUserId);
          const bus = sp?.assigned_bus_id
            ? dataStore.buses.find(b => b.id === sp.assigned_bus_id)
            : null;
          const route = sp?.assigned_route_id
            ? dataStore.routes.find(r => r.id === sp.assigned_route_id)
            : null;
          return su
            ? {
                student_user_id: su.id,
                student_name: su.full_name,
                student_phone: su.phone || 'N/A',
                bus_id: sp?.assigned_bus_id ?? null,
                bus_number: bus?.bus_number || 'Unassigned',
                route_id: sp?.assigned_route_id ?? null,
                route_name: route?.route_name || 'Unassigned'
              }
            : null;
        })
        .filter(Boolean) as Array<{
        student_user_id: number;
        student_name: string;
        student_phone: string;
        bus_id: number | null;
        bus_number: string;
        route_id: number | null;
        route_name: string;
      }>;
      const childrenNames = linkedChildrenDetails.map(c => c.student_name);
      const assignedBusNumbers = Array.from(
        new Set(linkedChildrenDetails.map(c => c.bus_number).filter(b => b !== 'Unassigned'))
      );
      const assignedRoutes = Array.from(
        new Set(linkedChildrenDetails.map(c => c.route_name).filter(r => r !== 'Unassigned'))
      );
      return {
        id: p.id,
        full_name: p.full_name,
        email: p.email,
        phone: p.phone,
        is_active: p.is_active,
        created_at: p.created_at,
        linked_children: childrenNames,
        linked_children_details: linkedChildrenDetails,
        assigned_bus_numbers: assignedBusNumbers,
        assigned_routes: assignedRoutes
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));

  const breakdowns = dataStore.breakdowns.map(b => {
    const bus = dataStore.buses.find(item => item.id === b.bus_id);
    const driver = dataStore.users.find(u => u.id === b.driver_user_id);
    return {
      ...b,
      bus_number: bus?.bus_number || `Bus #${b.bus_id}`,
      driver_name: driver?.full_name || 'Driver',
      driver_phone: driver?.phone || ''
    };
  });

  const lostFound = dataStore.lostFound.map(item => {
    const reporter = dataStore.users.find(u => u.id === item.user_id);
    const bus = item.bus_id ? dataStore.buses.find(b => b.id === item.bus_id) : null;
    return {
      ...item,
      reporter_name: reporter?.full_name || 'Anonymous',
      bus_number: bus?.bus_number || 'Unassigned'
    };
  });

  const complaints = dataStore.complaints.map(c => {
    const author = dataStore.users.find(u => u.id === c.user_id);
    const bus = c.bus_id ? dataStore.buses.find(b => b.id === c.bus_id) : null;
    return {
      ...c,
      user_name: author?.full_name || 'User',
      user_phone: author?.phone || '',
      bus_number: bus?.bus_number || 'General'
    };
  });

  const announcements = dataStore.announcements.map(a => {
    const author = dataStore.users.find(u => u.id === a.created_by_user_id);
    const bus = a.bus_id ? dataStore.buses.find(b => b.id === a.bus_id) : null;
    return {
      ...a,
      created_by_name: author?.full_name || 'Admin',
      bus_number: bus?.bus_number || null
    };
  });

  const emergencies = dataStore.emergencyAlerts.map(e => {
    const reporter = dataStore.users.find(u => u.id === e.user_id);
    const bus = e.bus_id ? dataStore.buses.find(b => b.id === e.bus_id) : null;
    return {
      ...e,
      reporter_name: reporter?.full_name || 'User',
      reporter_phone: reporter?.phone || '',
      bus_number: bus?.bus_number || 'Unassigned'
    };
  });

  const auditLogs = dataStore.auditLogs.map(l => {
    const actor = l.actor_user_id ? dataStore.users.find(u => u.id === l.actor_user_id) : null;
    return {
      ...l,
      actor_name: actor?.full_name || 'System'
    };
  });

  const permissions = dataStore.tripPermissions.map(p => {
    const bus = dataStore.buses.find(b => b.id === p.bus_id);
    const coord = dataStore.users.find(u => u.id === p.coordinator_user_id);
    return {
      ...p,
      bus_number: bus?.bus_number || `Bus #${p.bus_id}`,
      coordinator_name: coord?.full_name || `Coordinator #${p.coordinator_user_id}`
    };
  });

  return res.json({
    success: true,
    data: {
      stats: buildFleetStats(),
      staticCollegeFee: STATIC_COLLEGE_FEE,
      receipts,
      pendingReceipts: receipts.filter(r => r.status === 'PENDING'),
      studentsList,
      staffList,
      pendingStaff: staffList.filter(s => s.transport_status === 'PENDING'),
      driversList,
      coordinatorsList,
      parentsList,
      buses: dataStore.buses.map(enrichBus).sort((a, b) => a.bus_number.localeCompare(b.bus_number)),
      routes: dataStore.routes,
      users: dataStore.users.map(({ password_hash, ...u }) => u),
      permissions,
      coordinatorPermissions: coordinatorsList.map(c => ({
        coordinator_user_id: c.user_id,
        coordinator_name: c.full_name,
        email: c.email,
        phone: c.phone,
        department: c.department,
        bus_id: c.assigned_bus_id,
        bus_number: c.bus_number,
        permissions: c.permissions
      })),
      lostFound,
      complaints,
      announcements,
      emergencies,
      breakdowns,
      auditLogs,
      systemSettings: dataStore.systemSettings
    }
  });
});

// PATCH /api/admin/settings — Toggle Staff Fee Payment & Salary Deduction settings
router.patch('/settings', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const { staff_fee_payment_enabled, staff_salary_deduction_enabled } = req.body;
  if (typeof staff_fee_payment_enabled === 'boolean') {
    dataStore.systemSettings.staff_fee_payment_enabled = staff_fee_payment_enabled;
  }
  if (typeof staff_salary_deduction_enabled === 'boolean') {
    dataStore.systemSettings.staff_salary_deduction_enabled = staff_salary_deduction_enabled;
  }
  logAudit({
    actor_user_id: admin.id,
    action: 'UPDATE_SYSTEM_SETTINGS',
    target_type: 'SETTINGS',
    target_id: 1,
    details: `Updated Staff settings: Fee Payment=${dataStore.systemSettings.staff_fee_payment_enabled}, Salary Deduction=${dataStore.systemSettings.staff_salary_deduction_enabled}.`,
    ip_address: req.ip
  });
  dataStore.saveToDisk();
  return res.json({ success: true, data: dataStore.systemSettings });
});

// GET /api/admin/stats
router.get('/stats', (_req: AuthenticatedRequest, res: Response) => {
  return res.json({ success: true, stats: buildFleetStats() });
});

// GET /api/admin/buses
router.get('/buses', (_req: AuthenticatedRequest, res: Response) => {
  return res.json({ success: true, data: dataStore.buses.map(enrichBus) });
});

// POST /api/admin/buses
router.post('/buses', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const {
    bus_number,
    registration_number,
    capacity,
    student_seats,
    staff_seats,
    model,
    driver_user_id,
    coordinator_user_id,
    route_id
  } = req.body;
  if (!bus_number || !String(bus_number).trim()) {
    return res.status(400).json({ success: false, message: 'Bus number is required.' });
  }
  const cleanNum = String(bus_number).trim().toUpperCase();
  if (dataStore.buses.some(b => b.bus_number.toUpperCase() === cleanNum)) {
    return res.status(409).json({ success: false, message: 'Bus number already exists.' });
  }

  const parsedDriverId = driver_user_id ? Number(driver_user_id) : null;
  const parsedCoordId = coordinator_user_id ? Number(coordinator_user_id) : null;

  if (parsedDriverId) {
    const check = validateDriverAssignment(parsedDriverId, null);
    if (!check.valid) {
      return res.status(check.status || 400).json({ success: false, message: check.error });
    }
  }
  if (parsedCoordId) {
    const check = validateCoordinatorAssignment(parsedCoordId, null);
    if (!check.valid) {
      return res.status(check.status || 400).json({ success: false, message: check.error });
    }
  }

  const cap = Number(capacity) || 50;
  const parsedStaffSeats =
    staff_seats !== undefined && staff_seats !== ''
      ? Math.max(0, Math.min(cap, Number(staff_seats)))
      : Math.min(8, Math.floor(cap * 0.15));
  const parsedStudentSeats =
    student_seats !== undefined && student_seats !== ''
      ? Math.max(0, Math.min(cap, Number(student_seats)))
      : Math.max(0, cap - parsedStaffSeats);

  const newBus = {
    id: nextId(dataStore.buses),
    bus_number: cleanNum,
    registration_number: String(registration_number || cleanNum).trim().toUpperCase(),
    capacity: cap,
    student_seats: parsedStudentSeats,
    staff_seats: parsedStaffSeats,
    model: String(model || 'Tata Starbus').trim(),
    is_active: true,
    driver_user_id: null as number | null,
    coordinator_user_id: null as number | null,
    route_id: route_id ? Number(route_id) : null
  };
  dataStore.buses.push(newBus);

  if (parsedDriverId) {
    assignDriverToBus(newBus, parsedDriverId);
    pushNotification({
      user_id: parsedDriverId,
      bus_id: newBus.id,
      title: 'Bus Assigned 🚌',
      message: `You have been assigned to Bus ${newBus.bus_number}.`,
      type: 'GENERAL'
    });
  }
  if (parsedCoordId) {
    assignCoordinatorToBus(newBus, parsedCoordId);
    pushNotification({
      user_id: parsedCoordId,
      bus_id: newBus.id,
      title: 'Coordinator Assignment 📋',
      message: `You have been assigned as coordinator for Bus ${newBus.bus_number}.`,
      type: 'GENERAL'
    });
  }

  notifyAllAdmins({
    bus_id: newBus.id,
    title: 'New Bus Added 🚌',
    message: `Bus ${newBus.bus_number} (${newBus.model}) was added to the fleet.`,
    type: 'GENERAL',
    excludeUserId: admin.id
  });

  logAudit({
    actor_user_id: admin.id,
    action: 'CREATE_BUS',
    target_type: 'BUS',
    target_id: newBus.id,
    details: `Added bus ${newBus.bus_number} (${newBus.model}, ${newBus.capacity} seats: ${parsedStudentSeats} student / ${parsedStaffSeats} staff).`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.status(201).json({ success: true, message: 'Bus created successfully.', data: enrichBus(newBus) });
});

// PATCH /api/admin/buses/:id
router.patch('/buses/:id', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const busId = Number(req.params.id);
  const bus = dataStore.buses.find(b => b.id === busId);
  if (!bus) return res.status(404).json({ success: false, message: 'Bus not found.' });

  const {
    registration_number,
    capacity,
    student_seats,
    staff_seats,
    model,
    driver_user_id,
    coordinator_user_id,
    route_id,
    is_active
  } = req.body;

  const parsedDriverId =
    driver_user_id !== undefined ? (driver_user_id ? Number(driver_user_id) : null) : undefined;
  const parsedCoordId =
    coordinator_user_id !== undefined
      ? coordinator_user_id
        ? Number(coordinator_user_id)
        : null
      : undefined;

  if (parsedDriverId !== undefined && parsedDriverId !== null) {
    const check = validateDriverAssignment(parsedDriverId, bus.id);
    if (!check.valid) {
      return res.status(check.status || 400).json({ success: false, message: check.error });
    }
  }
  if (parsedCoordId !== undefined && parsedCoordId !== null) {
    const check = validateCoordinatorAssignment(parsedCoordId, bus.id);
    if (!check.valid) {
      return res.status(check.status || 400).json({ success: false, message: check.error });
    }
  }

  if (registration_number !== undefined && String(registration_number).trim()) {
    bus.registration_number = String(registration_number).trim().toUpperCase();
  }
  if (capacity !== undefined) {
    const nextCap = Math.max(1, Number(capacity));
    const assignedStudentsCount = dataStore.studentProfiles.filter(
      s => s.assigned_bus_id === bus.id && s.fee_status === 'APPROVED'
    ).length;
    const assignedStaffCount = dataStore.staffProfiles.filter(
      s => s.assigned_bus_id === bus.id && s.transport_status === 'APPROVED'
    ).length;
    if (nextCap < assignedStudentsCount + assignedStaffCount) {
      return res.status(409).json({
        success: false,
        message: `Cannot reduce capacity to ${nextCap}: ${assignedStudentsCount + assignedStaffCount} approved riders (${assignedStudentsCount} students, ${assignedStaffCount} staff) are already assigned to Bus ${bus.bus_number}.`
      });
    }
    bus.capacity = nextCap;
  }
  if (student_seats !== undefined) bus.student_seats = Math.max(0, Number(student_seats));
  if (staff_seats !== undefined) bus.staff_seats = Math.max(0, Number(staff_seats));
  if (model !== undefined) bus.model = String(model).trim();
  if (is_active !== undefined) {
    bus.is_active = Boolean(is_active);
  }
  if (route_id !== undefined) {
    bus.route_id = route_id ? Number(route_id) : null;
    // Keep assigned driver/coordinator/students/staff route synced if bus route changed
    for (const dp of dataStore.driverProfiles) {
      if (dp.assigned_bus_id === bus.id) dp.assigned_route_id = bus.route_id;
    }
    for (const cp of dataStore.coordinatorProfiles) {
      if (cp.assigned_bus_id === bus.id) cp.assigned_route_id = bus.route_id;
    }
  }

  if (parsedDriverId !== undefined && parsedDriverId !== bus.driver_user_id) {
    const { previousDriverId } = assignDriverToBus(bus, parsedDriverId);
    if (previousDriverId) {
      pushNotification({
        user_id: previousDriverId,
        bus_id: bus.id,
        title: 'Bus Allocation Updated',
        message: `You have been unassigned from Bus ${bus.bus_number}.`,
        type: 'GENERAL'
      });
    }
    if (parsedDriverId) {
      pushNotification({
        user_id: parsedDriverId,
        bus_id: bus.id,
        title: 'New Bus Assigned 🚌',
        message: `You have been assigned to Bus ${bus.bus_number}.`,
        type: 'GENERAL'
      });
    }
  }

  if (parsedCoordId !== undefined && parsedCoordId !== bus.coordinator_user_id) {
    const { previousCoordinatorId } = assignCoordinatorToBus(bus, parsedCoordId);
    if (previousCoordinatorId) {
      pushNotification({
        user_id: previousCoordinatorId,
        bus_id: bus.id,
        title: 'Coordinator Assignment Updated',
        message: `You have been unassigned from Bus ${bus.bus_number}.`,
        type: 'GENERAL'
      });
    }
    if (parsedCoordId) {
      pushNotification({
        user_id: parsedCoordId,
        bus_id: bus.id,
        title: 'Coordinator Assignment 📋',
        message: `You are now the coordinator for Bus ${bus.bus_number}.`,
        type: 'GENERAL'
      });
    }
  }

  logAudit({
    actor_user_id: admin.id,
    action: 'UPDATE_BUS',
    target_type: 'BUS',
    target_id: bus.id,
    details: `Updated bus ${bus.bus_number}.`,
    ip_address: req.ip
  });
  dataStore.saveToDisk();
  return res.json({ success: true, message: 'Bus updated successfully.', data: enrichBus(bus) });
});

// DELETE /api/admin/buses/:id
router.delete('/buses/:id', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const busId = Number(req.params.id);
  const idx = dataStore.buses.findIndex(b => b.id === busId);
  if (idx === -1) return res.status(404).json({ success: false, message: 'Bus not found.' });

  const bus = dataStore.buses[idx];
  const hasActiveTrip = dataStore.trips.some(t => t.bus_id === busId && t.status === 'ACTIVE');
  if (hasActiveTrip) {
    return res.status(409).json({
      success: false,
      message: `Cannot delete Bus ${bus.bus_number} while a trip is actively running.`
    });
  }

  const assignedStudents = dataStore.studentProfiles.filter(
    s => s.assigned_bus_id === busId && s.fee_status === 'APPROVED'
  ).length;
  const assignedStaff = dataStore.staffProfiles.filter(
    s => s.assigned_bus_id === busId && s.transport_status === 'APPROVED'
  ).length;
  const hasDependencies =
    assignedStudents > 0 ||
    assignedStaff > 0 ||
    Boolean(bus.route_id) ||
    Boolean(bus.driver_user_id) ||
    Boolean(bus.coordinator_user_id);

  if (hasDependencies) {
    return res.status(409).json({
      success: false,
      message: `Cannot delete Bus ${bus.bus_number} because it has active dependencies (${assignedStudents} students, ${assignedStaff} staff${bus.route_id ? ', assigned route' : ''}${bus.driver_user_id ? ', assigned driver' : ''}${bus.coordinator_user_id ? ', assigned coordinator' : ''}). Deallocate the bus and reassign riders first.`
    });
  }

  const [removed] = dataStore.buses.splice(idx, 1);

  for (const sp of dataStore.studentProfiles) {
    if (sp.assigned_bus_id === busId) sp.assigned_bus_id = null;
  }
  for (const st of dataStore.staffProfiles) {
    if (st.assigned_bus_id === busId) st.assigned_bus_id = null;
  }
  for (const dp of dataStore.driverProfiles) {
    if (dp.assigned_bus_id === busId) dp.assigned_bus_id = null;
  }
  for (const cp of dataStore.coordinatorProfiles) {
    if (cp.assigned_bus_id === busId) cp.assigned_bus_id = null;
  }

  logAudit({
    actor_user_id: admin.id,
    action: 'DELETE_BUS',
    target_type: 'BUS',
    target_id: busId,
    details: `Removed bus ${removed.bus_number}.`,
    ip_address: req.ip
  });
  dataStore.saveToDisk();
  return res.json({ success: true, message: 'Bus deleted.' });
});

// GET /api/admin/routes
router.get('/routes', (_req: AuthenticatedRequest, res: Response) => {
  return res.json({ success: true, data: dataStore.routes });
});

// POST /api/admin/routes
router.post('/routes', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const { city, route_name, start_point, end_point, primary_drop_point, drop_points, distance_km, bus_fee, staff_fee, stops } = req.body;
  if (!route_name || !String(route_name).trim()) {
    return res.status(400).json({ success: false, message: 'Route name is required.' });
  }
  if (!Array.isArray(stops) || stops.length < 1) {
    return res.status(400).json({ success: false, message: 'Add at least one pickup stop for a route.' });
  }
  const parsedBusFee = Number(bus_fee);
  if (isNaN(parsedBusFee) || parsedBusFee <= 0) {
    return res.status(400).json({ success: false, message: 'Please enter a valid route bus fee.' });
  }

  const rawDrop =
    primary_drop_point !== undefined
      ? primary_drop_point
      : end_point !== undefined
      ? end_point
      : stops.length >= 2
      ? stops[stops.length - 1]?.stop_name
      : '';

  const dropCheck = validateSingleDropPoint(rawDrop, drop_points);
  if (!dropCheck.valid) {
    return res.status(400).json({ success: false, message: dropCheck.error });
  }
  const singleDropPoint = dropCheck.value;

  const routeId = nextId(dataStore.routes);
  const allStops = dataStore.routes.flatMap(r => r.stops);
  let nextStopId = nextId(allStops);

  const normalizedInputs = stops
    .map((s: any) => ({
      stop_name: String(s.stop_name || '').trim(),
      latitude: Number(s.latitude) || 16.7032,
      longitude: Number(s.longitude) || 74.2435,
      eta_from_start_mins: Number(s.eta_from_start_mins)
    }))
    .filter(s => s.stop_name.length > 0);

  if (normalizedInputs.length === 0) {
    return res.status(400).json({ success: false, message: 'Add at least one valid pickup stop.' });
  }

  // Ensure the final stop is the single primary drop point (without duplicating it)
  const lastStop = normalizedInputs[normalizedInputs.length - 1];
  if (lastStop.stop_name.toLowerCase() !== singleDropPoint.toLowerCase()) {
    normalizedInputs.push({
      stop_name: singleDropPoint,
      latitude: 16.7431,
      longitude: 74.3704,
      eta_from_start_mins: normalizedInputs.length * 10
    });
  } else {
    lastStop.stop_name = singleDropPoint;
  }

  if (normalizedInputs.length < 2) {
    return res.status(400).json({
      success: false,
      message: 'A route must have at least one pickup stop and one primary drop point.'
    });
  }

  const builtStops = normalizedInputs.map((s, idx) => ({
    id: nextStopId++,
    route_id: routeId,
    stop_name: s.stop_name,
    stop_order: idx + 1,
    latitude: s.latitude,
    longitude: s.longitude,
    eta_from_start_mins: !isNaN(s.eta_from_start_mins) ? s.eta_from_start_mins : idx * 10
  }));

  const resolvedCity =
    city && String(city).trim()
      ? String(city).trim()
      : String(start_point || builtStops[0].stop_name).trim().split(/\s+/)[0] || 'Other';

  const newRoute = {
    id: routeId,
    city: resolvedCity,
    route_name: String(route_name).trim(),
    start_point: String(start_point || builtStops[0].stop_name).trim(),
    end_point: singleDropPoint,
    primary_drop_point: singleDropPoint,
    distance_km: Number(distance_km) || 0,
    bus_fee: parsedBusFee,
    staff_fee: !isNaN(Number(staff_fee)) && Number(staff_fee) >= 0 ? Number(staff_fee) : 8000,
    is_active: true,
    stops: builtStops
  };
  dataStore.routes.push(newRoute);

  notifyAllAdmins({
    title: 'New Route Created 🗺️',
    message: `Route "${newRoute.route_name}" (Drop: ${singleDropPoint}) was added.`,
    type: 'GENERAL',
    excludeUserId: admin.id
  });

  logAudit({
    actor_user_id: admin.id,
    action: 'CREATE_ROUTE',
    target_type: 'ROUTE',
    target_id: routeId,
    details: `Created route "${newRoute.route_name}" (Drop: ${singleDropPoint}, Bus Fee ₹${parsedBusFee}) with ${builtStops.length} stops.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.status(201).json({ success: true, message: 'Route created successfully.', data: newRoute });
});

// PATCH /api/admin/routes/:id
router.patch('/routes/:id', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const routeId = Number(req.params.id);
  const route = dataStore.routes.find(r => r.id === routeId);
  if (!route) {
    return res.status(404).json({ success: false, message: 'Route not found.' });
  }

  const {
    city,
    route_name,
    start_point,
    end_point,
    primary_drop_point,
    drop_points,
    distance_km,
    bus_fee,
    staff_fee,
    is_active,
    stops
  } = req.body;

  let resolvedDrop = route.primary_drop_point || route.end_point;
  if (primary_drop_point !== undefined || end_point !== undefined || drop_points !== undefined) {
    const rawDrop = primary_drop_point !== undefined ? primary_drop_point : end_point;
    const dropCheck = validateSingleDropPoint(rawDrop, drop_points);
    if (!dropCheck.valid) {
      return res.status(400).json({ success: false, message: dropCheck.error });
    }
    resolvedDrop = dropCheck.value;
  }

  if (city !== undefined && String(city).trim()) {
    route.city = String(city).trim();
  }
  if (route_name !== undefined && String(route_name).trim()) {
    route.route_name = String(route_name).trim();
  }
  if (start_point !== undefined && String(start_point).trim()) {
    route.start_point = String(start_point).trim();
  }
  route.end_point = resolvedDrop;
  route.primary_drop_point = resolvedDrop;

  if (distance_km !== undefined && !isNaN(Number(distance_km))) {
    route.distance_km = Number(distance_km);
  }
  if (bus_fee !== undefined) {
    const parsedFee = Number(bus_fee);
    if (isNaN(parsedFee) || parsedFee <= 0) {
      return res.status(400).json({ success: false, message: 'Student bus fee must be a positive amount.' });
    }
    route.bus_fee = parsedFee;
  }
  if (staff_fee !== undefined) {
    const parsedStaffFee = Number(staff_fee);
    if (isNaN(parsedStaffFee) || parsedStaffFee < 0) {
      return res.status(400).json({ success: false, message: 'Staff fee must be 0 or a positive amount.' });
    }
    route.staff_fee = parsedStaffFee;
  }
  if (is_active !== undefined) {
    route.is_active = Boolean(is_active);
  }
  if (Array.isArray(stops) && stops.length >= 1) {
    const allStops = dataStore.routes.flatMap(r => r.stops);
    let nextStopId = nextId(allStops);
    const normalizedInputs = stops
      .map((s: any) => ({
        id: s.id ? Number(s.id) : undefined,
        stop_name: String(s.stop_name || '').trim(),
        latitude: Number(s.latitude) || 16.7032,
        longitude: Number(s.longitude) || 74.2435,
        eta_from_start_mins: Number(s.eta_from_start_mins)
      }))
      .filter(s => s.stop_name.length > 0);

    if (normalizedInputs.length > 0) {
      const lastStop = normalizedInputs[normalizedInputs.length - 1];
      if (lastStop.stop_name.toLowerCase() !== resolvedDrop.toLowerCase()) {
        normalizedInputs.push({
          id: undefined,
          stop_name: resolvedDrop,
          latitude: 16.7431,
          longitude: 74.3704,
          eta_from_start_mins: normalizedInputs.length * 10
        });
      } else {
        lastStop.stop_name = resolvedDrop;
      }

      if (normalizedInputs.length < 2) {
        return res.status(400).json({
          success: false,
          message: 'A route must have at least one pickup stop and one primary drop point.'
        });
      }

      route.stops = normalizedInputs.map((s, idx) => ({
        id: s.id || nextStopId++,
        route_id: route.id,
        stop_name: s.stop_name,
        stop_order: idx + 1,
        latitude: s.latitude,
        longitude: s.longitude,
        eta_from_start_mins: !isNaN(s.eta_from_start_mins) ? s.eta_from_start_mins : idx * 10
      }));
      route.start_point = route.stops[0].stop_name;
    }
  } else if (route.stops.length > 0) {
    // Keep final stop name synced with updated single primary drop point
    route.stops[route.stops.length - 1].stop_name = resolvedDrop;
  }

  // Notify students, staff, drivers, and coordinators on this route
  const notifiedIds = new Set<number>();
  const routeBuses = dataStore.buses.filter(b => b.route_id === route.id);
  for (const b of routeBuses) {
    if (b.driver_user_id) notifiedIds.add(b.driver_user_id);
    if (b.coordinator_user_id) notifiedIds.add(b.coordinator_user_id);
  }
  for (const sp of dataStore.studentProfiles) {
    if (sp.assigned_route_id === route.id) {
      notifiedIds.add(sp.user_id);
      if (sp.trip_direction !== 'FROM_COLLEGE') {
        sp.drop_location = resolvedDrop;
      }
    }
  }
  for (const st of dataStore.staffProfiles) {
    if (st.assigned_route_id === route.id) {
      notifiedIds.add(st.user_id);
      st.drop_location = resolvedDrop;
    }
  }
  for (const uid of notifiedIds) {
    pushNotification({
      user_id: uid,
      title: 'Route Updated 🗺️',
      message: `Route "${route.route_name}" (Drop: ${resolvedDrop}) has been updated by Admin.`,
      type: 'GENERAL'
    });
  }

  logAudit({
    actor_user_id: admin.id,
    action: 'UPDATE_ROUTE',
    target_type: 'ROUTE',
    target_id: route.id,
    details: `Updated route "${route.route_name}" (Drop: ${resolvedDrop}, Bus Fee ₹${route.bus_fee}, ${route.stops.length} stops).`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({ success: true, message: 'Route updated successfully.', data: route });
});

// DELETE /api/admin/routes/:id
router.delete('/routes/:id', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const routeId = Number(req.params.id);
  if (dataStore.routes.length <= 1) {
    return res.status(400).json({ success: false, message: 'At least one active route must remain.' });
  }
  const assignedBus = dataStore.buses.find(b => b.route_id === routeId);
  if (assignedBus) {
    return res.status(400).json({
      success: false,
      message: `Cannot delete route while it is actively assigned to Bus ${assignedBus.bus_number}. Deallocate the bus first.`
    });
  }
  const idx = dataStore.routes.findIndex(r => r.id === routeId);
  if (idx === -1) {
    return res.status(404).json({ success: false, message: 'Route not found.' });
  }
  const [removed] = dataStore.routes.splice(idx, 1);

  for (const b of dataStore.buses) {
    if (b.route_id === routeId) b.route_id = null;
  }
  for (const sp of dataStore.studentProfiles) {
    if (sp.assigned_route_id === routeId) sp.assigned_route_id = null;
  }
  for (const st of dataStore.staffProfiles) {
    if (st.assigned_route_id === routeId) st.assigned_route_id = null;
  }
  for (const dp of dataStore.driverProfiles) {
    if (dp.assigned_route_id === routeId) dp.assigned_route_id = null;
  }
  for (const cp of dataStore.coordinatorProfiles) {
    if (cp.assigned_route_id === routeId) cp.assigned_route_id = null;
  }

  logAudit({
    actor_user_id: admin.id,
    action: 'DELETE_ROUTE',
    target_type: 'ROUTE',
    target_id: routeId,
    details: `Removed route "${removed.route_name}".`,
    ip_address: req.ip
  });
  dataStore.saveToDisk();
  return res.json({ success: true, message: 'Route deleted successfully.' });
});

// GET /api/admin/receipts
router.get('/receipts', (_req: AuthenticatedRequest, res: Response) => {
  const receipts = dataStore.studentReceipts.map(enrichReceipt);
  return res.json({ success: true, receipts });
});

// POST /api/admin/receipts/:id/allow-reupload — Explicit Admin reset so a rejected student can re-upload once
router.post('/receipts/:id/allow-reupload', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const receiptId = Number(req.params.id);
  const receipt = dataStore.studentReceipts.find(r => r.id === receiptId);
  if (!receipt) {
    return res.status(404).json({ success: false, message: 'Receipt not found.' });
  }
  if (receipt.status !== 'REJECTED') {
    return res.status(400).json({
      success: false,
      message: 'Re-upload can only be enabled for a REJECTED receipt.'
    });
  }
  const sp = dataStore.studentProfiles.find(s => s.id === receipt.student_profile_id);
  if (!sp) {
    return res.status(404).json({ success: false, message: 'Student profile not found.' });
  }

  sp.can_reupload_receipt = true;
  pushNotification({
    user_id: sp.user_id,
    bus_id: sp.assigned_bus_id,
    title: 'Receipt Re-upload Enabled 📄',
    message: 'Admin has allowed you to upload a corrected fee receipt once.',
    type: 'FEE_STATUS'
  });
  logAudit({
    actor_user_id: admin.id,
    action: 'ALLOW_RECEIPT_REUPLOAD',
    target_type: 'STUDENT_RECEIPT',
    target_id: receipt.id,
    details: `Enabled one-time receipt re-upload for student profile #${sp.id}.`,
    ip_address: req.ip
  });
  dataStore.saveToDisk();
  return res.json({ success: true, message: 'One-time receipt re-upload enabled for student.' });
});

// POST /api/admin/receipts/:id/approve
router.post('/receipts/:id/approve', (req: AuthenticatedRequest, res: Response) => {
  const result = applyReceiptDecision({
    reviewerId: req.user!.id,
    reviewerRole: 'ADMIN',
    receiptId: Number(req.params.id),
    decision: 'APPROVED',
    busId: req.body?.bus_id ? Number(req.body.bus_id) : undefined,
    ip: req.ip
  });
  if ('error' in result) return res.status(result.status ?? 500).json({ success: false, message: result.error });
  return res.json({ success: true, message: 'Receipt approved.', receipt: result.receipt });
});

// POST /api/admin/receipts/:id/reject
router.post('/receipts/:id/reject', (req: AuthenticatedRequest, res: Response) => {
  const result = applyReceiptDecision({
    reviewerId: req.user!.id,
    reviewerRole: 'ADMIN',
    receiptId: Number(req.params.id),
    decision: 'REJECTED',
    rejectionReason: req.body?.reason || req.body?.rejection_reason,
    ip: req.ip
  });
  if ('error' in result) return res.status(result.status ?? 500).json({ success: false, message: result.error });
  return res.json({ success: true, message: 'Receipt rejected.', receipt: result.receipt });
});

// POST /api/admin/receipts/:id/review
router.post('/receipts/:id/review', (req: AuthenticatedRequest, res: Response) => {
  const { decision, rejection_reason, bus_id } = req.body;
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    return res.status(400).json({ success: false, message: 'Decision must be APPROVED or REJECTED.' });
  }
  const result = applyReceiptDecision({
    reviewerId: req.user!.id,
    reviewerRole: 'ADMIN',
    receiptId: Number(req.params.id),
    decision,
    busId: bus_id ? Number(bus_id) : undefined,
    rejectionReason: rejection_reason,
    ip: req.ip
  });
  if ('error' in result) return res.status(result.status ?? 500).json({ success: false, message: result.error });
  return res.json({ success: true, message: `Receipt marked as ${decision}.`, receipt: result.receipt });
});

// POST /api/admin/staff/:id/approve
router.post('/staff/:id/approve', (req: AuthenticatedRequest, res: Response) => {
  const result = applyStaffDecision({
    reviewerId: req.user!.id,
    reviewerRole: 'ADMIN',
    staffProfileId: Number(req.params.id),
    decision: 'APPROVED',
    busId: req.body?.bus_id ? Number(req.body.bus_id) : undefined,
    ip: req.ip
  });
  if ('error' in result) return res.status(result.status ?? 500).json({ success: false, message: result.error });
  return res.json({ success: true, message: 'Staff transport approved.' });
});

// POST /api/admin/staff/:id/reject
router.post('/staff/:id/reject', (req: AuthenticatedRequest, res: Response) => {
  const result = applyStaffDecision({
    reviewerId: req.user!.id,
    reviewerRole: 'ADMIN',
    staffProfileId: Number(req.params.id),
    decision: 'REJECTED',
    reason: req.body?.reason,
    ip: req.ip
  });
  if ('error' in result) return res.status(result.status ?? 500).json({ success: false, message: result.error });
  return res.json({ success: true, message: 'Staff transport rejected.' });
});

// GET /api/admin/users
router.get('/users', (req: AuthenticatedRequest, res: Response) => {
  const role = req.query.role ? String(req.query.role).toUpperCase() : null;
  const list = role ? dataStore.users.filter(u => u.role === role) : dataStore.users;
  const sorted = [...list].sort((a, b) => a.full_name.localeCompare(b.full_name));
  return res.json({
    success: true,
    data: sorted.map(({ password_hash, ...u }) => u),
    users: sorted.map(({ password_hash, ...u }) => u)
  });
});

// PATCH /api/admin/users/:id (Toggle active, edit phone, or reassign bus/route)
router.patch('/users/:id', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const userId = Number(req.params.id);
  const user = dataStore.users.find(u => u.id === userId);
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });

  const { is_active, assigned_bus_id, assigned_route_id, phone, parent_phone, designation } = req.body;

  if (phone !== undefined) {
    const cleanPhone = String(phone).trim();
    if (!isValidPhone(cleanPhone)) {
      return res.status(400).json({ success: false, message: 'Mobile number must be exactly 10 digits.' });
    }
    const dup = dataStore.users.find(u => u.id !== user.id && u.phone === cleanPhone);
    if (dup) {
      return res.status(409).json({ success: false, message: 'This phone number is already registered to another user.' });
    }
    user.phone = cleanPhone;
    if (user.role === 'PARENT') {
      syncParentPhoneAcrossStudents(user.id, cleanPhone);
    }
  }

  if (is_active !== undefined && user.id !== admin.id) {
    user.is_active = Boolean(is_active);
  }

  const busId = assigned_bus_id !== undefined ? (assigned_bus_id ? Number(assigned_bus_id) : null) : undefined;
  let routeId =
    assigned_route_id !== undefined
      ? assigned_route_id
        ? Number(assigned_route_id)
        : null
      : undefined;

  if (busId !== undefined && busId !== null) {
    const targetBus = dataStore.buses.find(b => b.id === busId);
    if (!targetBus) {
      return res.status(404).json({ success: false, message: 'Target bus not found.' });
    }
    if (routeId === undefined) routeId = targetBus.route_id ?? null;

    if (user.role === 'DRIVER') {
      const check = validateDriverAssignment(user.id, busId);
      if (!check.valid) {
        return res.status(check.status || 400).json({ success: false, message: check.error });
      }
      assignDriverToBus(targetBus, user.id);
      pushNotification({
        user_id: user.id,
        bus_id: targetBus.id,
        title: 'Bus Allocation Updated 🚌',
        message: `You have been assigned to Bus ${targetBus.bus_number}.`,
        type: 'GENERAL'
      });
    } else if (user.role === 'COORDINATOR') {
      const check = validateCoordinatorAssignment(user.id, busId);
      if (!check.valid) {
        return res.status(check.status || 400).json({ success: false, message: check.error });
      }
      assignCoordinatorToBus(targetBus, user.id);
      pushNotification({
        user_id: user.id,
        bus_id: targetBus.id,
        title: 'Coordinator Bus Updated 📋',
        message: `You have been assigned as coordinator for Bus ${targetBus.bus_number}.`,
        type: 'GENERAL'
      });
    }
  } else if (busId === null) {
    if (user.role === 'DRIVER') {
      const currentBus = dataStore.buses.find(b => b.driver_user_id === user.id);
      if (currentBus) assignDriverToBus(currentBus, null);
    } else if (user.role === 'COORDINATOR') {
      const currentBus = dataStore.buses.find(b => b.coordinator_user_id === user.id);
      if (currentBus) assignCoordinatorToBus(currentBus, null);
    }
  }

  if (user.role === 'STUDENT') {
    const sp = dataStore.studentProfiles.find(s => s.user_id === user.id);
    if (sp) {
      if (parent_phone !== undefined) {
        const cleanParentPhone = String(parent_phone).trim();
        if (cleanParentPhone && !isValidPhone(cleanParentPhone)) {
          return res.status(400).json({ success: false, message: 'Parent phone must be exactly 10 digits.' });
        }
        sp.parent_phone = cleanParentPhone;
        syncParentStudentLinksForStudent(user.id, cleanParentPhone);
      }
      if (routeId !== undefined) {
        sp.assigned_route_id = routeId;
        if (busId === undefined && routeId) {
          const matchedBus = dataStore.buses.find(b => b.route_id === routeId && b.is_active);
          if (matchedBus) sp.assigned_bus_id = matchedBus.id;
        }
      }
      if (busId !== undefined) {
        sp.assigned_bus_id = busId;
      }
      if (busId !== undefined || routeId !== undefined) {
        pushNotification({
          user_id: user.id,
          bus_id: sp.assigned_bus_id,
          title: 'Route / Bus Assignment Updated 🚌',
          message: 'Your bus or route assignment was updated by Admin.',
          type: 'GENERAL'
        });
      }
    }
  } else if (user.role === 'STAFF') {
    const st = dataStore.staffProfiles.find(s => s.user_id === user.id);
    if (st) {
      if (designation !== undefined && String(designation).trim()) {
        st.designation = String(designation).trim();
      }
      if (routeId !== undefined) {
        st.assigned_route_id = routeId;
        if (busId === undefined && routeId) {
          const matchedBus = dataStore.buses.find(b => b.route_id === routeId && b.is_active);
          if (matchedBus) st.assigned_bus_id = matchedBus.id;
        }
      }
      if (busId !== undefined) {
        st.assigned_bus_id = busId;
      }
      if (busId !== undefined || routeId !== undefined) {
        pushNotification({
          user_id: user.id,
          bus_id: st.assigned_bus_id,
          title: 'Staff Bus Assignment Updated 🚌',
          message: 'Your staff bus or route assignment was updated by Admin.',
          type: 'GENERAL'
        });
      }
    }
  }

  logAudit({
    actor_user_id: admin.id,
    action: 'UPDATE_USER',
    target_type: 'USER',
    target_id: user.id,
    details: `Updated user ${user.full_name} (${user.role}).`,
    ip_address: req.ip
  });
  dataStore.saveToDisk();

  const { password_hash: _, ...safeUser } = user;
  return res.json({ success: true, message: 'User updated successfully.', user: safeUser });
});

// POST /api/admin/users/create
router.post('/users/create', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const admin = req.user!;
    const { role, full_name, email, phone, password, ...extra } = req.body;
    if (!role || !full_name || !email || !phone) {
      return res.status(400).json({ success: false, message: 'Role, name, email, and phone are required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanPhone = String(phone).trim();
    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }
    if (!isValidPhone(cleanPhone)) {
      return res.status(400).json({ success: false, message: 'Mobile number must be exactly 10 digits.' });
    }
    const existing = dataStore.users.find(
      u => u.email.toLowerCase() === cleanEmail || u.phone === cleanPhone
    );
    if (existing) {
      return res.status(409).json({ success: false, message: 'Email or phone already exists.' });
    }

    const password_hash = await bcrypt.hash(password || 'Password@123', 10);
    const newId = nextId(dataStore.users);
    const user = {
      id: newId,
      role,
      full_name: String(full_name).trim(),
      email: cleanEmail,
      phone: cleanPhone,
      password_hash,
      is_active: true,
      created_at: new Date().toISOString()
    };
    dataStore.users.push(user);

    const busId = extra.assigned_bus_id ? Number(extra.assigned_bus_id) : null;
    const bus = busId ? dataStore.buses.find(b => b.id === busId) : null;
    const routeId = Number(extra.assigned_route_id) || bus?.route_id || dataStore.routes[0]?.id || 1;

    if (role === 'STUDENT' && extra.parent_phone && !isValidPhone(String(extra.parent_phone))) {
      return res.status(400).json({ success: false, message: 'Parent phone must be exactly 10 digits.' });
    }

    if (role === 'COORDINATOR') {
      if (bus) {
        if (bus.coordinator_user_id) {
          return res.status(409).json({
            success: false,
            message: `Bus ${bus.bus_number} already has an assigned coordinator. Leave bus unassigned or reassign from Buses tab.`
          });
        }
      }
      dataStore.coordinatorProfiles.push({
        id: nextId(dataStore.coordinatorProfiles),
        user_id: newId,
        assigned_bus_id: bus ? bus.id : null,
        assigned_route_id: bus ? bus.route_id ?? routeId : null,
        department: extra.department || 'General'
      });
      if (bus) bus.coordinator_user_id = newId;
      getCoordinatorPermissions(newId);
    } else if (role === 'DRIVER') {
      if (bus && bus.driver_user_id) {
        return res.status(409).json({
          success: false,
          message: `Bus ${bus.bus_number} already has an assigned driver. Leave bus unassigned or use Change Driver.`
        });
      }
      dataStore.driverProfiles.push({
        id: nextId(dataStore.driverProfiles),
        user_id: newId,
        assigned_bus_id: bus ? bus.id : null,
        assigned_route_id: bus ? bus.route_id ?? routeId : null,
        license_number: extra.license_number || 'LIC-NEW'
      });
      if (bus) bus.driver_user_id = newId;
    } else if (role === 'STUDENT') {
      const resolvedBusId = busId || dataStore.buses.find(b => b.route_id === routeId)?.id || dataStore.buses[0]?.id || 1;
      const cleanParentPhone = String(extra.parent_phone || '').trim();
      dataStore.studentProfiles.push({
        id: nextId(dataStore.studentProfiles),
        user_id: newId,
        pickup_point: extra.pickup_point || 'Kawala Naka Chowk',
        pickup_lat: Number(extra.pickup_lat) || 16.7088,
        pickup_lng: Number(extra.pickup_lng) || 74.2541,
        drop_location: extra.drop_location || 'SGI Main Campus Gate (Atigre)',
        drop_lat: 16.7431,
        drop_lng: 74.3704,
        assigned_bus_id: resolvedBusId,
        assigned_route_id: routeId,
        parent_phone: cleanParentPhone,
        fee_status: 'APPROVED',
        rejection_reason: null
      });
      syncParentStudentLinksForStudent(newId, cleanParentPhone);
    } else if (role === 'STAFF') {
      const resolvedBusId = busId || dataStore.buses.find(b => b.route_id === routeId)?.id || dataStore.buses[0]?.id || 1;
      dataStore.staffProfiles.push({
        id: nextId(dataStore.staffProfiles),
        user_id: newId,
        designation: extra.designation || 'Teaching / Admin Staff',
        pickup_point: extra.pickup_point || 'Shiroli Naka / MIDC Gate',
        pickup_lat: Number(extra.pickup_lat) || 16.7320,
        pickup_lng: Number(extra.pickup_lng) || 74.2890,
        drop_location: extra.drop_location || 'SGI Main Campus Gate (Atigre)',
        drop_lat: 16.7431,
        drop_lng: 74.3704,
        assigned_bus_id: resolvedBusId,
        assigned_route_id: routeId,
        transport_status: 'APPROVED',
        salary_deduction_consent: true
      });
    } else if (role === 'PARENT') {
      dataStore.parentProfiles.push({
        id: nextId(dataStore.parentProfiles),
        user_id: newId,
        created_at: new Date().toISOString()
      });
      for (const sp of dataStore.studentProfiles) {
        if (sp.parent_phone && sp.parent_phone === cleanPhone) {
          syncParentStudentLinksForStudent(sp.user_id, cleanPhone);
        }
      }
    }

    logAudit({
      actor_user_id: admin.id,
      action: 'CREATE_USER',
      target_type: 'USER',
      target_id: newId,
      details: `Created user ${user.full_name} (${role}).`,
      ip_address: req.ip
    });

    dataStore.saveToDisk();
    const { password_hash: _, ...safeUser } = user;
    return res.status(201).json({ success: true, message: 'User created successfully.', user: safeUser });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/admin/trip-permission (and /permissions/trip-control)
function handleTripPermission(req: AuthenticatedRequest, res: Response) {
  const admin = req.user!;
  const { bus_id, coordinator_user_id, is_permitted } = req.body;
  const coordId = Number(coordinator_user_id);
  const busId = Number(bus_id) || getCoordinatorAssignedBusId(coordId) || 1;

  let perm = dataStore.tripPermissions.find(
    p => p.bus_id === busId && p.coordinator_user_id === coordId
  );

  if (perm) {
    perm.is_permitted = Boolean(is_permitted);
  } else {
    perm = {
      id: nextId(dataStore.tripPermissions),
      bus_id: busId,
      coordinator_user_id: coordId,
      is_permitted: Boolean(is_permitted)
    };
    dataStore.tripPermissions.push(perm);
  }

  const coordPerms = getCoordinatorPermissions(coordId);
  coordPerms.can_control_trip = Boolean(is_permitted);
  coordPerms.updated_by_admin_id = admin.id;
  coordPerms.updated_at = new Date().toISOString();

  logAudit({
    actor_user_id: admin.id,
    action: is_permitted ? 'GRANT_TRIP_PERMISSION' : 'REVOKE_TRIP_PERMISSION',
    target_type: 'COORDINATOR_PERMISSIONS',
    target_id: coordId,
    details: `${is_permitted ? 'Granted' : 'Revoked'} substitute trip control on Bus #${busId} to Coordinator #${coordId}.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: `Trip control permission ${is_permitted ? 'granted' : 'revoked'}.`,
    permission: perm,
    coordinatorPermissions: coordPerms
  });
}

router.post('/trip-permission', handleTripPermission);
router.post('/permissions/trip-control', handleTripPermission);

// POST /api/admin/permissions/coordinator (Granular coordinator permissions)
function handleCoordinatorPermissions(req: AuthenticatedRequest, res: Response) {
  const admin = req.user!;
  const { coordinator_user_id, permissions } = req.body;
  const coordId = Number(coordinator_user_id);
  const coordUser = dataStore.users.find(u => u.id === coordId && u.role === 'COORDINATOR');

  if (!coordUser) {
    return res.status(404).json({ success: false, message: 'Coordinator not found.' });
  }

  const record = getCoordinatorPermissions(coordId);
  const validKeys: CoordinatorPermissionKey[] = [
    'can_control_trip',
    'can_manage_approvals',
    'can_manage_complaints',
    'can_manage_lost_found',
    'can_view_fee_receipts',
    'can_create_announcements',
    'can_manage_breakdowns',
    'can_view_emergencies'
  ];

  const changed: string[] = [];
  for (const key of validKeys) {
    if (permissions && typeof permissions[key] === 'boolean') {
      if (record[key] !== permissions[key]) {
        changed.push(`${key}=${permissions[key]}`);
      }
      record[key] = permissions[key];
    }
  }
  record.updated_by_admin_id = admin.id;
  record.updated_at = new Date().toISOString();

  // Keep tripPermissions synced with can_control_trip
  const busId = getCoordinatorAssignedBusId(coordId);
  if (busId) {
    let tp = dataStore.tripPermissions.find(
      p => p.bus_id === busId && p.coordinator_user_id === coordId
    );
    if (tp) {
      tp.is_permitted = record.can_control_trip;
    } else {
      dataStore.tripPermissions.push({
        id: nextId(dataStore.tripPermissions),
        bus_id: busId,
        coordinator_user_id: coordId,
        is_permitted: record.can_control_trip
      });
    }
  }

  if (changed.length > 0) {
    pushNotification({
      user_id: coordId,
      bus_id: busId,
      title: 'Coordinator Permissions Updated',
      message: `Admin updated your role permissions (${changed.join(', ')}).`,
      type: 'GENERAL'
    });
  }

  logAudit({
    actor_user_id: admin.id,
    action: 'UPDATE_COORDINATOR_PERMISSIONS',
    target_type: 'COORDINATOR_PERMISSIONS',
    target_id: coordId,
    details: `Updated permissions for ${coordUser.full_name}: ${changed.join(', ') || 'no changes'}.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: 'Coordinator permissions updated successfully.',
    permissions: record
  });
}

router.post('/permissions/coordinator', handleCoordinatorPermissions);
router.post('/coordinator-permissions', handleCoordinatorPermissions);

// GET /api/admin/audit (and /audit-logs)
function handleGetAudit(_req: AuthenticatedRequest, res: Response) {
  const logs = dataStore.auditLogs.map(l => {
    const actor = l.actor_user_id ? dataStore.users.find(u => u.id === l.actor_user_id) : null;
    return {
      ...l,
      actor_name: actor?.full_name || 'System'
    };
  });
  return res.json({ success: true, data: logs, logs });
}

router.get('/audit', handleGetAudit);
router.get('/audit-logs', handleGetAudit);

// Helper: Safely block or complete an active trip before driver reassignment / bus deallocation
function resolveActiveTripBeforeBusChange(
  busId: number,
  adminId: number,
  forceEnd: boolean,
  ip: string | undefined,
  actionContext: string
): { blocked: boolean; status?: number; message?: string; closedTripId?: number } {
  const activeTrip = dataStore.trips.find(t => t.bus_id === busId && t.status === 'ACTIVE');
  if (!activeTrip) return { blocked: false };

  if (!forceEnd) {
    return {
      blocked: true,
      status: 409,
      message: `This bus has an ACTIVE trip (Trip #${activeTrip.id}, controller_role=${activeTrip.controller_role}, controller_user_id=${activeTrip.controller_user_id}). Confirm closing the previous trip before ${actionContext}.`
    };
  }

  // Safely complete the old trip while preserving original controller_user_id and tripLocationHistory
  activeTrip.status = 'COMPLETED';
  activeTrip.end_time = new Date().toISOString();
  activeTrip.end_lat = activeTrip.current_lat ?? activeTrip.end_lat ?? null;
  activeTrip.end_lng = activeTrip.current_lng ?? activeTrip.end_lng ?? null;
  activeTrip.last_updated = new Date().toISOString();

  logAudit({
    actor_user_id: adminId,
    action: 'ADMIN_CLOSED_ACTIVE_TRIP',
    target_type: 'TRIP',
    target_id: activeTrip.id,
    details: `Admin closed active Trip #${activeTrip.id} (preserved controller_user_id=${activeTrip.controller_user_id}) during ${actionContext}.`,
    ip_address: ip
  });

  return { blocked: false, closedTripId: activeTrip.id };
}

// POST /api/admin/buses/:id/change-driver
router.post('/buses/:id/change-driver', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const busId = Number(req.params.id);
  const bus = dataStore.buses.find(b => b.id === busId);
  if (!bus) return res.status(404).json({ success: false, message: 'Bus not found.' });

  const { driver_user_id, force_end_active_trip } = req.body;
  const newDriverId = driver_user_id ? Number(driver_user_id) : null;

  if (newDriverId) {
    const check = validateDriverAssignment(newDriverId, bus.id);
    if (!check.valid) {
      return res.status(check.status || 400).json({ success: false, message: check.error });
    }
  }

  // Only block/close if changing to a different driver (or unassigning) while an active trip exists
  if (bus.driver_user_id !== newDriverId) {
    const tripGuard = resolveActiveTripBeforeBusChange(
      bus.id,
      admin.id,
      Boolean(force_end_active_trip),
      req.ip,
      'driver reassignment'
    );
    if (tripGuard.blocked) {
      return res.status(tripGuard.status || 409).json({
        success: false,
        code: 'ACTIVE_TRIP_EXISTS',
        message: tripGuard.message
      });
    }
  }

  const { previousDriverId } = assignDriverToBus(bus, newDriverId);
  const prevUser = previousDriverId ? dataStore.users.find(u => u.id === previousDriverId) : null;
  const newUser = newDriverId ? dataStore.users.find(u => u.id === newDriverId) : null;

  if (previousDriverId && previousDriverId !== newDriverId) {
    pushNotification({
      user_id: previousDriverId,
      bus_id: bus.id,
      title: 'Bus Allocation Changed',
      message: `You have been unassigned from Bus ${bus.bus_number} by Admin.`,
      type: 'GENERAL'
    });
  }
  if (newDriverId && newDriverId !== previousDriverId) {
    pushNotification({
      user_id: newDriverId,
      bus_id: bus.id,
      title: 'New Bus Allocated 🚌',
      message: `You have been assigned as the driver for Bus ${bus.bus_number}.`,
      type: 'GENERAL'
    });
  }
  if (bus.coordinator_user_id) {
    pushNotification({
      user_id: bus.coordinator_user_id,
      bus_id: bus.id,
      title: 'Driver Changed for Your Bus',
      message: newUser
        ? `Driver for Bus ${bus.bus_number} changed to ${newUser.full_name} (${newUser.phone}).`
        : `Driver was unassigned from Bus ${bus.bus_number}.`,
      type: 'GENERAL'
    });
  }

  notifyAllAdmins({
    bus_id: bus.id,
    title: 'Driver Assignment Updated',
    message: `Bus ${bus.bus_number} driver changed from ${prevUser?.full_name || 'Unassigned'} to ${newUser?.full_name || 'Unassigned'}.`,
    type: 'GENERAL',
    excludeUserId: admin.id
  });

  logAudit({
    actor_user_id: admin.id,
    action: 'CHANGE_BUS_DRIVER',
    target_type: 'BUS',
    target_id: bus.id,
    details: `Changed driver on ${bus.bus_number} from ${prevUser?.full_name || 'Unassigned'} to ${newUser?.full_name || 'Unassigned'}.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: newUser
      ? `Driver changed to ${newUser.full_name} for Bus ${bus.bus_number}.`
      : `Driver unassigned from Bus ${bus.bus_number}.`,
    data: enrichBus(bus)
  });
});

// POST /api/admin/buses/:id/change-coordinator
router.post('/buses/:id/change-coordinator', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const busId = Number(req.params.id);
  const bus = dataStore.buses.find(b => b.id === busId);
  if (!bus) return res.status(404).json({ success: false, message: 'Bus not found.' });

  const { coordinator_user_id } = req.body;
  const newCoordId = coordinator_user_id ? Number(coordinator_user_id) : null;

  if (newCoordId) {
    const check = validateCoordinatorAssignment(newCoordId, bus.id);
    if (!check.valid) {
      return res.status(check.status || 400).json({ success: false, message: check.error });
    }
  }

  const { previousCoordinatorId } = assignCoordinatorToBus(bus, newCoordId);
  const prevUser = previousCoordinatorId ? dataStore.users.find(u => u.id === previousCoordinatorId) : null;
  const newUser = newCoordId ? dataStore.users.find(u => u.id === newCoordId) : null;

  if (previousCoordinatorId && previousCoordinatorId !== newCoordId) {
    pushNotification({
      user_id: previousCoordinatorId,
      bus_id: bus.id,
      title: 'Coordinator Assignment Changed',
      message: `You have been unassigned from Bus ${bus.bus_number} by Admin.`,
      type: 'GENERAL'
    });
  }
  if (newCoordId && newCoordId !== previousCoordinatorId) {
    pushNotification({
      user_id: newCoordId,
      bus_id: bus.id,
      title: 'Coordinator Assignment 📋',
      message: `You have been assigned as coordinator for Bus ${bus.bus_number}.`,
      type: 'GENERAL'
    });
  }

  logAudit({
    actor_user_id: admin.id,
    action: 'CHANGE_BUS_COORDINATOR',
    target_type: 'BUS',
    target_id: bus.id,
    details: `Changed coordinator on ${bus.bus_number} from ${prevUser?.full_name || 'Unassigned'} to ${newUser?.full_name || 'Unassigned'}.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: newUser
      ? `Coordinator changed to ${newUser.full_name} for Bus ${bus.bus_number}.`
      : `Coordinator unassigned from Bus ${bus.bus_number}.`,
    data: enrichBus(bus)
  });
});

function buildBusWiseReportPayload(busId: number) {
  const bus = dataStore.buses.find(b => b.id === busId);
  if (!bus) return null;

  const enriched = enrichBus(bus);
  const route = bus.route_id ? dataStore.routes.find(r => r.id === bus.route_id) : null;

  const seenStudentUserIds = new Set<number>();
  const students = dataStore.studentProfiles
    .filter(sp => sp.assigned_bus_id === bus.id)
    .filter(sp => {
      if (seenStudentUserIds.has(sp.user_id)) return false;
      seenStudentUserIds.add(sp.user_id);
      return true;
    })
    .map(sp => {
      const user = dataStore.users.find(u => u.id === sp.user_id);
      const stRoute = sp.assigned_route_id
        ? dataStore.routes.find(r => r.id === sp.assigned_route_id)
        : route;
      const parentLink = dataStore.parentStudentLinks.find(l => l.student_user_id === sp.user_id);
      const linkedParent = parentLink
        ? dataStore.users.find(u => u.id === parentLink.parent_user_id)
        : sp.parent_phone
        ? dataStore.users.find(u => u.role === 'PARENT' && u.phone === sp.parent_phone)
        : null;

      return {
        student_profile_id: sp.id,
        student_user_id: sp.user_id,
        student_name: user?.full_name || 'N/A',
        student_phone: user?.phone || 'N/A',
        parent_name: linkedParent?.full_name || 'Not Linked',
        parent_phone: linkedParent?.phone || sp.parent_phone || 'N/A',
        assigned_route: stRoute?.route_name || 'Unassigned',
        assigned_bus_number: bus.bus_number,
        pickup_point: sp.pickup_point,
        drop_location: sp.drop_location,
        fee_status: sp.fee_status
      };
    })
    .sort((a, b) => a.student_name.localeCompare(b.student_name));

  const seenStaffUserIds = new Set<number>();
  const staff = dataStore.staffProfiles
    .filter(st => st.assigned_bus_id === bus.id)
    .filter(st => {
      if (seenStaffUserIds.has(st.user_id)) return false;
      seenStaffUserIds.add(st.user_id);
      return true;
    })
    .map(st => {
      const user = dataStore.users.find(u => u.id === st.user_id);
      const stRoute = st.assigned_route_id
        ? dataStore.routes.find(r => r.id === st.assigned_route_id)
        : route;
      return {
        staff_profile_id: st.id,
        staff_user_id: st.user_id,
        staff_name: user?.full_name || 'N/A',
        staff_phone: user?.phone || 'N/A',
        designation: st.designation || 'Staff',
        assigned_bus_number: bus.bus_number,
        assigned_route: stRoute?.route_name || 'Unassigned',
        transport_status: st.transport_status
      };
    })
    .sort((a, b) => a.staff_name.localeCompare(b.staff_name));

  return {
    busInfo: {
      bus_id: bus.id,
      bus_number: bus.bus_number,
      registration_number: bus.registration_number || bus.bus_number,
      model: bus.model,
      capacity: bus.capacity,
      route_id: route?.id ?? null,
      route_name: route?.route_name || 'Unassigned',
      primary_drop_point: route?.primary_drop_point || route?.end_point || 'N/A',
      driver_name: enriched.driver_name,
      driver_phone: enriched.driver_phone || 'N/A',
      coordinator_name: enriched.coordinator_name,
      coordinator_phone: enriched.coordinator_phone || 'N/A'
    },
    students,
    staff
  };
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

// GET /api/admin/reports/assigned-buses
router.get('/reports/assigned-buses', (_req: AuthenticatedRequest, res: Response) => {
  const rows = dataStore.buses.map(b => {
    const eb = enrichBus(b);
    const route = b.route_id ? dataStore.routes.find(r => r.id === b.route_id) : null;
    return {
      bus_id: b.id,
      bus_number: b.bus_number,
      registration_number: b.registration_number || b.bus_number,
      model: b.model,
      capacity: b.capacity,
      route_id: route?.id ?? null,
      route_name: route?.route_name || 'Unassigned',
      primary_drop_point: route?.primary_drop_point || route?.end_point || 'N/A',
      driver_user_id: eb.driver_user_id,
      driver_name: eb.driver_name,
      driver_phone: eb.driver_phone || 'N/A',
      coordinator_user_id: eb.coordinator_user_id,
      coordinator_name: eb.coordinator_name,
      coordinator_phone: eb.coordinator_phone || 'N/A',
      assigned_students_count: eb.assigned_students_count,
      assigned_staff_count: eb.assigned_staff_count
    };
  });
  return res.json({ success: true, data: rows });
});

// GET /api/admin/reports/assigned-buses/export
router.get('/reports/assigned-buses/export', (_req: AuthenticatedRequest, res: Response) => {
  const headers = [
    'Bus Number',
    'Registration Number',
    'Model',
    'Route Name',
    'Primary Drop Point',
    'Driver Name',
    'Driver Phone',
    'Coordinator Name',
    'Coordinator Phone',
    'Students Count',
    'Staff Count'
  ];
  const lines = [headers.map(csvCell).join(',')];
  for (const b of dataStore.buses) {
    const eb = enrichBus(b);
    const route = b.route_id ? dataStore.routes.find(r => r.id === b.route_id) : null;
    lines.push(
      [
        b.bus_number,
        b.registration_number || b.bus_number,
        b.model,
        route?.route_name || 'Unassigned',
        route?.primary_drop_point || route?.end_point || 'N/A',
        eb.driver_name,
        eb.driver_phone || 'N/A',
        eb.coordinator_name,
        eb.coordinator_phone || 'N/A',
        eb.assigned_students_count,
        eb.assigned_staff_count
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return res.json({
    success: true,
    filename: `assigned_buses_report_${new Date().toISOString().slice(0, 10)}.csv`,
    csv: lines.join('\n')
  });
});

// GET /api/admin/reports/bus-wise/:busId
router.get('/reports/bus-wise/:busId', (req: AuthenticatedRequest, res: Response) => {
  const busId = Number(req.params.busId);
  const report = buildBusWiseReportPayload(busId);
  if (!report) {
    return res.status(404).json({ success: false, message: 'Bus not found.' });
  }
  return res.json({ success: true, data: report });
});

// GET /api/admin/reports/bus-wise/:busId/export
router.get('/reports/bus-wise/:busId/export', (req: AuthenticatedRequest, res: Response) => {
  const busId = Number(req.params.busId);
  const report = buildBusWiseReportPayload(busId);
  if (!report) {
    return res.status(404).json({ success: false, message: 'Bus not found.' });
  }

  const lines: string[] = [];
  lines.push('BUS INFORMATION');
  lines.push(
    [
      'Bus Number',
      'Registration Number',
      'Route Name',
      'Primary Drop Point',
      'Driver Name',
      'Driver Phone',
      'Coordinator Name',
      'Coordinator Phone'
    ]
      .map(csvCell)
      .join(',')
  );
  lines.push(
    [
      report.busInfo.bus_number,
      report.busInfo.registration_number,
      report.busInfo.route_name,
      report.busInfo.primary_drop_point,
      report.busInfo.driver_name,
      report.busInfo.driver_phone,
      report.busInfo.coordinator_name,
      report.busInfo.coordinator_phone
    ]
      .map(csvCell)
      .join(',')
  );

  lines.push('');
  lines.push('STUDENT INFORMATION');
  lines.push(
    ['Student Name', 'Student Phone', 'Parent Name', 'Parent Phone', 'Assigned Route', 'Assigned Bus Number']
      .map(csvCell)
      .join(',')
  );
  for (const s of report.students) {
    lines.push(
      [s.student_name, s.student_phone, s.parent_name, s.parent_phone, s.assigned_route, s.assigned_bus_number]
        .map(csvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push('STAFF INFORMATION');
  lines.push(
    ['Staff Name', 'Staff Phone', 'Role / Designation', 'Assigned Bus Number', 'Assigned Route']
      .map(csvCell)
      .join(',')
  );
  for (const st of report.staff) {
    lines.push(
      [st.staff_name, st.staff_phone, st.designation, st.assigned_bus_number, st.assigned_route]
        .map(csvCell)
        .join(',')
    );
  }

  return res.json({
    success: true,
    filename: `bus_wise_report_${report.busInfo.bus_number}_${new Date().toISOString().slice(0, 10)}.csv`,
    csv: lines.join('\n')
  });
});

function autoAssignUnassignedMembersToBus(
  bus: (typeof dataStore.buses)[number],
  route: (typeof dataStore.routes)[number]
) {
  const seatSplit = getBusSeatSplit(bus);
  let currentStudents = dataStore.studentProfiles.filter(
    s => s.assigned_bus_id === bus.id && s.fee_status === 'APPROVED'
  ).length;
  let currentStaff = dataStore.staffProfiles.filter(
    s => s.assigned_bus_id === bus.id && s.transport_status === 'APPROVED'
  ).length;

  const routeCity = String(route.city || '').trim().toLowerCase();
  const stopNames = new Set((route.stops || []).map(st => st.stop_name));
  const matchesRoute = (p: { assigned_route_id: number | null; city?: string; pickup_point?: string }) => {
    if (p.assigned_route_id === route.id) return true;
    if (p.assigned_route_id) return false;
    const pCity = String(p.city || '').trim().toLowerCase();
    return Boolean((routeCity && pCity && pCity === routeCity) || (p.pickup_point && stopNames.has(p.pickup_point)));
  };

  for (const sp of dataStore.studentProfiles) {
    if (sp.fee_status !== 'APPROVED' || sp.assigned_bus_id) continue;
    if (!matchesRoute(sp)) continue;
    if (currentStudents >= seatSplit.studentSeats || currentStudents + currentStaff >= seatSplit.capacity) break;
    sp.assigned_bus_id = bus.id;
    sp.assigned_route_id = route.id;
    currentStudents += 1;
  }

  for (const st of dataStore.staffProfiles) {
    if (st.transport_status !== 'APPROVED' || st.assigned_bus_id) continue;
    if (!matchesRoute(st)) continue;
    if (currentStaff >= seatSplit.staffSeats || currentStudents + currentStaff >= seatSplit.capacity) break;
    st.assigned_bus_id = bus.id;
    st.assigned_route_id = route.id;
    currentStaff += 1;
  }
}

// POST /api/admin/buses/:id/allocate — Allocate bus to a route, driver, and coordinator (no conflicts)
router.post('/buses/:id/allocate', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const busId = Number(req.params.id);
  const bus = dataStore.buses.find(b => b.id === busId);
  if (!bus) return res.status(404).json({ success: false, message: 'Bus not found.' });

  if (bus.route_id) {
    return res.status(409).json({
      success: false,
      message: `Bus ${bus.bus_number} is already allocated. Deallocate it first before reassigning.`
    });
  }

  const { route_id, driver_user_id, coordinator_user_id, student_fee, staff_fee } = req.body;
  const routeId = Number(route_id);
  const route = dataStore.routes.find(r => r.id === routeId);
  if (!route) {
    return res.status(400).json({ success: false, message: 'Please select a valid route.' });
  }

  const driverId = driver_user_id ? Number(driver_user_id) : null;
  const coordId = coordinator_user_id ? Number(coordinator_user_id) : null;

  if (driverId) {
    const check = validateDriverAssignment(driverId, bus.id);
    if (!check.valid) {
      return res.status(check.status || 400).json({ success: false, message: check.error });
    }
  }
  if (coordId) {
    const check = validateCoordinatorAssignment(coordId, bus.id);
    if (!check.valid) {
      return res.status(check.status || 400).json({ success: false, message: check.error });
    }
  }

  bus.route_id = route.id;
  if (student_fee !== undefined && !isNaN(Number(student_fee)) && Number(student_fee) > 0) {
    route.bus_fee = Number(student_fee);
  }
  if (staff_fee !== undefined && !isNaN(Number(staff_fee)) && Number(staff_fee) >= 0) {
    route.staff_fee = Number(staff_fee);
  }

  if (driverId !== null) assignDriverToBus(bus, driverId);
  if (coordId !== null) assignCoordinatorToBus(bus, coordId);
  autoAssignUnassignedMembersToBus(bus, route);

  logAudit({
    actor_user_id: admin.id,
    action: 'ALLOCATE_BUS',
    target_type: 'BUS',
    target_id: bus.id,
    details: `Allocated Bus ${bus.bus_number} to ${route.route_name}.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: `Bus ${bus.bus_number} allocated to ${route.route_name}.`,
    data: enrichBus(bus)
  });
});

// POST /api/admin/buses/:id/deallocate — Deallocate bus from its route, driver, and coordinator
router.post('/buses/:id/deallocate', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const busId = Number(req.params.id);
  const bus = dataStore.buses.find(b => b.id === busId);
  if (!bus) return res.status(404).json({ success: false, message: 'Bus not found.' });

  const tripGuard = resolveActiveTripBeforeBusChange(
    bus.id,
    admin.id,
    Boolean(req.body?.force_end_active_trip),
    req.ip,
    'bus deallocation'
  );
  if (tripGuard.blocked) {
    return res.status(tripGuard.status || 409).json({
      success: false,
      code: 'ACTIVE_TRIP_EXISTS',
      message: tripGuard.message
    });
  }

  bus.route_id = null;
  assignDriverToBus(bus, null);
  assignCoordinatorToBus(bus, null);

  logAudit({
    actor_user_id: admin.id,
    action: 'DEALLOCATE_BUS',
    target_type: 'BUS',
    target_id: bus.id,
    details: `Deallocated Bus ${bus.bus_number} (route, driver, and coordinator cleared).`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: `Bus ${bus.bus_number} deallocated and is now available.`,
    data: enrichBus(bus)
  });
});

// POST /api/admin/trips/:tripId/close-orphaned — Secure Admin recovery for an orphaned active trip
router.post('/trips/:tripId/close-orphaned', (req: AuthenticatedRequest, res: Response) => {
  const admin = req.user!;
  const tripId = Number(req.params.tripId);
  const trip = dataStore.trips.find(t => t.id === tripId && t.status === 'ACTIVE');
  if (!trip) {
    return res.status(404).json({ success: false, message: 'Active trip not found.' });
  }

  trip.status = 'COMPLETED';
  trip.end_time = new Date().toISOString();
  trip.end_lat = trip.current_lat ?? trip.end_lat ?? null;
  trip.end_lng = trip.current_lng ?? trip.end_lng ?? null;
  trip.last_updated = new Date().toISOString();

  logAudit({
    actor_user_id: admin.id,
    action: 'ADMIN_RECOVER_ORPHANED_TRIP',
    target_type: 'TRIP',
    target_id: trip.id,
    details: `Admin recovered/completed active Trip #${trip.id} on Bus #${trip.bus_id} (preserved controller_user_id=${trip.controller_user_id}).`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: `Trip #${trip.id} safely completed while preserving trip history.`,
    trip
  });
});

// GET /api/admin/live-tracking — Live GPS & ETA telemetry for all buses
router.get('/live-tracking', (_req: AuthenticatedRequest, res: Response) => {
  const busesTracking = dataStore.buses.map(bus => {
    const enriched = enrichBus(bus);
    const rawActiveTrip = dataStore.trips.find(t => t.bus_id === bus.id && t.status === 'ACTIVE') || null;
    const isLive = Boolean(
      rawActiveTrip &&
        rawActiveTrip.current_lat != null &&
        rawActiveTrip.current_lng != null
    );
    const activeTrip = isLive ? rawActiveTrip : null;
    const refTrip = activeTrip;

    const rawRoute = bus.route_id ? dataStore.routes.find(r => r.id === bus.route_id) || null : null;
    const tripDir: 'TO_COLLEGE' | 'FROM_COLLEGE' =
      refTrip?.direction === 'FROM_COLLEGE' ? 'FROM_COLLEGE' : 'TO_COLLEGE';
    const directionalStops = rawRoute ? getDirectionalStops(rawRoute, tripDir) : [];

    let etaToDestinationMins: number | null = null;
    let remainingDistanceKm: number | null = null;
    let nextStopName: string | null = null;
    let etaToNextStopMins: number | null = null;
    let stopEtas: Array<{
      stop_name: string;
      stop_order: number;
      distance_km: number;
      eta_mins: number;
    }> = [];

    if (refTrip && refTrip.current_lat != null && refTrip.current_lng != null && directionalStops.length > 0) {
      const refLat = Number(refTrip.current_lat);
      const refLng = Number(refTrip.current_lng);
      const speed = (refTrip.current_speed ?? 0) > 5 ? Number(refTrip.current_speed) : 30;
      const finalStop = directionalStops[directionalStops.length - 1];
      const destMeters = calculateDistanceMeters(
        refLat,
        refLng,
        finalStop.latitude,
        finalStop.longitude
      );
      remainingDistanceKm = Number((destMeters / 1000).toFixed(2));
      etaToDestinationMins = calculateETA(destMeters, speed);

      stopEtas = directionalStops.map(st => {
        const meters = calculateDistanceMeters(
          refLat,
          refLng,
          st.latitude,
          st.longitude
        );
        return {
          stop_name: st.stop_name,
          stop_order: st.stop_order,
          distance_km: Number((meters / 1000).toFixed(2)),
          eta_mins: calculateETA(meters, speed)
        };
      });

      const closest = stopEtas.reduce(
        (best, cur, idx) => (cur.distance_km < best.dist ? { dist: cur.distance_km, idx } : best),
        { dist: Infinity, idx: 0 }
      );
      const nextIdx =
        closest.dist < 0.15 && closest.idx < stopEtas.length - 1 ? closest.idx + 1 : closest.idx;
      nextStopName = stopEtas[nextIdx]?.stop_name || null;
      etaToNextStopMins = stopEtas[nextIdx]?.eta_mins ?? null;
    }

    const trailPoints = activeTrip
      ? dataStore.tripLocationHistory
          .filter(pt => pt.trip_id === activeTrip.id)
          .map(pt => ({ latitude: pt.latitude, longitude: pt.longitude }))
      : [];

    return {
      bus: enriched,
      route: rawRoute ? { ...rawRoute, stops: directionalStops } : null,
      isLive,
      activeTrip,
      lastKnownTrip: null,
      trailPoints,
      traveledKm: refTrip?.traveled_km ?? 0,
      remainingDistanceKm,
      etaToDestinationMins,
      nextStopName,
      etaToNextStopMins,
      stopEtas
    };
  });

  return res.json({
    success: true,
    data: busesTracking
  });
});

export default router;
