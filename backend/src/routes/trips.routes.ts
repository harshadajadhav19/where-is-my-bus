import { Router, Response } from 'express';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import { dataStore, TripEntity } from '../db/store';
import { calculateDistanceMeters, calculateETA, isTripLocationFresh, processGeofenceForTrip } from '../services/geofence.service';
import { getUserAssignedBusId, pushNotification } from '../services/permissions.service';
import { getDirectionalStops } from '../utils/validation';

const router = Router();

function findActiveTripForController(userId: number, role: string, tripId?: number): TripEntity | undefined {
  if (tripId) {
    const byId = dataStore.trips.find(t => t.id === tripId && t.status === 'ACTIVE');
    if (byId) return byId;
  }
  const busId =
    role === 'DRIVER'
      ? dataStore.driverProfiles.find(d => d.user_id === userId)?.assigned_bus_id ??
        dataStore.buses.find(b => b.driver_user_id === userId)?.id
      : role === 'COORDINATOR'
      ? dataStore.coordinatorProfiles.find(c => c.user_id === userId)?.assigned_bus_id ??
        dataStore.buses.find(b => b.coordinator_user_id === userId)?.id
      : undefined;
  if (busId) {
    return dataStore.trips.find(t => t.bus_id === busId && t.status === 'ACTIVE');
  }
  return dataStore.trips.find(t => t.controller_user_id === userId && t.status === 'ACTIVE');
}

