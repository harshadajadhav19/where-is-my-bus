import { Router, Response } from 'express';
import { authenticate, requireRole, AuthenticatedRequest } from '../middleware/auth';
import { dataStore } from '../db/store';
import { calculateDistanceMeters, calculateETA, isTripLocationFresh } from '../services/geofence.service';
import { getDirectionalStops } from '../utils/validation';

const router = Router();

// GET /api/parent/dashboard
router.get('/dashboard', authenticate, requireRole('PARENT'), (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const links = dataStore.parentStudentLinks.filter(l => l.parent_user_id === user.id);

  const childrenData = links.map(link => {
    const studentUser = dataStore.users.find(u => u.id === link.student_user_id);
    const profile = dataStore.studentProfiles.find(s => s.user_id === link.student_user_id);
    const bus = profile?.assigned_bus_id
      ? dataStore.buses.find(b => b.id === profile.assigned_bus_id)
      : null;
    const rawRoute = profile?.assigned_route_id
      ? dataStore.routes.find(r => r.id === profile.assigned_route_id)
      : null;

    let activeTrip: any = null;
    let etaMinutes: number | null = null;
    let distanceToPickupKm: number | null = null;
    let trailPoints: Array<{ latitude: number; longitude: number }> = [];
    let traveledKm = 0;

    if (profile?.fee_status === 'APPROVED' && bus) {
      const trip = dataStore.trips.find(t => t.bus_id === bus.id && t.status === 'ACTIVE');
      if (
        trip &&
        trip.current_lat != null &&
        trip.current_lng != null &&
        isTripLocationFresh(trip.last_updated)
      ) {
        activeTrip = {
          id: trip.id,
          bus_id: trip.bus_id,
          status: trip.status,
          direction: trip.direction || 'TO_COLLEGE',
          current_lat: trip.current_lat,
          current_lng: trip.current_lng,
          current_speed: trip.current_speed,
          last_updated: trip.last_updated,
          controller_role: trip.controller_role
        };
        traveledKm = trip.traveled_km ?? 0;
        trailPoints = dataStore.tripLocationHistory
          .filter(pt => pt.trip_id === trip.id)
          .map(pt => ({ latitude: pt.latitude, longitude: pt.longitude }));

        if (profile.pickup_lat && profile.pickup_lng) {
          const meters = calculateDistanceMeters(
            trip.current_lat,
            trip.current_lng,
            profile.pickup_lat,
            profile.pickup_lng
          );
          distanceToPickupKm = Number((meters / 1000).toFixed(2));
          etaMinutes = calculateETA(meters, trip.current_speed || 30);
        }
      }
    }

    const driverProf = bus
      ? dataStore.driverProfiles.find(d => d.assigned_bus_id === bus.id)
      : null;
    const driverUser = driverProf ? dataStore.users.find(u => u.id === driverProf.user_id) : null;
    const coordProf = bus
      ? dataStore.coordinatorProfiles.find(c => c.assigned_bus_id === bus.id)
      : null;
    const coordUser = coordProf ? dataStore.users.find(u => u.id === coordProf.user_id) : null;

    return {
      student: studentUser
        ? {
            id: studentUser.id,
            name: studentUser.full_name,
            full_name: studentUser.full_name,
            email: studentUser.email,
            phone: studentUser.phone
          }
        : null,
      profile,
      bus: bus
        ? {
            ...bus,
            driver_name: driverUser?.full_name || 'Assigned Driver',
            driver_phone: driverUser?.phone || '',
            coordinator_name: coordUser?.full_name || 'Faculty Coordinator',
            coordinator_phone: coordUser?.phone || ''
          }
        : null,
      route: rawRoute
        ? {
            ...rawRoute,
            stops: getDirectionalStops(
              rawRoute,
              activeTrip?.direction === 'FROM_COLLEGE' ? 'FROM_COLLEGE' : 'TO_COLLEGE'
            )
          }
        : null,
      activeTrip,
      trailPoints,
      traveledKm,
      etaMinutes,
      distanceToPickupKm
    };
  });

  return res.json({
    success: true,
    data: {
      parent: {
        id: user.id,
        name: user.full_name,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone
      },
      children: childrenData
    }
  });
});

export default router;
