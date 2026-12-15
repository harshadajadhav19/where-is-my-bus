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

export type StopProgressStatus = 'COMPLETED' | 'APPROACHING' | 'UPCOMING';

export interface StopStatusInfo {
  stopId: number;
  status: StopProgressStatus;
  distanceKm: number | null;
  etaMinutes: number | null;
}

/**
 * Computes sequential per-stop status (COMPLETED, APPROACHING, UPCOMING)
 * strictly from the live bus GPS coordinates, route stop order, and ETA.
 */
export function computeStopStatuses(
  lat: number,
  lng: number,
  stops: RouteStop[],
  speedKmh: number,
  isTripActive: boolean
): Record<number, StopStatusInfo> {
  const result: Record<number, StopStatusInfo> = {};
  if (!stops || stops.length === 0) return result;

  const ordered = [...stops].sort((a, b) => a.stop_order - b.stop_order);

  if (!isTripActive) {
    for (const stop of ordered) {
      result[stop.id] = {
        stopId: stop.id,
        status: 'UPCOMING',
        distanceKm: null,
        etaMinutes: null
      };
    }
    return result;
  }

  let closestIdx = 0;
  let minDist = Infinity;
  const distances = ordered.map((stop, idx) => {
    const d = haversineKm(lat, lng, stop.latitude, stop.longitude);
    if (d < minDist) {
      minDist = d;
      closestIdx = idx;
    }
    return d;
  });

  // Determine the current upcoming stop index along the route sequence (non-circular).
  let nextIdx = closestIdx;
  if (closestIdx < ordered.length - 1) {
    const currentStop = ordered[closestIdx];
    const followingStop = ordered[closestIdx + 1];
    const segLen = haversineKm(
      currentStop.latitude,
      currentStop.longitude,
      followingStop.latitude,
      followingStop.longitude
    );
    const distToFollowing = distances[closestIdx + 1];
    // Advance past closestIdx if within 150m of it or already moving past it toward the next stop
    if (minDist < 0.15 || (segLen > 0.05 && distToFollowing < segLen && minDist > 0.15)) {
      nextIdx = closestIdx + 1;
    }
  }

  ordered.forEach((stop, idx) => {
    const distKm = Number(distances[idx].toFixed(2));
    const etaMins = estimateEtaMinutes(distances[idx], speedKmh);

    if (idx < nextIdx) {
      result[stop.id] = {
        stopId: stop.id,
        status: 'COMPLETED',
        distanceKm: distKm,
        etaMinutes: 0
      };
    } else if (idx === nextIdx) {
      const isNear = distKm <= 1.5 || etaMins <= 5;
      result[stop.id] = {
        stopId: stop.id,
        status: isNear ? 'APPROACHING' : 'UPCOMING',
        distanceKm: distKm,
        etaMinutes: etaMins
      };
    } else {
      result[stop.id] = {
        stopId: stop.id,
        status: 'UPCOMING',
        distanceKm: distKm,
        etaMinutes: etaMins
      };
    }
  });

  return result;
}
