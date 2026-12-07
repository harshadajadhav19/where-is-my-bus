import { Router, Response } from 'express';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import { dataStore, nextId } from '../db/store';
import {
  getCoordinatorAssignedBusId,
  getUserAssignedBusId,
  hasCoordinatorPermission,
  logAudit,
  pushNotification
} from '../services/permissions.service';

const router = Router();

function enrichBreakdown(b: (typeof dataStore.breakdowns)[number]) {
  const bus = dataStore.buses.find(busItem => busItem.id === b.bus_id);
  const driver = dataStore.users.find(u => u.id === b.driver_user_id);
  const resolver = b.resolved_by_user_id
    ? dataStore.users.find(u => u.id === b.resolved_by_user_id)
    : null;
  return {
    ...b,
    bus_number: bus?.bus_number || `Bus #${b.bus_id}`,
    driver_name: driver?.full_name || 'N/A',
    driver_phone: driver?.phone || '',
    resolved_by_name: resolver?.full_name || null
  };
}

// POST /api/breakdown (Driver or authorized Coordinator reports breakdown)
router.post('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    if (user.role !== 'DRIVER' && user.role !== 'COORDINATOR' && user.role !== 'ADMIN') {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Only Drivers, Coordinators, or Admin can report breakdowns.'
      });
    }

    if (user.role === 'COORDINATOR' && !hasCoordinatorPermission(user, 'can_manage_breakdowns')) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied: Admin has not authorized breakdown reporting for you.'
      });
    }

    const { bus_id, trip_id, description, latitude, longitude } = req.body;
    const resolvedBusId = bus_id ? Number(bus_id) : getUserAssignedBusId(user);

    if (!resolvedBusId || !description || !String(description).trim()) {
      return res.status(400).json({ success: false, message: 'Bus ID and description are required.' });
    }

    const bus = dataStore.buses.find(b => b.id === resolvedBusId);
    const busNumber = bus?.bus_number || `Bus #${resolvedBusId}`;
    const activeTrip = dataStore.trips.find(t => t.bus_id === resolvedBusId && t.status === 'ACTIVE');

    const report = {
      id: nextId(dataStore.breakdowns),
      trip_id: Number(trip_id) || activeTrip?.id || 1,
      bus_id: resolvedBusId,
      driver_user_id: user.id,
      description: String(description).trim(),
      latitude: latitude != null ? Number(latitude) : activeTrip?.current_lat ?? null,
      longitude: longitude != null ? Number(longitude) : activeTrip?.current_lng ?? null,
      status: 'REPORTED' as const,
      resolution_note: null,
      resolved_by_user_id: null,
      resolved_at: null,
      reported_at: new Date().toISOString()
    };

    dataStore.breakdowns.unshift(report);

    // Notify Admins
    for (const admin of dataStore.users.filter(u => u.role === 'ADMIN' && u.is_active)) {
      pushNotification({
        user_id: admin.id,
        bus_id: resolvedBusId,
        trip_id: report.trip_id,
        title: `🚨 Emergency Breakdown: ${busNumber}`,
        message: `${user.full_name} reported breakdown for ${busNumber}: "${report.description}". Immediate action required.`,
        type: 'BREAKDOWN'
      });
    }

    // Notify Bus Coordinator
    const coordinatorProfile = dataStore.coordinatorProfiles.find(
      c => c.assigned_bus_id === resolvedBusId
    );
    if (coordinatorProfile && coordinatorProfile.user_id !== user.id) {
      pushNotification({
        user_id: coordinatorProfile.user_id,
        bus_id: resolvedBusId,
        trip_id: report.trip_id,
        title: `🚨 Breakdown Alert: ${busNumber}`,
        message: `Bus breakdown reported: "${report.description}". Check with Admin for substitute arrangements.`,
        type: 'BREAKDOWN'
      });
    }

    logAudit({
      actor_user_id: user.id,
      action: 'REPORT_BREAKDOWN',
      target_type: 'BREAKDOWN',
      target_id: report.id,
      details: `${user.role} reported breakdown on ${busNumber}: ${report.description}`,
      ip_address: req.ip
    });

    dataStore.saveToDisk();
    return res.status(201).json({
      success: true,
      message: 'Breakdown reported successfully. Administration and Bus Coordinator have been alerted.',
      report: enrichBreakdown(report)
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/breakdown
router.get('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  let list = [...dataStore.breakdowns];
  let canManage = false;

  if (user.role === 'ADMIN') {
    canManage = true;
  } else if (user.role === 'COORDINATOR') {
    const coordBusId = getCoordinatorAssignedBusId(user.id);
    canManage = hasCoordinatorPermission(user, 'can_manage_breakdowns');
    if (coordBusId) {
      list = list.filter(b => b.bus_id === coordBusId || b.driver_user_id === user.id);
    } else {
      list = list.filter(b => b.driver_user_id === user.id);
    }
  } else if (user.role === 'DRIVER') {
    const driverBusId = getUserAssignedBusId(user);
    list = list.filter(b => b.driver_user_id === user.id || (driverBusId && b.bus_id === driverBusId));
  } else {
    const userBusId = getUserAssignedBusId(user);
    list = userBusId ? list.filter(b => b.bus_id === userBusId) : [];
  }

  list.sort((a, b) => new Date(b.reported_at).getTime() - new Date(a.reported_at).getTime());

  const enriched = list.map(enrichBreakdown);
  return res.json({ success: true, canManage, data: enriched, reports: enriched });
});

// PATCH & POST /api/breakdown/:id/status
function handleBreakdownStatus(req: AuthenticatedRequest, res: Response) {
  const user = req.user!;
  const id = Number(req.params.id);
  const { status, resolution_note } = req.body;

  if (!['REPORTED', 'IN_PROGRESS', 'RESOLVED'].includes(String(status))) {
    return res.status(400).json({
      success: false,
      message: 'Status must be REPORTED, IN_PROGRESS, or RESOLVED.'
    });
  }

  const report = dataStore.breakdowns.find(b => b.id === id);
  if (!report) {
    return res.status(404).json({ success: false, message: 'Breakdown report not found.' });
  }

  if (user.role === 'ADMIN') {
    // Allowed
  } else if (user.role === 'COORDINATOR') {
    if (!hasCoordinatorPermission(user, 'can_manage_breakdowns')) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied: Admin has not authorized breakdown management.'
      });
    }
    const coordBusId = getCoordinatorAssignedBusId(user.id);
    if (coordBusId && report.bus_id !== coordBusId) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Coordinators can only manage breakdowns for their assigned bus.'
      });
    }
  } else {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Only Admin or authorized Coordinator can update breakdown status.'
    });
  }

  report.status = status;
  if (resolution_note !== undefined) {
    report.resolution_note = String(resolution_note).trim() || null;
  }
  if (status === 'RESOLVED') {
    report.resolved_by_user_id = user.id;
    report.resolved_at = new Date().toISOString();
  }

  const bus = dataStore.buses.find(b => b.id === report.bus_id);
  pushNotification({
    user_id: report.driver_user_id,
    bus_id: report.bus_id,
    trip_id: report.trip_id,
    title: `Breakdown Status: ${status.replace('_', ' ')}`,
    message: `Breakdown for ${bus?.bus_number || 'your bus'} marked as ${status}.${
      report.resolution_note ? ` Note: ${report.resolution_note}` : ''
    }`,
    type: 'BREAKDOWN'
  });

  logAudit({
    actor_user_id: user.id,
    action: 'UPDATE_BREAKDOWN_STATUS',
    target_type: 'BREAKDOWN',
    target_id: report.id,
    details: `Updated breakdown #${report.id} status to ${status}.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: `Breakdown status updated to ${status}.`,
    report: enrichBreakdown(report)
  });
}

router.patch('/:id/status', authenticate, handleBreakdownStatus);
router.post('/:id/status', authenticate, handleBreakdownStatus);

export default router;
