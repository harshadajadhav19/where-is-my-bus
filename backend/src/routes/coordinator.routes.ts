import { Router, Response } from 'express';
import { authenticate, requireRole, AuthenticatedRequest } from '../middleware/auth';
import { dataStore } from '../db/store';
import { getDirectionalStops } from '../utils/validation';
import { isTripLocationFresh } from '../services/geofence.service';
import {
  applyStaffDecision,
  getBusSeatSplit,
  getCoordinatorAssignedBusId,
  getCoordinatorPermissions,
  hasCoordinatorPermission
} from '../services/permissions.service';

const router = Router();

router.use(authenticate, requireRole('COORDINATOR'));

function getBusReceiptsForCoordinator(busId: number | null) {
  return dataStore.studentReceipts
    .filter(r => r.status === 'APPROVED')
    .map(r => {
      const sp = dataStore.studentProfiles.find(s => s.id === r.student_profile_id);
      if (!sp || (busId && sp.assigned_bus_id !== busId)) return null;
      const user = dataStore.users.find(u => u.id === sp.user_id);
      const bus = sp.assigned_bus_id ? dataStore.buses.find(b => b.id === sp.assigned_bus_id) : null;
      const reviewer = r.reviewed_by_admin_id
        ? dataStore.users.find(u => u.id === r.reviewed_by_admin_id)
        : null;
      return {
        ...r,
        receipt_number: `RCPT-${String(r.id).padStart(4, '0')}`,
        student_name: user?.full_name || 'N/A',
        student_email: user?.email || 'N/A',
        student_phone: user?.phone || 'N/A',
        pickup_point: sp.pickup_point || 'N/A',
        bus_number: bus?.bus_number || 'Unassigned',
        reviewed_by_name: reviewer?.full_name || null
      };
    })
    .filter(Boolean)
    .sort((a: any, b: any) => String(a.student_name).localeCompare(String(b.student_name)));
}

function getBusStaffForCoordinator(busId: number | null) {
  if (!busId) return [];
  return dataStore.staffProfiles
    .filter(s => s.assigned_bus_id === busId)
    .map(s => {
      const user = dataStore.users.find(u => u.id === s.user_id);
      const bus = s.assigned_bus_id ? dataStore.buses.find(b => b.id === s.assigned_bus_id) : null;
      return {
        ...s,
        designation: s.designation || 'Staff',
        full_name: user?.full_name || 'N/A',
        email: user?.email || 'N/A',
        phone: user?.phone || 'N/A',
        bus_number: bus?.bus_number || 'Unassigned'
      };
    })
    .sort((a, b) => a.full_name.localeCompare(b.full_name));
}

