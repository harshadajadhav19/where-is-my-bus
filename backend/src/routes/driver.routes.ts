import { Router, Response } from 'express';
import { authenticate, requireRole, AuthenticatedRequest } from '../middleware/auth';
import { dataStore } from '../db/store';
import { getBusSeatSplit } from '../services/permissions.service';
import { getDirectionalStops } from '../utils/validation';

const router = Router();

// GET /api/driver/dashboard
router.get('/dashboard', authenticate, requireRole('DRIVER'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const profile = dataStore.driverProfiles.find(d => d.user_id === user.id);

  if (!profile) {
    return res.status(404).json({ success: false, message: 'Driver profile not found.' });
  }

  const rawBus = profile.assigned_bus_id
    ? dataStore.buses.find(b => b.id === profile.assigned_bus_id)
    : dataStore.buses.find(b => b.driver_user_id === user.id) || null;
  const bus = rawBus && rawBus.driver_user_id === user.id ? rawBus : null;

  const rawRoute = bus
    ? bus.route_id
      ? dataStore.routes.find(r => r.id === bus.route_id)
      : profile.assigned_route_id
      ? dataStore.routes.find(r => r.id === profile.assigned_route_id)
      : null
    : null;

  const activeTrip = bus
    ? dataStore.trips.find(t => t.bus_id === bus.id && t.status === 'ACTIVE') || null
    : null;

  const route = rawRoute
    ? {
        ...rawRoute,
        stops: getDirectionalStops(
          rawRoute,
          activeTrip?.direction === 'FROM_COLLEGE' ? 'FROM_COLLEGE' : 'TO_COLLEGE'
        ),
        reverse_stops: getDirectionalStops(rawRoute, 'FROM_COLLEGE')
      }
    : null;

  const trailPoints = activeTrip
    ? dataStore.tripLocationHistory
        .filter(pt => pt.trip_id === activeTrip.id)
        .map(pt => ({ latitude: pt.latitude, longitude: pt.longitude }))
    : [];

  const coordProf = bus
    ? dataStore.coordinatorProfiles.find(
        c => c.user_id === bus.coordinator_user_id || c.assigned_bus_id === bus.id
      )
    : null;
  const coordUser = coordProf ? dataStore.users.find(u => u.id === coordProf.user_id) : null;
  const adminUser = dataStore.users.find(u => u.role === 'ADMIN' && u.is_active);
  const seatSplit = bus ? getBusSeatSplit(bus) : null;

  const busBreakdowns = bus
    ? dataStore.breakdowns
        .filter(b => b.bus_id === bus.id || b.driver_user_id === user.id)
        .map(b => ({
          ...b,
          bus_number: bus.bus_number,
          driver_name: user.full_name
        }))
    : [];

  const busStudents = bus
    ? dataStore.studentProfiles
        .filter(s => s.assigned_bus_id === bus.id && s.fee_status === 'APPROVED')
        .map(s => {
          const su = dataStore.users.find(u => u.id === s.user_id);
          return {
            id: s.id,
            user_id: s.user_id,
            full_name: su?.full_name || 'Student',
            phone: su?.phone || 'N/A',
            pickup_point: s.pickup_point,
            drop_location: s.drop_location
          };
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name))
    : [];

  const busStaff = bus
    ? dataStore.staffProfiles
        .filter(st => st.assigned_bus_id === bus.id && st.transport_status === 'APPROVED')
        .map(st => {
          const su = dataStore.users.find(u => u.id === st.user_id);
          return {
            id: st.id,
            user_id: st.user_id,
            full_name: su?.full_name || 'Staff',
            phone: su?.phone || 'N/A',
            designation: st.designation || 'Staff',
            pickup_point: st.pickup_point,
            drop_location: st.drop_location
          };
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name))
    : [];

  return res.json({
    success: true,
    data: {
      driver: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone,
        license_number: profile.license_number
      },
      profile,
      bus: bus
        ? {
            ...bus,
            student_seats: seatSplit?.studentSeats,
            staff_seats: seatSplit?.staffSeats,
            coordinator_name: coordUser?.full_name || 'Unassigned',
            coordinator_phone: coordUser?.phone || ''
          }
        : null,
      route,
      students: busStudents,
      staff: busStaff,
      activeTrip,
      trailPoints,
      traveledKm: activeTrip?.traveled_km ?? 0,
      breakdowns: busBreakdowns,
      adminContact: adminUser ? { name: adminUser.full_name, phone: adminUser.phone } : null
    }
  });
});

export default router;