// POST /api/trips/start
router.post('/start', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const { bus_id, start_lat, start_lng, direction } = req.body;
    const tripDirection: 'TO_COLLEGE' | 'FROM_COLLEGE' =
      direction === 'FROM_COLLEGE' ? 'FROM_COLLEGE' : 'TO_COLLEGE';

    const busId = Number(bus_id);
    if (!busId) {
      return res.status(400).json({ success: false, message: 'Bus ID is required.' });
    }

    const bus = dataStore.buses.find(b => b.id === busId);
    if (!bus) {
      return res.status(404).json({ success: false, message: 'Bus not found.' });
    }

    // Role and permission check
    let controllerRole: 'DRIVER' | 'COORDINATOR';
    if (user.role === 'DRIVER') {
      const assignedBusId = getUserAssignedBusId(user);
      if (assignedBusId !== busId) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You are not the assigned driver for this bus.'
        });
      }
      controllerRole = 'DRIVER';
    } else if (user.role === 'COORDINATOR') {
      const perm = dataStore.tripPermissions.find(
        p => p.bus_id === busId && p.coordinator_user_id === user.id && p.is_permitted
      );
      if (!perm) {
        return res.status(403).json({
          success: false,
          message: 'Permission denied: Substitute trip control has not been granted to you by the Admin.'
        });
      }
      controllerRole = 'COORDINATOR';
    } else {
      return res.status(403).json({
        success: false,
        message: 'Only authorized Drivers or permitted Coordinators can start a trip.'
      });
    }

    // Check if an active trip already exists
    const existingActive = dataStore.trips.find(t => t.bus_id === busId && t.status === 'ACTIVE');
    if (existingActive) {
      return res.status(409).json({
        success: false,
        message: 'A trip is already actively running on this bus.'
      });
    }

    const parsedStartLat = Number(start_lat);
    const parsedStartLng = Number(start_lng);
    if (
      start_lat === undefined ||
      start_lng === undefined ||
      isNaN(parsedStartLat) ||
      isNaN(parsedStartLng) ||
      (parsedStartLat === 0 && parsedStartLng === 0)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Valid GPS coordinates (start_lat, start_lng) are required to start a trip.'
      });
    }

    // Determine route
    const route =
      (bus.route_id ? dataStore.routes.find(r => r.id === bus.route_id) : undefined) ||
      dataStore.routes[0];
    const newTrip = {
      id: dataStore.trips.reduce((m, t) => (t.id > m ? t.id : m), 0) + 1,
      bus_id: busId,
      route_id: route?.id || 1,
      direction: tripDirection,
      controller_user_id: user.id,
      controller_role: controllerRole,
      start_time: new Date().toISOString(),
      end_time: null,
      status: 'ACTIVE' as const,
      start_lat: parsedStartLat,
      start_lng: parsedStartLng,
      current_lat: parsedStartLat,
      current_lng: parsedStartLng,
      current_speed: 0,
      traveled_km: 0,
      last_updated: new Date().toISOString()
    };

    dataStore.trips.unshift(newTrip);

    // Save starting location history point
    dataStore.tripLocationHistory.push({
      id: dataStore.tripLocationHistory.length + 1,
      trip_id: newTrip.id,
      latitude: newTrip.start_lat,
      longitude: newTrip.start_lng,
      accuracy: 5.0,
      speed: 0,
      heading: 0,
      recorded_at: new Date().toISOString()
    });

    // Notify assigned students and parents
    const students = dataStore.studentProfiles.filter(
      s => s.assigned_bus_id === busId && s.fee_status === 'APPROVED'
    );
    for (const student of students) {
      pushNotification({
        user_id: student.user_id,
        bus_id: busId,
        trip_id: newTrip.id,
        title: 'Trip Started',
        message: `${bus.bus_number} has started its trip. Real-time GPS tracking is now live.`,
        type: 'TRIP_STARTED'
      });

      const parentLinks = dataStore.parentStudentLinks.filter(
        l => l.student_user_id === student.user_id
      );
      for (const link of parentLinks) {
        pushNotification({
          user_id: link.parent_user_id,
          bus_id: busId,
          trip_id: newTrip.id,
          title: 'Trip Started',
          message: `${bus.bus_number} has started its trip for your child.`,
          type: 'TRIP_STARTED'
        });
      }
    }

    dataStore.saveToDisk();
    return res.status(201).json({
      success: true,
      message: 'Trip started successfully. GPS broadcasting active.',
      trip: newTrip
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/trips/end
router.post('/end', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const { trip_id, end_lat, end_lng } = req.body;

    const tripId = Number(trip_id) || undefined;
    const trip = findActiveTripForController(user.id, user.role, tripId);

    if (!trip || trip.status !== 'ACTIVE') {
      return res.status(404).json({ success: false, message: 'Active trip not found.' });
    }

    const isAssignedDriver = user.role === 'DRIVER' && getUserAssignedBusId(user) === trip.bus_id;
    if (trip.controller_user_id !== user.id && !isAssignedDriver) {
      return res.status(403).json({
        success: false,
        message: 'Only the assigned Driver or the Coordinator who started this trip can end it.'
      });
    }

    trip.status = 'COMPLETED';
    trip.end_time = new Date().toISOString();
    trip.end_lat = Number(end_lat) || trip.current_lat;
    trip.end_lng = Number(end_lng) || trip.current_lng;
    trip.last_updated = new Date().toISOString();

    const bus = dataStore.buses.find(b => b.id === trip.bus_id);

    // Notify users
    const students = dataStore.studentProfiles.filter(s => s.assigned_bus_id === trip.bus_id);
    for (const student of students) {
      pushNotification({
        user_id: student.user_id,
        bus_id: trip.bus_id,
        trip_id: trip.id,
        title: 'Trip Completed',
        message: `${bus?.bus_number || 'Bus'} has safely completed its trip at SGI Campus.`,
        type: 'TRIP_COMPLETED'
      });
    }

    dataStore.saveToDisk();
    return res.json({
      success: true,
      message: 'Trip ended successfully.',
      trip
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/trips/reverse — Reverse active trip direction (Driver or permitted Coordinator)
router.post('/reverse', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const { trip_id } = req.body;
    const trip = findActiveTripForController(user.id, user.role, trip_id ? Number(trip_id) : undefined);

    if (!trip) {
      return res.status(404).json({ success: false, message: 'No active trip found to reverse.' });
    }

    if (user.role === 'DRIVER') {
      if (getUserAssignedBusId(user) !== trip.bus_id) {
        return res.status(403).json({ success: false, message: 'Forbidden: Not assigned to this bus.' });
      }
    } else if (user.role === 'COORDINATOR') {
      const perm = dataStore.tripPermissions.find(
        p => p.bus_id === trip.bus_id && p.coordinator_user_id === user.id && p.is_permitted
      );
      if (!perm) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: Substitute trip control permission required.'
        });
      }
    } else {
      return res.status(403).json({ success: false, message: 'Only Driver or permitted Coordinator can reverse trip.' });
    }

    const nextDirection: 'TO_COLLEGE' | 'FROM_COLLEGE' =
      trip.direction === 'FROM_COLLEGE' ? 'TO_COLLEGE' : 'FROM_COLLEGE';
    trip.direction = nextDirection;
    trip.last_updated = new Date().toISOString();

    const bus = dataStore.buses.find(b => b.id === trip.bus_id);
    const rawRoute =
      (bus?.route_id ? dataStore.routes.find(r => r.id === bus.route_id) : undefined) ||
      dataStore.routes.find(r => r.id === trip.route_id) ||
      dataStore.routes[0];

    const directionalRoute = rawRoute
      ? { ...rawRoute, stops: getDirectionalStops(rawRoute, nextDirection) }
      : null;

    const dirLabel =
      nextDirection === 'FROM_COLLEGE'
        ? 'Reverse (College → Village)'
        : 'Forward (Village → College)';

    for (const student of dataStore.studentProfiles.filter(
      s => s.assigned_bus_id === trip.bus_id && s.fee_status === 'APPROVED'
    )) {
      pushNotification({
        user_id: student.user_id,
        bus_id: trip.bus_id,
        trip_id: trip.id,
        title: 'Trip Direction Reversed 🔄',
        message: `${bus?.bus_number || 'Bus'} switched to ${dirLabel}. Route & ETA updated.`,
        type: 'GENERAL'
      });
      for (const link of dataStore.parentStudentLinks.filter(l => l.student_user_id === student.user_id)) {
        pushNotification({
          user_id: link.parent_user_id,
          bus_id: trip.bus_id,
          trip_id: trip.id,
          title: 'Trip Direction Reversed 🔄',
          message: `${bus?.bus_number || 'Bus'} switched to ${dirLabel}.`,
          type: 'GENERAL'
        });
      }
    }
    for (const st of dataStore.staffProfiles.filter(
      s => s.assigned_bus_id === trip.bus_id && s.transport_status === 'APPROVED'
    )) {
      pushNotification({
        user_id: st.user_id,
        bus_id: trip.bus_id,
        trip_id: trip.id,
        title: 'Trip Direction Reversed 🔄',
        message: `${bus?.bus_number || 'Bus'} switched to ${dirLabel}. Route & ETA updated.`,
        type: 'GENERAL'
      });
    }

    dataStore.saveToDisk();
    return res.json({
      success: true,
      message: `Trip reversed to ${dirLabel}.`,
      trip,
      route: directionalRoute
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// POST /api/trips/location (Real device GPS update broadcast)
router.post('/location', authenticate, (req: AuthenticatedRequest, res: Response) => {
  try {
    const user = req.user!;
    const { trip_id, latitude, longitude, accuracy, speed, heading, traveled_km } = req.body;

    const tripId = Number(trip_id) || undefined;
    const trip = findActiveTripForController(user.id, user.role, tripId);

    if (!trip) {
      return res.status(404).json({ success: false, message: 'Active trip not found.' });
    }

    const isAssignedDriver = user.role === 'DRIVER' && getUserAssignedBusId(user) === trip.bus_id;
    if (trip.controller_user_id !== user.id && !isAssignedDriver) {
      return res.status(403).json({
        success: false,
        message: 'Unauthorized: Location must be shared from the assigned Driver or active Coordinator.'
      });
    }

    if (user.role === 'DRIVER') {
      const assignedBusId = getUserAssignedBusId(user);
      if (assignedBusId !== trip.bus_id) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: You are not the assigned driver for this bus.'
        });
      }
    }

    const lat = Number(latitude);
    const lng = Number(longitude);

    if (isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0)) {
      return res.status(400).json({ success: false, message: 'Invalid GPS coordinates.' });
    }

    if (typeof traveled_km === 'number' && !isNaN(traveled_km)) {
      trip.traveled_km = Number(traveled_km.toFixed(3));
    } else if (trip.current_lat != null && trip.current_lng != null) {
      const deltaKm = calculateDistanceMeters(trip.current_lat, trip.current_lng, lat, lng) / 1000;
      if (deltaKm >= 0.005 && deltaKm < 5) {
        trip.traveled_km = Number(((trip.traveled_km || 0) + deltaKm).toFixed(3));
      }
    }

    trip.current_lat = lat;
    trip.current_lng = lng;
    trip.current_speed = Number(speed) || 0;
    trip.last_updated = new Date().toISOString();

    // Append to location history only when moved >= 5m (or first point) to avoid duplicate bloat
    const lastHist = [...dataStore.tripLocationHistory]
      .reverse()
      .find(pt => pt.trip_id === trip.id);
    const movedEnough =
      !lastHist ||
      calculateDistanceMeters(lastHist.latitude, lastHist.longitude, lat, lng) >= 5;

    if (movedEnough) {
      dataStore.tripLocationHistory.push({
        id: dataStore.tripLocationHistory.length + 1,
        trip_id: trip.id,
        latitude: lat,
        longitude: lng,
        accuracy: Number(accuracy) || 0,
        speed: Number(speed) || 0,
        heading: Number(heading) || 0,
        recorded_at: new Date().toISOString()
      });
    }

    // Run geofencing / approaching threshold calculation
    processGeofenceForTrip(trip.id, trip.bus_id, lat, lng);
    dataStore.saveToDisk();

    return res.json({
      success: true,
      message: 'Location updated successfully.',
      current_lat: lat,
      current_lng: lng,
      timestamp: trip.last_updated
    });
  } catch (error: any) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

// GET /api/trips/latest/:busId
router.get('/latest/:busId', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const busId = Number(req.params.busId);
  const bus = dataStore.buses.find(b => b.id === busId);

  if (!bus) {
    return res.status(404).json({ success: false, message: 'Bus not found.' });
  }

  if (user.role !== 'ADMIN') {
    const assignedBusId = getUserAssignedBusId(user);
    if (assignedBusId !== busId) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: You can only view live tracking for your assigned bus.'
      });
    }
  }

  const activeTrip = dataStore.trips.find(t => t.bus_id === busId && t.status === 'ACTIVE');
  const rawRoute =
    (bus.route_id ? dataStore.routes.find(r => r.id === bus.route_id) : undefined) ||
    dataStore.routes[0];
  const tripDir: 'TO_COLLEGE' | 'FROM_COLLEGE' =
    activeTrip?.direction === 'FROM_COLLEGE' ? 'FROM_COLLEGE' : 'TO_COLLEGE';
  const route = rawRoute
    ? { ...rawRoute, stops: getDirectionalStops(rawRoute, tripDir) }
    : rawRoute;

  if (
    !activeTrip ||
    activeTrip.current_lat == null ||
    activeTrip.current_lng == null ||
    !isTripLocationFresh(activeTrip.last_updated)
  ) {
    return res.json({
      success: true,
      available: false,
      message: 'No Active Bus Trip',
      bus,
      route,
      activeTrip: null,
      lastKnownLocation: null
    });
  }

  const trailPoints = dataStore.tripLocationHistory
    .filter(pt => pt.trip_id === activeTrip.id)
    .map(pt => ({ latitude: pt.latitude, longitude: pt.longitude }));

  const stops = route?.stops || [];
  let etaToDestinationMins: number | null = null;
  let remainingDistanceKm: number | null = null;
  if (stops.length > 0) {
    const finalStop = stops[stops.length - 1];
    const destMeters = calculateDistanceMeters(
      activeTrip.current_lat,
      activeTrip.current_lng,
      finalStop.latitude,
      finalStop.longitude
    );
    remainingDistanceKm = Number((destMeters / 1000).toFixed(2));
    const tripSpeed = (activeTrip.current_speed ?? 0) > 5 ? Number(activeTrip.current_speed) : 30;
    etaToDestinationMins = calculateETA(destMeters, tripSpeed);
  }

  return res.json({
    success: true,
    available: true,
    bus,
    route,
    trailPoints,
    traveledKm: activeTrip.traveled_km ?? 0,
    remainingDistanceKm,
    etaToDestinationMins,
    trip: {
      id: activeTrip.id,
      status: activeTrip.status,
      direction: activeTrip.direction || 'TO_COLLEGE',
      latitude: activeTrip.current_lat,
      longitude: activeTrip.current_lng,
      speed: activeTrip.current_speed,
      last_updated: activeTrip.last_updated,
      controller_role: activeTrip.controller_role
    }
  });
});