// GET /api/coordinator/dashboard
router.get('/dashboard', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const profile = dataStore.coordinatorProfiles.find(c => c.user_id === user.id);

  if (!profile) {
    return res.status(404).json({ success: false, message: 'Coordinator profile not found.' });
  }

  const busId = getCoordinatorAssignedBusId(user.id);
  const bus = busId ? dataStore.buses.find(b => b.id === busId) : null;
  const rawRoute = profile.assigned_route_id
    ? dataStore.routes.find(r => r.id === profile.assigned_route_id)
    : bus?.route_id
    ? dataStore.routes.find(r => r.id === bus.route_id)
    : null;
  const rawActiveTrip = bus
    ? dataStore.trips.find(t => t.bus_id === bus.id && t.status === 'ACTIVE') || null
    : null;
  const activeTrip =
    rawActiveTrip &&
    rawActiveTrip.current_lat != null &&
    rawActiveTrip.current_lng != null &&
    isTripLocationFresh(rawActiveTrip.last_updated)
      ? rawActiveTrip
      : null;
  const route = rawRoute
    ? {
        ...rawRoute,
        stops: getDirectionalStops(
          rawRoute,
          activeTrip?.direction === 'FROM_COLLEGE' ? 'FROM_COLLEGE' : 'TO_COLLEGE'
        )
      }
    : null;

  const permissions = getCoordinatorPermissions(user.id);
  const canControlTrip = Boolean(permissions.can_control_trip);

  // Read-only list of approved students assigned to this bus (sorted A-Z)
  const students = dataStore.studentProfiles
    .filter(s => s.assigned_bus_id === busId && s.fee_status === 'APPROVED')
    .map(s => {
      const studentUser = dataStore.users.find(u => u.id === s.user_id);
      return {
        id: s.id,
        user_id: s.user_id,
        name: studentUser?.full_name || 'N/A',
        student_phone: studentUser?.phone || 'N/A',
        student_email: studentUser?.email || 'N/A',
        parent_phone: s.parent_phone || 'N/A',
        pickup_point: s.pickup_point,
        drop_location: s.drop_location,
        fee_status: s.fee_status
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const trailPoints = activeTrip
    ? dataStore.tripLocationHistory
        .filter(pt => pt.trip_id === activeTrip.id)
        .map(pt => ({ latitude: pt.latitude, longitude: pt.longitude }))
    : [];

  const driverProf = bus
    ? dataStore.driverProfiles.find(
        d => d.user_id === bus.driver_user_id || d.assigned_bus_id === bus.id
      )
    : null;
  const driverUser = driverProf ? dataStore.users.find(u => u.id === driverProf.user_id) : null;
  const seatSplit = bus ? getBusSeatSplit(bus) : null;

  const staffRoster = getBusStaffForCoordinator(busId);
  const feeReceipts = getBusReceiptsForCoordinator(busId);
  const approvalReceipts: any[] = [];
  const approvalStaff = permissions.can_manage_approvals ? staffRoster : [];

  const breakdowns = busId
    ? dataStore.breakdowns
        .filter(b => b.bus_id === busId)
        .map(b => {
          const driver = dataStore.users.find(u => u.id === b.driver_user_id);
          return {
            ...b,
            bus_number: bus?.bus_number || `Bus #${b.bus_id}`,
            driver_name: driver?.full_name || 'Driver'
          };
        })
    : [];

  const emergencies =
    permissions.can_view_emergencies && busId
      ? dataStore.emergencyAlerts
          .filter(e => e.bus_id === busId)
          .map(e => {
            const reporter = dataStore.users.find(u => u.id === e.user_id);
            return {
              ...e,
              reporter_name: reporter?.full_name || 'User',
              reporter_phone: reporter?.phone || '',
              bus_number: bus?.bus_number || `Bus #${e.bus_id}`
            };
          })
      : [];

  const busStaffCount = busId
    ? dataStore.staffProfiles.filter(s => s.assigned_bus_id === busId && s.transport_status === 'APPROVED').length
    : 0;

  return res.json({
    success: true,
    data: {
      coordinator: {
        id: user.id,
        name: user.full_name,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        department: profile.department
      },
      bus: bus
        ? {
            ...bus,
            student_seats: seatSplit?.studentSeats,
            staff_seats: seatSplit?.staffSeats,
            driver_name: driverUser?.full_name || 'Assigned Driver',
            driver_phone: driverUser?.phone || ''
          }
        : null,
      route,
      students,
      staff: staffRoster,
      busStats: {
        approvedStudents: students.length,
        approvedStaff: busStaffCount,
        studentSeats: seatSplit?.studentSeats ?? 0,
        staffSeats: seatSplit?.staffSeats ?? 0,
        totalCapacity: seatSplit?.capacity ?? 0
      },
      permissions,
      feeReceipts,
      approvalReceipts,
      approvalStaff,
      breakdowns,
      emergencies,
      activeTrip,
      trailPoints,
      traveledKm: activeTrip?.traveled_km ?? 0,
      canControlTrip
    }
  });
});

// GET /api/coordinator/receipts (Gated by can_view_fee_receipts)
router.get('/receipts', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  if (!hasCoordinatorPermission(user, 'can_view_fee_receipts')) {
    return res.status(403).json({
      success: false,
      message: 'Permission denied: Admin has not enabled fee receipt viewing for you.'
    });
  }
  const busId = getCoordinatorAssignedBusId(user.id);
  const receipts = getBusReceiptsForCoordinator(busId);
  return res.json({ success: true, data: receipts, receipts });
});

// GET /api/coordinator/approvals (Gated by can_manage_approvals)
router.get('/approvals', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  if (!hasCoordinatorPermission(user, 'can_manage_approvals')) {
    return res.status(403).json({
      success: false,
      message: 'Permission denied: Admin has not granted approval management permission.'
    });
  }
  const busId = getCoordinatorAssignedBusId(user.id);
  return res.json({
    success: true,
    receipts: getBusReceiptsForCoordinator(busId),
    staffList: getBusStaffForCoordinator(busId)
  });
});

