import { RouteEntity, RouteStopEntity, STATIC_COLLEGE_FEE } from '../db/store';

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const PHONE_REGEX = /^\d{10}$/;
export const MAX_PHOTO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_RECEIPT_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(String(email || '').trim());
}

export function isValidPhone(phone: string): boolean {
  return PHONE_REGEX.test(String(phone || '').trim());
}

export function getDirectionalStops(
  route: RouteEntity | null | undefined,
  direction: 'TO_COLLEGE' | 'FROM_COLLEGE' = 'TO_COLLEGE'
): RouteStopEntity[] {
  if (!route || !Array.isArray(route.stops)) return [];
  const sorted = [...route.stops].sort((a, b) => a.stop_order - b.stop_order);
  if (direction === 'FROM_COLLEGE') {
    const totalMins = sorted[sorted.length - 1]?.eta_from_start_mins || 45;
    return [...sorted].reverse().map((stop, idx) => ({
      ...stop,
      stop_order: idx + 1,
      eta_from_start_mins: Math.max(0, totalMins - (stop.eta_from_start_mins || 0))
    }));
  }
  return sorted;
}

export function computeStudentFees(route?: RouteEntity | null) {
  const bus_fee = route && typeof route.bus_fee === 'number' && route.bus_fee >= 0 ? route.bus_fee : 14500;
  return {
    college_fee: 0,
    bus_fee,
    total_fee: bus_fee
  };
}

/**
 * Validates that a route specifies exactly ONE primary drop point.
 * Rejects arrays with >1 item or strings containing multiple delimiters (, ; | \n).
 */
export function validateSingleDropPoint(
  rawDropPoint: unknown,
  extraDropPoints?: unknown
): { valid: boolean; value: string; error?: string } {
  if (Array.isArray(extraDropPoints) && extraDropPoints.length > 1) {
    return {
      valid: false,
      value: '',
      error: 'Each route can have only one primary drop point. Multiple drop points are not allowed.'
    };
  }
  if (Array.isArray(rawDropPoint)) {
    const nonEmpty = rawDropPoint.map(x => String(x || '').trim()).filter(Boolean);
    if (nonEmpty.length !== 1) {
      return {
        valid: false,
        value: '',
        error: 'Each route must have exactly one primary drop point.'
      };
    }
    rawDropPoint = nonEmpty[0];
  }

  const trimmed = String(rawDropPoint || '').trim();
  if (!trimmed || trimmed.length < 2) {
    return {
      valid: false,
      value: '',
      error: 'A primary drop point is required for the route.'
    };
  }

  if (/[,;\n|]/.test(trimmed)) {
    return {
      valid: false,
      value: '',
      error: 'Only one primary drop point is allowed per route (do not separate multiple drop points with commas, semicolons, or new lines).'
    };
  }

  return { valid: true, value: trimmed };
}