// GET /api/trips/history
router.get('/history', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  let filteredTrips = dataStore.trips.filter(t => t.status === 'COMPLETED');

  // Role based filtering
  if (user.role === 'DRIVER') {
    const driver = dataStore.driverProfiles.find(d => d.user_id === user.id);
    filteredTrips = filteredTrips.filter(
      t => t.bus_id === driver?.assigned_bus_id || t.controller_user_id === user.id
    );
  } else if (user.role === 'STUDENT') {
    const student = dataStore.studentProfiles.find(s => s.user_id === user.id);
    filteredTrips = filteredTrips.filter(t => t.bus_id === student?.assigned_bus_id);
  } else if (user.role === 'COORDINATOR') {
    const coord = dataStore.coordinatorProfiles.find(c => c.user_id === user.id);
    filteredTrips = filteredTrips.filter(t => t.bus_id === coord?.assigned_bus_id);
  } else if (user.role === 'STAFF' || user.role === 'PARENT') {
    const assignedBusId = getUserAssignedBusId(user);
    filteredTrips = assignedBusId ? filteredTrips.filter(t => t.bus_id === assignedBusId) : [];
  }

  const result = filteredTrips.map(trip => {
    const bus = dataStore.buses.find(b => b.id === trip.bus_id);
    const controller = dataStore.users.find(u => u.id === trip.controller_user_id);
    return {
      ...trip,
      bus_number: bus?.bus_number || 'Unknown',
      controller_name: controller?.full_name || 'Unknown'
    };
  });

  return res.json({ success: true, trips: result });
});

export default router;