// POST /api/coordinator/approvals/receipts/:id/approve — Disabled: Only Admin can approve/reject fee receipts
router.post('/approvals/receipts/:id/approve', (_req: AuthenticatedRequest, res: Response) => {
  return res.status(403).json({
    success: false,
    message: 'Forbidden: Only Admin can approve or reject fee receipts.'
  });
});

// POST /api/coordinator/approvals/receipts/:id/reject — Disabled: Only Admin can approve/reject fee receipts
router.post('/approvals/receipts/:id/reject', (_req: AuthenticatedRequest, res: Response) => {
  return res.status(403).json({
    success: false,
    message: 'Forbidden: Only Admin can approve or reject fee receipts.'
  });
});

// POST /api/coordinator/approvals/staff/:id/approve
router.post('/approvals/staff/:id/approve', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  if (!hasCoordinatorPermission(user, 'can_manage_approvals')) {
    return res.status(403).json({
      success: false,
      message: 'Permission denied: Admin has not authorized approval management.'
    });
  }
  const busId = getCoordinatorAssignedBusId(user.id);
  const staff = dataStore.staffProfiles.find(s => s.id === Number(req.params.id));
  if (!staff) return res.status(404).json({ success: false, message: 'Staff profile not found.' });
  if (busId && staff.assigned_bus_id && staff.assigned_bus_id !== busId) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Coordinators can only approve staff requests for their assigned bus.'
    });
  }

  const result = applyStaffDecision({
    reviewerId: user.id,
    reviewerRole: 'COORDINATOR',
    staffProfileId: staff.id,
    decision: 'APPROVED',
    busId: busId || staff.assigned_bus_id || undefined,
    ip: req.ip
  });
  if ('error' in result) return res.status(result.status ?? 500).json({ success: false, message: result.error });
  return res.json({ success: true, message: 'Staff transport approved by Coordinator.' });
});

// POST /api/coordinator/approvals/staff/:id/reject
router.post('/approvals/staff/:id/reject', (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  if (!hasCoordinatorPermission(user, 'can_manage_approvals')) {
    return res.status(403).json({
      success: false,
      message: 'Permission denied: Admin has not authorized approval management.'
    });
  }
  const busId = getCoordinatorAssignedBusId(user.id);
  const staff = dataStore.staffProfiles.find(s => s.id === Number(req.params.id));
  if (!staff) return res.status(404).json({ success: false, message: 'Staff profile not found.' });
  if (busId && staff.assigned_bus_id && staff.assigned_bus_id !== busId) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Coordinators can only reject staff requests for their assigned bus.'
    });
  }

  const result = applyStaffDecision({
    reviewerId: user.id,
    reviewerRole: 'COORDINATOR',
    staffProfileId: staff.id,
    decision: 'REJECTED',
    reason: req.body?.reason,
    ip: req.ip
  });
  if ('error' in result) return res.status(result.status ?? 500).json({ success: false, message: result.error });
  return res.json({ success: true, message: 'Staff transport rejected by Coordinator.' });
});

export default router;
