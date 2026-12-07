import { RouteStop } from '../types';

const EARTH_RADIUS_KM = 6371;

const toRad = (deg: number): number => (deg * Math.PI) / 180;

/**
 * Computes great-circle distance in kilometers between two WGS84 coordinates.
 */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Estimates travel time in minutes given distance (km) and speed (km/h).
 */
export function estimateEtaMinutes(distanceKm: number, speedKmh: number): number {
  const effectiveSpeed = speedKmh > 5 ? speedKmh : 30;
  return Math.max(1, Math.round((distanceKm / effectiveSpeed) * 60));
}

/**
 * Finds the next upcoming stop and remaining distance to the final stop.
 */
export function computeRouteProgress(
  lat: number,
  lng: number,
  stops: RouteStop[],
  speedKmh: number
): {
  nextStop: RouteStop | null;
  distanceToNextKm: number | null;
  distanceToDestinationKm: number | null;
  etaToDestinationMins: number | null;
} {
  if (!stops || stops.length === 0) {
    return {
      nextStop: null,
      distanceToNextKm: null,
      distanceToDestinationKm: null,
      etaToDestinationMins: null
    };
  }

  const ordered = [...stops].sort((a, b) => a.stop_order - b.stop_order);
  const lastStop = ordered[ordered.length - 1];
  const distToDest = haversineKm(lat, lng, lastStop.latitude, lastStop.longitude);

  let closestIdx = 0;
  let minDist = Infinity;
  ordered.forEach((stop, idx) => {
    const d = haversineKm(lat, lng, stop.latitude, stop.longitude);
    if (d < minDist) {
      minDist = d;
      closestIdx = idx;
    }
  });

  // If bus is already within 150m of a stop and there is a subsequent stop, target the next stop
  const nextIdx =
    minDist < 0.15 && closestIdx < ordered.length - 1 ? closestIdx + 1 : closestIdx;
  const nextStop = ordered[nextIdx];
  const distToNext = haversineKm(lat, lng, nextStop.latitude, nextStop.longitude);

  return {
    nextStop,
    distanceToNextKm: Number(distToNext.toFixed(2)),
    distanceToDestinationKm: Number(distToDest.toFixed(2)),
    etaToDestinationMins: estimateEtaMinutes(distToDest, speedKmh)
  };
}
