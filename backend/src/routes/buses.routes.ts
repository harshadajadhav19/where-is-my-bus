import { Router, Request, Response } from 'express';
import { authenticate, AuthenticatedRequest } from '../middleware/auth';
import {
  ACADEMIC_YEARS,
  CURRENT_ACADEMIC_YEAR,
  dataStore,
  STATIC_COLLEGE_FEE
} from '../db/store';

const router = Router();

// GET /api/buses/public — available during registration (supports optional ?route_id= / ?routeId= and ?city= filters)
router.get('/public', (req: Request, res: Response) => {
  const rawRouteId = req.query.route_id ?? req.query.routeId;
  const routeIdParam = rawRouteId !== undefined ? Number(rawRouteId) : null;
  const cityParam = typeof req.query.city === 'string' ? req.query.city.trim().toLowerCase() : '';

  const activeRoutes = dataStore.routes.filter(r => r.is_active);
  const filteredRoutes = cityParam
    ? activeRoutes.filter(r => String(r.city || '').trim().toLowerCase() === cityParam)
    : activeRoutes;

  const cities = Array.from(
    new Set(
      activeRoutes
        .map(r => String(r.city || '').trim())
        .filter(Boolean)
    )
  ).sort((a, b) => a.localeCompare(b));

  const activeBuses = dataStore.buses.filter(
    b =>
      b.is_active &&
      (routeIdParam !== null && !Number.isNaN(routeIdParam) ? b.route_id === routeIdParam : true)
  );

  // Common city-wise pickup points & static bus mapping shared by Student and Staff registration
  const pickupPointsByCity: Record<
    string,
    Array<{
      stop_name: string;
      stop_order: number;
      eta_from_start_mins: number;
      route_id: number;
      bus_fee: number;
      drop_point: string;
    }>
  > = {};

  const busByCity: Record<
    string,
    {
      bus_id: number;
      bus_number: string;
      model: string;
      route_id: number;
      bus_fee: number;
      drop_point: string;
    }
  > = {};

  for (const rt of activeRoutes) {
    const cityKey = String(rt.city || rt.start_point?.split(/\s+/)[0] || '').trim();
    if (!cityKey) continue;
    if (!pickupPointsByCity[cityKey]) {
      pickupPointsByCity[cityKey] = [];
    }
    const sortedStops = [...(rt.stops || [])].sort((a, b) => a.stop_order - b.stop_order);
    const pickupStops = sortedStops.length >= 2 ? sortedStops.slice(0, sortedStops.length - 1) : sortedStops;
    const dropPoint =
      rt.primary_drop_point ||
      rt.end_point ||
      sortedStops[sortedStops.length - 1]?.stop_name ||
      'SGI Main Campus Atigre';

    if (!busByCity[cityKey]) {
      const assignedBus = dataStore.buses.find(b => b.is_active && b.route_id === rt.id);
      if (assignedBus) {
        busByCity[cityKey] = {
          bus_id: assignedBus.id,
          bus_number: assignedBus.bus_number,
          model: assignedBus.model,
          route_id: rt.id,
          bus_fee: rt.bus_fee ?? 14500,
          drop_point: dropPoint
        };
      }
    }

    for (const st of pickupStops) {
      if (!pickupPointsByCity[cityKey].some(p => p.stop_name === st.stop_name)) {
        pickupPointsByCity[cityKey].push({
          stop_name: st.stop_name,
          stop_order: st.stop_order,
          eta_from_start_mins: st.eta_from_start_mins,
          route_id: rt.id,
          bus_fee: rt.bus_fee ?? 14500,
          drop_point: dropPoint
        });
      }
    }
  }

  return res.json({
    success: true,
    staticCollegeFee: STATIC_COLLEGE_FEE,
    academicYears: ACADEMIC_YEARS,
    currentAcademicYear: CURRENT_ACADEMIC_YEAR,
    settings: dataStore.systemSettings,
    cities,
    pickupPointsByCity,
    busByCity,
    buses: activeBuses.map(b => ({
      id: b.id,
      bus_number: b.bus_number,
      model: b.model,
      route_id: b.route_id
    })),
    routes: filteredRoutes
  });
});

// GET /api/buses (supports optional ?routeId= or ?route_id= filter)
router.get('/', authenticate, (req: AuthenticatedRequest, res: Response) => {
  const rawRouteId = req.query.routeId ?? req.query.route_id;
  const routeIdParam = rawRouteId !== undefined ? Number(rawRouteId) : null;
  const filteredBuses =
    routeIdParam !== null && !Number.isNaN(routeIdParam)
      ? dataStore.buses.filter(b => b.route_id === routeIdParam)
      : dataStore.buses;

  const busesWithDetails = filteredBuses.map(bus => {
    const driverProfile = bus.driver_user_id
      ? dataStore.driverProfiles.find(d => d.user_id === bus.driver_user_id)
      : dataStore.driverProfiles.find(d => d.assigned_bus_id === bus.id);
    const driver = driverProfile ? dataStore.users.find(u => u.id === driverProfile.user_id) : null;

    const coordProfile = bus.coordinator_user_id
      ? dataStore.coordinatorProfiles.find(c => c.user_id === bus.coordinator_user_id)
      : dataStore.coordinatorProfiles.find(c => c.assigned_bus_id === bus.id);
    const coordinator = coordProfile ? dataStore.users.find(u => u.id === coordProfile.user_id) : null;

    const route = bus.route_id
      ? dataStore.routes.find(r => r.id === bus.route_id)
      : dataStore.routes[0];
    const activeTrip = dataStore.trips.find(t => t.bus_id === bus.id && t.status === 'ACTIVE');

    return {
      ...bus,
      driver_name: driver?.full_name || 'Unassigned',
      driver_phone: driver?.phone || 'N/A',
      coordinator_name: coordinator?.full_name || 'Unassigned',
      coordinator_phone: coordinator?.phone || 'N/A',
      route_name: route?.route_name || 'Standard Route',
      is_trip_active: !!activeTrip
    };
  });

  return res.json({ success: true, buses: busesWithDetails });
});

// GET /api/buses/routes
router.get('/routes', authenticate, (_req: AuthenticatedRequest, res: Response) => {
  return res.json({ success: true, routes: dataStore.routes });
});

export default router;
