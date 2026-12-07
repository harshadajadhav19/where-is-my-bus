import { Router, Response } from 'express';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import { dataStore, EmergencyAlertEntity, nextId } from '../db/store';
import {
  getCoordinatorAssignedBusId,
  getUserAssignedBusId,
  hasCoordinatorPermission,
  logAudit,
  pushNotification
} from '../services/permissions.service';

const router = Router();

function enrichEmergency(e: EmergencyAlertEntity) {
  const reporter = dataStore.users.find(u => u.id === e.user_id);
  const bus = e.bus_id ? dataStore.buses.find(b => b.id === e.bus_id) : null;
  const handler = e.handled_by_user_id
    ? dataStore.users.find(u => u.id === e.handled_by_user_id)
    : null;
  return {
    ...e,
    reporter_name: reporter?.full_name || 'User',
    reporter_phone: reporter?.phone || '',
    bus_number: bus?.bus_number || 'Unassigned',
    handled_by_name: handler?.full_name || null
  };
}

function getEmergencyContactsForBus(busId: number | null) {
  const admin = dataStore.users.find(u => u.role === 'ADMIN' && u.is_active);
  const bus = busId ? dataStore.buses.find(b => b.id === busId) : null;
  const driverProf = bus
    ? dataStore.driverProfiles.find(d => d.user_id === bus.driver_user_id || d.assigned_bus_id === bus.id)
    : null;
  const driver = driverProf ? dataStore.users.find(u => u.id === driverProf.user_id) : null;
  const coordProf = bus
    ? dataStore.coordinatorProfiles.find(
        c => c.user_id === bus.coordinator_user_id || c.assigned_bus_id === bus.id
      )
    : null;
  const coordinator = coordProf ? dataStore.users.find(u => u.id === coordProf.user_id) : null;

  return {
    admin: admin ? { name: admin.full_name, phone: admin.phone } : null,
    driver: driver ? { name: driver.full_name, phone: driver.phone } : null,
    coordinator: coordinator ? { name: coordinator.full_name, phone: coordinator.phone } : null,
    campusHelpline: '112 / SGI Transport Cell'
  };
}

// GET /api/emergency
router.get('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const userBusId = getUserAssignedBusId(user);
  let list = [...dataStore.emergencyAlerts];
  let canManage = false;

  if (user.role === 'ADMIN') {
    canManage = true;
  } else if (user.role === 'COORDINATOR') {
    const allowed = hasCoordinatorPermission(user, 'can_view_emergencies');
    const coordBusId = getCoordinatorAssignedBusId(user.id);
    if (allowed && coordBusId) {
      canManage = true;
      list = list.filter(e => e.bus_id === coordBusId || e.user_id === user.id);
    } else {
      list = list.filter(e => e.user_id === user.id);
    }
  } else {
    list = list.filter(e => e.user_id === user.id);
  }

  list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  return res.json({
    success: true,
    canManage,
    contacts: getEmergencyContactsForBus(userBusId),
    data: list.map(enrichEmergency)
  });
});

