import { dataStore } from '../db/store';
import { pushNotification } from './permissions.service';

/**
 * Calculates great-circle distance between two GPS coordinates using Haversine formula (in meters)
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000; // Earth's radius in meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function isTripLocationFresh(
  lastUpdated?: string | null,
  maxAgeMs: number = 120_000
): boolean {
  if (!lastUpdated) return false;
  const ts = new Date(lastUpdated).getTime();
  if (isNaN(ts)) return false;
  const age = Date.now() - ts;
  return age >= -5000 && age <= maxAgeMs;
}

/**
 * Estimates arrival time in minutes based on distance and speed.
 * Modular structure ready for future integration of scikit-learn Random Forest ETA model.
 */
export function calculateETA(distanceMeters: number, currentSpeedKmph?: number): number {
  const speedKmph = currentSpeedKmph && currentSpeedKmph > 10 ? currentSpeedKmph : 30; // default 30 km/h in city/campus
  const speedMps = (speedKmph * 1000) / 3600;
  const seconds = distanceMeters / speedMps;
  return Math.max(1, Math.round(seconds / 60));
}

/**
 * Evaluates active bus location against assigned students and staff pickup points.
 * Triggers approaching notifications if inside threshold and suppresses duplicate alerts per trip.
 */
export function processGeofenceForTrip(
  tripId: number,
  busId: number,
  currentLat: number,
  currentLng: number,
  thresholdMeters: number = 750
) {
  const bus = dataStore.buses.find(b => b.id === busId);
  const busNumber = bus?.bus_number || `Bus #${busId}`;

  // 1. Process Approved Students assigned to this bus
  const assignedStudents = dataStore.studentProfiles.filter(
    s => s.assigned_bus_id === busId && s.fee_status === 'APPROVED'
  );

  for (const student of assignedStudents) {
    if (!student.pickup_lat || !student.pickup_lng) continue;

    const distance = calculateDistanceMeters(
      currentLat,
      currentLng,
      student.pickup_lat,
      student.pickup_lng
    );

    if (distance <= thresholdMeters) {
      // Check if duplicate alert already sent for this trip & student
      const alreadyNotified = dataStore.notifications.some(
        n =>
          n.user_id === student.user_id &&
          n.trip_id === tripId &&
          n.type === 'BUS_APPROACHING'
      );

      if (!alreadyNotified) {
        const studentUser = dataStore.users.find(u => u.id === student.user_id);
        pushNotification({
          user_id: student.user_id,
          bus_id: busId,
          trip_id: tripId,
          title: 'Bus Approaching Your Stop',
          message: `${busNumber} is within ${(distance / 1000).toFixed(2)} km of ${
            student.pickup_point
          }. Please be ready.`,
          type: 'BUS_APPROACHING'
        });

        // Also notify linked Parents!
        const parentLinks = dataStore.parentStudentLinks.filter(
          l => l.student_user_id === student.user_id
        );
        for (const link of parentLinks) {
          pushNotification({
            user_id: link.parent_user_id,
            bus_id: busId,
            trip_id: tripId,
            title: 'Bus Approaching Child Stop',
            message: `${busNumber} is approaching ${student.pickup_point} for ${
              studentUser?.full_name || 'your child'
            }.`,
            type: 'BUS_APPROACHING'
          });
        }
      }
    }
  }

  // 2. Process Staff assigned to this bus
  const assignedStaff = dataStore.staffProfiles.filter(
    s => s.assigned_bus_id === busId && s.transport_status === 'APPROVED'
  );

  for (const staff of assignedStaff) {
    if (!staff.pickup_lat || !staff.pickup_lng) continue;

    const distance = calculateDistanceMeters(
      currentLat,
      currentLng,
      staff.pickup_lat,
      staff.pickup_lng
    );

    if (distance <= thresholdMeters) {
      const alreadyNotified = dataStore.notifications.some(
        n =>
          n.user_id === staff.user_id &&
          n.trip_id === tripId &&
          n.type === 'BUS_APPROACHING'
      );

      if (!alreadyNotified) {
        pushNotification({
          user_id: staff.user_id,
          bus_id: busId,
          trip_id: tripId,
          title: 'Bus Approaching Your Stop',
          message: `${busNumber} is within ${(distance / 1000).toFixed(2)} km of ${
            staff.pickup_point
          }.`,
          type: 'BUS_APPROACHING'
        });
      }
    }
  }
}
