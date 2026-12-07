import { Route, RouteStop } from '../types';

export const STATIC_COLLEGE_FEE = 45000;
export const ACADEMIC_YEARS = ['2026-2027', '2025-2026', '2024-2025', '2027-2028'];
export const CURRENT_ACADEMIC_YEAR = '2026-2027';

export type TripDirection = 'TO_COLLEGE' | 'FROM_COLLEGE';

export const COMPLAINT_CATEGORIES = [
  'Bus Delay',
  'Driver Behaviour',
  'Bus Condition',
  'Route Problem',
  'Fee Related',
  'Other'
] as const;

export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

export const COMPLAINT_SUBJECTS_BY_CATEGORY: Record<string, string[]> = {
  'Bus Delay': [
    'Bus arrived late at stop',
    'Frequent schedule delays',
    'Bus skipped stop / departed early',
    'No live tracking update during delay'
  ],
  'Driver Behaviour': [
    'Rash or unsafe driving',
    'Rude or unprofessional behaviour',
    'Driver not stopping at designated stop',
    'Mobile phone usage while driving'
  ],
  'Bus Condition': [
    'Broken or damaged seats',
    'AC / Fan not working',
    'Cleanliness & hygiene issue',
    'Mechanical noise or door issue'
  ],
  'Route Problem': [
    'Incorrect route taken',
    'Stop missing or changed without notice',
    'Overcrowding on route',
    'Reverse trip timing issue'
  ],
  'Fee Related': [
    'Fee receipt approval delayed',
    'Incorrect bus fee displayed',
    'Receipt rejected without clear reason',
    'Payment / refund query'
  ],
  Other: [
    'Coordinator / staff support query',
    'App or GPS tracking issue',
    'General transport feedback',
    'Other transport issue'
  ]
};

export function getDirectionalStops(
  route: Route | null | undefined,
  direction: TripDirection = 'TO_COLLEGE'
): RouteStop[] {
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

export function getPickupAndDropOptions(
  route: Route | null | undefined,
  direction: TripDirection = 'TO_COLLEGE',
  selectedPickup?: string
): {
  pickupOptions: RouteStop[];
  dropOptions: RouteStop[];
  defaultPickup: string;
  defaultDrop: string;
} {
  const ordered = getDirectionalStops(route, direction);
  if (ordered.length < 2) {
    return {
      pickupOptions: ordered,
      dropOptions: ordered,
      defaultPickup: ordered[0]?.stop_name || '',
      defaultDrop: ordered[ordered.length - 1]?.stop_name || ''
    };
  }

  const pickupOptions = ordered.slice(0, ordered.length - 1);
  const matchedPickup = pickupOptions.find(s => s.stop_name === selectedPickup) || pickupOptions[0];
  const dropOptions = ordered.filter(s => s.stop_order > matchedPickup.stop_order);

  return {
    pickupOptions,
    dropOptions,
    defaultPickup: matchedPickup.stop_name,
    defaultDrop: dropOptions[dropOptions.length - 1]?.stop_name || ordered[ordered.length - 1].stop_name
  };
}