// POST /api/emergency/sos
router.post('/sos', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const { emergency_type, message, bus_id, latitude, longitude } = req.body;

    const resolvedBusId = bus_id ? Number(bus_id) : getUserAssignedBusId(user);
    const activeTrip = resolvedBusId
      ? dataStore.trips.find(t => t.bus_id === resolvedBusId && t.status === 'ACTIVE')
      : null;

    const lat = latitude != null ? Number(latitude) : activeTrip?.current_lat ?? null;
    const lng = longitude != null ? Number(longitude) : activeTrip?.current_lng ?? null;

    const validTypes = ['MEDICAL', 'ACCIDENT', 'SAFETY', 'SOS', 'BREAKDOWN', 'OTHER'] as const;
    const emType = validTypes.includes(emergency_type) ? emergency_type : 'SOS';

    const alertItem: EmergencyAlertEntity = {
      id: nextId(dataStore.emergencyAlerts),
      user_id: user.id,
      user_role: user.role,
      bus_id: resolvedBusId,
      trip_id: activeTrip?.id ?? null,
      emergency_type: emType,
      message: String(message || `Emergency ${emType} alert triggered by ${user.full_name}`).trim(),
      latitude: lat,
      longitude: lng,
      status: 'ACTIVE',
      handled_by_user_id: null,
      resolution_note: null,
      created_at: new Date().toISOString(),
      resolved_at: null
    };

    dataStore.emergencyAlerts.unshift(alertItem);

    const bus = resolvedBusId ? dataStore.buses.find(b => b.id === resolvedBusId) : null;
    const busLabel = bus?.bus_number || 'Campus Transport';

    // Alert all active Admins
    for (const admin of dataStore.users.filter(u => u.role === 'ADMIN' && u.is_active)) {
      if (admin.id !== user.id) {
        pushNotification({
          user_id: admin.id,
          bus_id: resolvedBusId,
          trip_id: activeTrip?.id ?? null,
          title: `🆘 EMERGENCY SOS (${emType}) • ${busLabel}`,
          message: `${user.full_name} (${user.role}, ${user.phone}): ${alertItem.message}`,
          type: 'EMERGENCY'
        });
      }
    }

    // Alert assigned Coordinator if authorized
    if (resolvedBusId) {
      const coords = dataStore.coordinatorProfiles.filter(c => c.assigned_bus_id === resolvedBusId);
      for (const cp of coords) {
        const coordUser = dataStore.users.find(u => u.id === cp.user_id && u.is_active);
        if (coordUser && coordUser.id !== user.id && hasCoordinatorPermission(coordUser, 'can_view_emergencies')) {
          pushNotification({
            user_id: coordUser.id,
            bus_id: resolvedBusId,
            trip_id: activeTrip?.id ?? null,
            title: `🆘 Bus Emergency (${emType}) • ${busLabel}`,
            message: `${user.full_name} (${user.role}): ${alertItem.message}`,
            type: 'EMERGENCY'
          });
        }
      }

      // Alert assigned Driver if not the sender
      const driverProf = dataStore.driverProfiles.find(d => d.assigned_bus_id === resolvedBusId);
      if (driverProf && driverProf.user_id !== user.id) {
        pushNotification({
          user_id: driverProf.user_id,
          bus_id: resolvedBusId,
          trip_id: activeTrip?.id ?? null,
          title: `🆘 Passenger Emergency (${busLabel})`,
          message: `${user.full_name} triggered ${emType} alert: ${alertItem.message}`,
          type: 'EMERGENCY'
        });
      }
    }

    logAudit({
      actor_user_id: user.id,
      action: 'EMERGENCY_SOS_TRIGGERED',
      target_type: 'EMERGENCY_ALERT',
      target_id: alertItem.id,
      details: `${user.role} triggered ${emType} SOS for ${busLabel}: ${alertItem.message}`,
      ip_address: req.ip
    });

    dataStore.saveToDisk();
    return res.status(201).json({
      success: true,
      message: 'Emergency SOS sent to Transport Administration and Bus Coordinator.',
      alert: enrichEmergency(alertItem)
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// PATCH & POST /api/emergency/:id/status
function handleEmergencyStatus(req: AuthenticatedRequest, res: Response) {
  const user = req.user!;
  const id = Number(req.params.id);
  const { status, resolution_note } = req.body;

  if (!['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'].includes(String(status))) {
    return res.status(400).json({
      success: false,
      message: 'Status must be ACTIVE, ACKNOWLEDGED, or RESOLVED.'
    });
  }

  const alertItem = dataStore.emergencyAlerts.find(e => e.id === id);
  if (!alertItem) {
    return res.status(404).json({ success: false, message: 'Emergency alert not found.' });
  }

  if (user.role === 'ADMIN') {
    // Allowed
  } else if (user.role === 'COORDINATOR') {
    if (!hasCoordinatorPermission(user, 'can_view_emergencies')) {
      return res.status(403).json({
        success: false,
        message: 'Permission denied: Admin has not authorized emergency handling.'
      });
    }
    const coordBusId = getCoordinatorAssignedBusId(user.id);
    if (alertItem.bus_id && coordBusId && alertItem.bus_id !== coordBusId) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Coordinators can only manage alerts for their assigned bus.'
      });
    }
  } else {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Only Admin or authorized Coordinator can update emergency alerts.'
    });
  }

  alertItem.status = status;
  alertItem.handled_by_user_id = user.id;
  if (resolution_note !== undefined) {
    alertItem.resolution_note = String(resolution_note).trim() || null;
  }
  if (status === 'RESOLVED') {
    alertItem.resolved_at = new Date().toISOString();
  }

  pushNotification({
    user_id: alertItem.user_id,
    bus_id: alertItem.bus_id,
    title: `Emergency Alert ${status}`,
    message: `Your ${alertItem.emergency_type} SOS alert has been marked as ${status} by ${user.full_name}.`,
    type: 'EMERGENCY'
  });

  logAudit({
    actor_user_id: user.id,
    action: 'UPDATE_EMERGENCY_STATUS',
    target_type: 'EMERGENCY_ALERT',
    target_id: alertItem.id,
    details: `Marked emergency #${alertItem.id} as ${status}.`,
    ip_address: req.ip
  });

  dataStore.saveToDisk();
  return res.json({
    success: true,
    message: `Emergency alert marked as ${status}.`,
    alert: enrichEmergency(alertItem)
  });
}

router.patch('/:id/status', authenticate, handleEmergencyStatus);
router.post('/:id/status', authenticate, handleEmergencyStatus);

export default router;
