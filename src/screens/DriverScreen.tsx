import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
  Platform,
  PermissionsAndroid,
  TextInput,
  NativeEventEmitter,
  NativeModules
} from 'react-native';
import { COLORS } from '../theme/colors';
import { Header } from '../components/Header';
import { StatusBadge } from '../components/StatusBadge';
import { LiveMap, DeviceGpsReading, GpsPoint } from '../components/LiveMap';
import { BreakdownModal } from '../components/BreakdownModal';
import { ComplaintsSection } from '../components/ComplaintsSection';
import { AnnouncementsSection } from '../components/AnnouncementsSection';
import { api } from '../services/api';
import { BreakdownReport, RouteStop } from '../types';
import { computeRouteProgress, haversineKm } from '../utils/geo';

interface DriverScreenProps {
  onLogout: () => void;
}

const DEFAULT_STOPS: RouteStop[] = [
  {
    id: 1,
    route_id: 1,
    stop_name: 'Kolhapur CBS (Central Bus Stand)',
    stop_order: 1,
    latitude: 16.7032,
    longitude: 74.2435,
    eta_from_start_mins: 0
  },
  {
    id: 2,
    route_id: 1,
    stop_name: 'Kawala Naka Chowk',
    stop_order: 2,
    latitude: 16.7088,
    longitude: 74.2541,
    eta_from_start_mins: 10
  },
  {
    id: 3,
    route_id: 1,
    stop_name: 'Shiroli Naka / MIDC',
    stop_order: 3,
    latitude: 16.7320,
    longitude: 74.2890,
    eta_from_start_mins: 25
  },
  {
    id: 4,
    route_id: 1,
    stop_name: 'SGI Main Campus Gate (Atigre)',
    stop_order: 4,
    latitude: 16.7431,
    longitude: 74.3704,
    eta_from_start_mins: 45
  }
];

const MAX_TRAIL_POINTS = 300;
const MIN_MOVEMENT_KM = 0.002; // 2m minimum movement to ignore micro-jitter while following real movement
const MAX_ACCEPTABLE_ACCURACY_M = 55; // Normal acceptance threshold (55m)
const MAX_WEAK_ACCURACY_M = 75; // Upper bound for multi-fix consistent-motion validation
const HEARTBEAT_INTERVAL_MS = 10000; // Keep trip alive when stationary without drifting coordinates

export const DriverScreen: React.FC<DriverScreenProps> = ({ onLogout }) => {
  const [tripActive, setTripActive] = useState(false);
  const [gpsSharing, setGpsSharing] = useState(false);
  const [gpsStatusNote, setGpsStatusNote] = useState<string>('Waiting for GPS permission...');
  const [breakdownModalOpen, setBreakdownModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'COCKPIT' | 'SORTED' | 'BREAKDOWNS' | 'COMPLAINTS' | 'NOTICES'>('COCKPIT');
  const [breakdowns, setBreakdowns] = useState<BreakdownReport[]>([]);
  const [driverDash, setDriverDash] = useState<any>(null);
  const [activeTripId, setActiveTripId] = useState<number | undefined>(undefined);
  const [foreignTripActive, setForeignTripActive] = useState(false);
  const [tripBusy, setTripBusy] = useState(false);
  const [rosterAsc, setRosterAsc] = useState(true);
  const [rosterSearch, setRosterSearch] = useState('');

  // Odometer / KM counter & trail state (empty until real GPS fix arrives)
  const [traveledKm, setTraveledKm] = useState<number>(0);
  const [trailPoints, setTrailPoints] = useState<GpsPoint[]>([]);

  // Live coordinates state (0,0 = unavailable until real GPS fix arrives)
  const [coords, setCoords] = useState({
    latitude: 0,
    longitude: 0,
    speed: 0,
    accuracy: 0,
    lastUpdate: ''
  });

  const lastBroadcastPosRef = useRef<GpsPoint>({
    latitude: 0,
    longitude: 0
  });
  const traveledKmRef = useRef<number>(0);
  const hasRealDeviceGpsRef = useRef<boolean>(false);
  const lastPostTimeRef = useRef<number>(0);
  const latestDeviceGpsRef = useRef<DeviceGpsReading | null>(null);
  const weakFixRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  const tripActiveRef = useRef<boolean>(false);
  tripActiveRef.current = tripActive;

  const driverStops: RouteStop[] = useMemo(() => {
    if (driverDash?.route?.stops && driverDash.route.stops.length > 0) {
      return [...driverDash.route.stops].sort((a, b) => a.stop_order - b.stop_order);
    }
    return DEFAULT_STOPS;
  }, [driverDash]);

  const requestLocationPermission = useCallback(async (): Promise<boolean> => {
    if (Platform.OS !== 'android') return true;
    try {
      const fineGranted = await PermissionsAndroid.check(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
      );
      if (fineGranted) {
        setGpsStatusNote('Waiting for GPS fix...');
        return true;
      }
      const results = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION
      ]);
      const fine =
        results[PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION] ===
        PermissionsAndroid.RESULTS.GRANTED;
      const coarse =
        results[PermissionsAndroid.PERMISSIONS.ACCESS_COARSE_LOCATION] ===
        PermissionsAndroid.RESULTS.GRANTED;
      const allowed = fine || coarse;
      if (!allowed) {
        setGpsStatusNote('GPS permission denied — please allow Location permission in Settings.');
      } else if (!fine) {
        setGpsStatusNote('Approximate location only — enable Precise GPS for best accuracy.');
      } else {
        setGpsStatusNote('Waiting for GPS fix...');
      }
      return allowed;
    } catch {
      return false;
    }
  }, []);

  const recordPositionUpdate = useCallback(
    (newLat: number, newLng: number, newSpeed: number, newAccuracy: number) => {
      if (!tripActive || !gpsSharing) return;
      if (newLat === 0 && newLng === 0) return;

      const prev = lastBroadcastPosRef.current;
      const hasPrev = prev.latitude !== 0 || prev.longitude !== 0;
      const deltaKm = hasPrev ? haversineKm(prev.latitude, prev.longitude, newLat, newLng) : 0;
      const deltaMeters = deltaKm * 1000;
      const now = Date.now();

      // Reject unrealistic teleport jumps (>5km in one tick)
      if (hasPrev && deltaKm >= 5) {
        return;
      }

      // Keep 55m as normal threshold; allow 55-75m only with 2 consecutive consistent-motion readings
      if (newAccuracy > MAX_ACCEPTABLE_ACCURACY_M) {
        let weakConfirmed = false;
        if (
          newAccuracy <= MAX_WEAK_ACCURACY_M &&
          hasPrev &&
          deltaMeters >= 8 &&
          newSpeed >= 2.5 &&
          newSpeed <= 120
        ) {
          const prevWeak = weakFixRef.current;
          if (prevWeak && now - prevWeak.ts <= 15000) {
            const stepMeters = haversineKm(prevWeak.lat, prevWeak.lng, newLat, newLng) * 1000;
            if (stepMeters >= 2 && stepMeters <= 60) {
              weakConfirmed = true;
            }
          }
          weakFixRef.current = { lat: newLat, lng: newLng, ts: now };
        } else {
          weakFixRef.current = null;
        }
        if (!weakConfirmed) {
          setGpsStatusNote(`Low GPS accuracy (±${Math.round(newAccuracy)}m) — holding reliable position`);
          return;
        }
      } else {
        weakFixRef.current = null;
      }

      const isGenuineMove = !hasPrev || deltaMeters >= MIN_MOVEMENT_KM * 1000 || newSpeed >= 1.2;

      if (isGenuineMove) {
        if (hasPrev && deltaMeters >= MIN_MOVEMENT_KM * 1000) {
          traveledKmRef.current = Number((traveledKmRef.current + deltaKm).toFixed(3));
          setTraveledKm(traveledKmRef.current);
        }
        if (!hasPrev || deltaMeters >= MIN_MOVEMENT_KM * 1000) {
          lastBroadcastPosRef.current = { latitude: newLat, longitude: newLng };
          setTrailPoints(prevTrail => {
            const next = [...prevTrail, { latitude: newLat, longitude: newLng }];
            return next.length > MAX_TRAIL_POINTS ? next.slice(next.length - MAX_TRAIL_POINTS) : next;
          });
        }

        const cleanSpeed = newSpeed >= 1.2 ? Math.round(newSpeed) : 0;
        const isoNow = new Date().toISOString();
        setCoords({
          latitude: Number(newLat.toFixed(6)),
          longitude: Number(newLng.toFixed(6)),
          speed: cleanSpeed,
          accuracy: Number(newAccuracy.toFixed(1)),
          lastUpdate: isoNow
        });

        if (now - lastPostTimeRef.current >= 1000) {
          lastPostTimeRef.current = now;
          api
            .postLocation(activeTripId, newLat, newLng, cleanSpeed, traveledKmRef.current)
            .then(() => {
              setGpsStatusNote(`Live GPS Moving (±${newAccuracy.toFixed(1)}m) • Synced`);
            })
            .catch(() => {
              setGpsStatusNote('GPS acquired, retrying server sync...');
            });
        }
      } else {
        // Stationary: keep marker at last reliable coordinates
        setCoords(c => ({
          ...c,
          speed: 0,
          accuracy: Number(newAccuracy.toFixed(1)),
          lastUpdate: new Date().toISOString()
        }));

        if (now - lastPostTimeRef.current >= HEARTBEAT_INTERVAL_MS) {
          lastPostTimeRef.current = now;
          api
            .postLocation(activeTripId, prev.latitude, prev.longitude, 0, traveledKmRef.current)
            .then(() => {
              setGpsStatusNote(`Stationary • Holding reliable GPS (±${newAccuracy.toFixed(1)}m)`);
            })
            .catch(() => {
              setGpsStatusNote('Stationary • Retrying server sync...');
            });
        }
      }
    },
    [activeTripId, tripActive, gpsSharing]
  );

  const loadDriverDashboard = useCallback(async () => {
    try {
      const res = await api.getDriverDashboard();
      if (res && res.data) {
        setDriverDash(res.data);
        if (typeof res.data.traveledKm === 'number') {
          traveledKmRef.current = res.data.traveledKm;
          setTraveledKm(res.data.traveledKm);
        }
        if (Array.isArray(res.data.trailPoints) && res.data.trailPoints.length > 0) {
          setTrailPoints(res.data.trailPoints);
        }
        if (res.data.activeTrip) {
          setActiveTripId(res.data.activeTrip.id);
          const isActive = res.data.activeTrip.status === 'ACTIVE';
          const myUserId = res.data.driver?.id ?? api.getCurrentUser()?.id;
          const tripControllerId = res.data.activeTrip.controller_user_id;
          const isOwnDriverTrip =
            res.data.activeTrip.controller_role === 'DRIVER' &&
            Boolean(myUserId) &&
            tripControllerId === myUserId;

          setTripActive(isActive && isOwnDriverTrip);
          setForeignTripActive(isActive && !isOwnDriverTrip);

          if (isActive && isOwnDriverTrip && !tripActiveRef.current) {
            setGpsSharing(true);
          } else if (isActive && !isOwnDriverTrip) {
            setGpsSharing(false);
            setGpsStatusNote(
              res.data.activeTrip.controller_role === 'COORDINATOR'
                ? 'Substitute trip active under Coordinator control.'
                : 'This bus has an active trip started by its previous controller. Please contact Admin.'
            );
          }
          if (
            res.data.activeTrip.current_lat &&
            res.data.activeTrip.current_lng &&
            !hasRealDeviceGpsRef.current
          ) {
            const lat = Number(res.data.activeTrip.current_lat);
            const lng = Number(res.data.activeTrip.current_lng);
            lastBroadcastPosRef.current = { latitude: lat, longitude: lng };
            setCoords(prev => ({
              ...prev,
              latitude: lat,
              longitude: lng,
              speed: res.data.activeTrip.current_speed || prev.speed,
              lastUpdate: res.data.activeTrip.last_updated || new Date().toISOString()
            }));
          }
        } else {
          setActiveTripId(undefined);
          setTripActive(false);
          setForeignTripActive(false);
        }
      }
    } catch {
      // Offline / simulation fallback
    }
  }, []);

  const loadBreakdowns = useCallback(async () => {
    try {
      const res = await api.getBreakdowns();
      if (res?.data || res?.reports) {
        setBreakdowns(res.data || res.reports || []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadDriverDashboard();
    loadBreakdowns();

    const syncInterval = setInterval(() => {
      loadDriverDashboard();
    }, 10000);

    return () => clearInterval(syncInterval);
  }, [loadDriverDashboard, loadBreakdowns]);

  const handleDeviceGps = useCallback(
    (reading: DeviceGpsReading) => {
      if (reading.latitude === 0 && reading.longitude === 0) return;
      latestDeviceGpsRef.current = reading;
      if (!hasRealDeviceGpsRef.current) {
        hasRealDeviceGpsRef.current = true;
        lastBroadcastPosRef.current = { latitude: reading.latitude, longitude: reading.longitude };
        setTrailPoints([{ latitude: reading.latitude, longitude: reading.longitude }]);
      }

      if (!tripActive || !gpsSharing) {
        setGpsStatusNote(
          !tripActive
            ? `Trip Not Started — Device GPS ready (±${reading.accuracy}m)`
            : `GPS paused — Device GPS ready (±${reading.accuracy}m)`
        );
        setCoords({
          latitude: Number(reading.latitude.toFixed(6)),
          longitude: Number(reading.longitude.toFixed(6)),
          speed: Math.round(reading.speedKmh),
          accuracy: Number(reading.accuracy.toFixed(1)),
          lastUpdate: new Date().toISOString()
        });
        return;
      }

      setGpsStatusNote(`Live GPS Connected (±${reading.accuracy}m)`);
      recordPositionUpdate(reading.latitude, reading.longitude, reading.speedKmh, reading.accuracy);
    },
    [tripActive, gpsSharing, recordPositionUpdate]
  );

  const handleDeviceGpsError = useCallback((message: string) => {
    setGpsStatusNote(`GPS signal issue: ${message}`);
  }, []);

  const handleDeviceGpsRef = useRef(handleDeviceGps);
  handleDeviceGpsRef.current = handleDeviceGps;
  const handleDeviceGpsErrorRef = useRef(handleDeviceGpsError);
  handleDeviceGpsErrorRef.current = handleDeviceGpsError;

  // Native Android LocationManager GPS watcher (reliable across Android devices, works pre-trip and in-trip)
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const gpsMod = NativeModules.GpsLocationModule;
    if (!gpsMod) return;

    let cancelled = false;
    const emitter = new NativeEventEmitter(gpsMod);
    const updateSub = emitter.addListener('GpsLocationUpdate', (reading: any) => {
      if (!cancelled && reading?.latitude != null && reading?.longitude != null) {
        handleDeviceGpsRef.current(reading as DeviceGpsReading);
      }
    });
    const errorSub = emitter.addListener('GpsLocationError', (err: any) => {
      if (!cancelled && err?.message) handleDeviceGpsErrorRef.current(String(err.message));
    });

    (async () => {
      const allowed = await requestLocationPermission();
      if (!cancelled && allowed) {
        gpsMod.startWatching().catch((e: any) => {
          if (!cancelled && e?.message) handleDeviceGpsErrorRef.current(e.message);
        });
      }
    })();

    return () => {
      cancelled = true;
      updateSub.remove();
      errorSub.remove();
      gpsMod.stopWatching();
    };
  }, [requestLocationPermission]);

  const routeProgress = useMemo(() => {
    if (coords.latitude === 0 && coords.longitude === 0) {
      return {
        nextStop: null,
        distanceToNextKm: null,
        distanceToDestinationKm: null,
        etaToDestinationMins: null
      };
    }
    return computeRouteProgress(coords.latitude, coords.longitude, driverStops, coords.speed);
  }, [coords.latitude, coords.longitude, coords.speed, driverStops]);

  const driverActiveTrip =
    tripActive && (coords.latitude !== 0 || coords.longitude !== 0)
      ? {
          id: driverDash?.activeTrip?.id || 1,
          bus_id: driverDash?.bus?.id || 1,
          status: 'ACTIVE' as const,
          current_lat: coords.latitude,
          current_lng: coords.longitude,
          current_speed: coords.speed,
          last_updated: coords.lastUpdate || new Date().toISOString(),
          controller_role: 'DRIVER' as const
        }
      : null;

  const handleResetOdometer = () => {
    traveledKmRef.current = 0;
    setTraveledKm(0);
    lastBroadcastPosRef.current = { latitude: coords.latitude, longitude: coords.longitude };
    setTrailPoints([{ latitude: coords.latitude, longitude: coords.longitude }]);
  };

  const handleStartTrip = async () => {
    if (tripBusy) return;
    if (foreignTripActive) {
      Alert.alert(
        'Active Trip Exists',
        'This bus has an active trip started by its previous controller. Please contact Admin.'
      );
      return;
    }
    if (!driverDash?.bus?.id) {
      Alert.alert('No Bus Allocated', 'You can start a trip only after Admin allocates a bus to you.');
      return;
    }
    Alert.alert(
      'Start Trip & Share GPS',
      'This will reset the trip KM counter and start live GPS tracking for all assigned students, parents, and administration. Confirm?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Start Trip Now',
          onPress: async () => {
            if (tripBusy) return;
            setTripBusy(true);
            try {
              const allowed = await requestLocationPermission();
              if (!allowed) return;
              if (!hasRealDeviceGpsRef.current && Platform.OS === 'android') {
                const gpsMod = NativeModules.GpsLocationModule;
                if (gpsMod?.startWatching) {
                  await gpsMod.startWatching().catch(() => {});
                  // Wait briefly for initial native GPS/Fused fix
                  for (let i = 0; i < 6 && !hasRealDeviceGpsRef.current; i++) {
                    await new Promise(resolve => setTimeout(() => resolve(true), 500));
                  }
                }
              }
              if (!hasRealDeviceGpsRef.current) {
                Alert.alert(
                  'Waiting for Phone GPS',
                  'Actual mobile GPS coordinates have not been acquired yet. Please ensure Location/GPS is turned ON and try outdoors.'
                );
                return;
              }
              const busId = driverDash?.bus?.id || 1;
              const freshFix = latestDeviceGpsRef.current;
              const startLat = freshFix ? freshFix.latitude : coords.latitude;
              const startLng = freshFix ? freshFix.longitude : coords.longitude;

              lastBroadcastPosRef.current = { latitude: startLat, longitude: startLng };
              traveledKmRef.current = 0;
              setTraveledKm(0);
              setTrailPoints([{ latitude: startLat, longitude: startLng }]);
              setCoords(prev => ({
                ...prev,
                latitude: Number(startLat.toFixed(6)),
                longitude: Number(startLng.toFixed(6)),
                lastUpdate: new Date().toISOString()
              }));

              try {
                const startRes = await api.startTrip(busId, startLat, startLng, 'TO_COLLEGE');
                const startedId = startRes?.trip?.id ?? startRes?.trip_id;
                if (startedId) setActiveTripId(startedId);
              } catch (err: any) {
                const msg = String(err?.message || '');
                if (msg.toLowerCase().includes('already actively running')) {
                  await loadDriverDashboard();
                  Alert.alert(
                    'Active Trip Exists',
                    'A trip is already active on this bus. Please contact Admin if it was started by a previous controller.'
                  );
                  return;
                }
                Alert.alert(
                  'Trip Start Failed',
                  msg || 'Could not start trip on server. Please check connection.'
                );
                return;
              }
              setTripActive(true);
              setGpsSharing(true);
              Alert.alert('Trip Started', 'Live GPS map and KM counter are now active.');
            } finally {
              setTripBusy(false);
            }
          }
        }
      ]
    );
  };

  const performEndTrip = useCallback(async () => {
    if (tripBusy) return;
    setTripBusy(true);
    setGpsStatusNote('Pending server sync: Ending trip...');
    try {
      await api.endTrip(activeTripId ?? driverDash?.activeTrip?.id);
    } catch (err: any) {
      setTripBusy(false);
      setGpsStatusNote('Trip End failed to sync with server — please retry.');
      Alert.alert(
        'Trip End Sync Pending',
        err?.message || 'Could not confirm Trip End with server. Please retry so tracking stops for all users.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry End Trip', onPress: () => performEndTrip() }
        ]
      );
      return;
    }
    const finalKm = traveledKm;
    setActiveTripId(undefined);
    setTripActive(false);
    setGpsSharing(false);
    traveledKmRef.current = 0;
    setTraveledKm(0);
    setTrailPoints([]);
    setDriverDash((prev: any) => (prev ? { ...prev, activeTrip: null, trailPoints: [] } : prev));
    setGpsStatusNote('Trip Completed — GPS broadcasting stopped.');
    setTripBusy(false);
    Alert.alert('Trip Ended', `Trip completed. Distance covered: ${finalKm.toFixed(2)} km.`);
  }, [activeTripId, driverDash?.activeTrip?.id, traveledKm, tripBusy]);

  const handleEndTrip = async () => {
    Alert.alert(
      'Complete Trip',
      `Total distance recorded: ${traveledKm.toFixed(2)} km. End this trip at Sanjay Ghodawat Institute Main Campus?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Trip',
          style: 'destructive',
          onPress: performEndTrip
        }
      ]
    );
  };

  const handleBreakdownSubmit = async (desc: string) => {
    const busId = driverDash?.bus?.id || 1;
    await api.reportBreakdown(busId, desc, coords.latitude, coords.longitude);
    await loadBreakdowns();
    Alert.alert(
      'Emergency Breakdown Dispatched',
      'Transport Administration and Bus Coordinator have received high-priority alerts with your current GPS location.'
    );
  };

  const busNumber = driverDash?.bus?.bus_number || 'Not Assigned';
  const driverName = driverDash?.driver?.full_name || 'Driver';

  return (
    <View style={styles.container}>
      <Header
        title={`Hello, ${driverName.split(' ')[0]}!`}
        subtitle={`${driverName} • Driver`}
        role="DRIVER"
        onLogoutPress={onLogout}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabScroll} contentContainerStyle={styles.tabBar}>
        {(
          [
            { key: 'COCKPIT', label: '🚌 Overview' },
            { key: 'SORTED', label: '✅ Approval' },
            { key: 'BREAKDOWNS', label: `🚨 Breakdowns (${breakdowns.length})` },
            { key: 'COMPLAINTS', label: '📝 Complaints' },
            { key: 'NOTICES', label: '📣 Notices' }
          ] as const
        ).map(t => (
          <TouchableOpacity
            key={t.key}
            style={[styles.tabItem, activeTab === t.key && styles.tabItemActive]}
            onPress={() => setActiveTab(t.key)}
          >
            <Text style={[styles.tabItemText, activeTab === t.key && styles.tabItemTextActive]}>
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {activeTab === 'SORTED' && (
          <View style={styles.stopsCard}>
            <View style={styles.kmHeaderRow}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.cardHeader}>
                  Sorted Student & Staff List
                </Text>
                <Text style={styles.stopDetail}>{busNumber} • Name & Phone Table</Text>
              </View>
              <TouchableOpacity style={styles.resetKmBtn} onPress={() => setRosterAsc(v => !v)}>
                <Text style={styles.resetKmText}>{rosterAsc ? 'A → Z' : 'Z → A'}</Text>
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.rosterSearchInput}
              placeholder="Search student or staff name / phone..."
              value={rosterSearch}
              onChangeText={setRosterSearch}
            />

            {(() => {
              const q = rosterSearch.trim().toLowerCase();
              const stuList = [...(driverDash?.students || [])]
                .filter(
                  (s: any) =>
                    !q ||
                    String(s.full_name || '').toLowerCase().includes(q) ||
                    String(s.phone || '').toLowerCase().includes(q)
                )
                .sort((a: any, b: any) =>
                  rosterAsc
                    ? String(a.full_name || '').localeCompare(String(b.full_name || ''))
                    : String(b.full_name || '').localeCompare(String(a.full_name || ''))
                );
              const stfList = [...(driverDash?.staff || [])]
                .filter(
                  (s: any) =>
                    !q ||
                    String(s.full_name || '').toLowerCase().includes(q) ||
                    String(s.phone || '').toLowerCase().includes(q)
                )
                .sort((a: any, b: any) =>
                  rosterAsc
                    ? String(a.full_name || '').localeCompare(String(b.full_name || ''))
                    : String(b.full_name || '').localeCompare(String(a.full_name || ''))
                );

              return (
                <>
                  <Text style={[styles.stopDetail, { fontWeight: '800', color: COLORS.primary, marginBottom: 4 }]}>
                    Approved Students ({stuList.length})
                  </Text>
                  <View style={styles.tableWrap}>
                    <View style={styles.tableHeaderRow}>
                      <Text style={[styles.tableHeaderCell, { flex: 1.4 }]}>Name</Text>
                      <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: 'right' }]}>Phone No.</Text>
                    </View>
                    {stuList.length === 0 ? (
                      <View style={styles.tableEmptyRow}>
                        <Text style={styles.emptyText}>No students assigned to this bus.</Text>
                      </View>
                    ) : (
                      stuList.map((st: any, idx: number) => (
                        <View
                          key={`drv-tbl-stu-${st.id}`}
                          style={[styles.tableRow, idx % 2 === 1 && styles.tableRowAlt]}
                        >
                          <Text style={[styles.tableCellName, { flex: 1.4 }]} numberOfLines={1}>
                            {st.full_name}
                          </Text>
                          <Text style={[styles.tableCellPhone, { flex: 1, textAlign: 'right' }]}>
                            {st.phone}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>

                  <Text style={[styles.stopDetail, { fontWeight: '800', color: COLORS.primary, marginTop: 14, marginBottom: 4 }]}>
                    Assigned Staff ({stfList.length})
                  </Text>
                  <View style={styles.tableWrap}>
                    <View style={styles.tableHeaderRow}>
                      <Text style={[styles.tableHeaderCell, { flex: 1.4 }]}>Name</Text>
                      <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: 'right' }]}>Phone No.</Text>
                    </View>
                    {stfList.length === 0 ? (
                      <View style={styles.tableEmptyRow}>
                        <Text style={styles.emptyText}>No staff assigned to this bus.</Text>
                      </View>
                    ) : (
                      stfList.map((sf: any, idx: number) => (
                        <View
                          key={`drv-tbl-stf-${sf.id}`}
                          style={[styles.tableRow, idx % 2 === 1 && styles.tableRowAlt]}
                        >
                          <Text style={[styles.tableCellName, { flex: 1.4 }]} numberOfLines={1}>
                            {sf.full_name}
                          </Text>
                          <Text style={[styles.tableCellPhone, { flex: 1, textAlign: 'right' }]}>
                            {sf.phone}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>
                </>
              );
            })()}
          </View>
        )}

        {activeTab === 'BREAKDOWNS' && (
          <View>
            <TouchableOpacity
              style={styles.breakdownBtn}
              onPress={() => setBreakdownModalOpen(true)}
              activeOpacity={0.85}
            >
              <Text style={{ fontSize: 18, marginRight: 8 }}>🚨</Text>
              <Text style={styles.breakdownText}>+ REPORT NEW BREAKDOWN</Text>
            </TouchableOpacity>

            <Text style={styles.sectionHeading}>My Bus Breakdown Reports</Text>
            {breakdowns.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No breakdowns reported for {busNumber}.</Text>
              </View>
            ) : (
              breakdowns.map(b => (
                <View key={b.id} style={styles.bdCard}>
                  <View style={styles.busTop}>
                    <Text style={styles.busPlate}>{b.bus_number || busNumber}</Text>
                    <StatusBadge status={b.status} />
                  </View>
                  <Text style={styles.bdDesc}>{b.description}</Text>
                  {b.resolution_note ? (
                    <Text style={styles.bdNote}>Resolution: {b.resolution_note}</Text>
                  ) : null}
                  <Text style={styles.bdMeta}>
                    Reported: {new Date(b.reported_at).toLocaleString()}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {activeTab === 'COMPLAINTS' && (
          <ComplaintsSection busId={driverDash?.bus?.id || null} title="Driver Complaints" />
        )}

        {activeTab === 'NOTICES' && (
          <AnnouncementsSection title="Driver & Transport Notices" />
        )}

        {activeTab === 'COCKPIT' && (
          <>
        <Text style={styles.sectionHeading}>Overview</Text>
        {/* Allocated Bus Banner */}
        <View style={styles.busBanner}>
          <View style={styles.busTop}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={styles.busPuck}>
                <Text style={{ fontSize: 24 }}>🚌</Text>
              </View>
              <View>
                <Text style={styles.busTitle}>Assigned College Bus</Text>
                <Text style={styles.busPlate}>{busNumber}</Text>
              </View>
            </View>
            <StatusBadge status={tripActive ? 'ACTIVE' : 'COMPLETED'} />
          </View>
          <Text style={styles.routeText}>
            {driverDash?.route?.route_name || 'Route 1: Kolhapur CBS → Kawala Naka → Shiroli → SGI Campus'}
          </Text>
          {driverDash?.bus && (
            <Text style={styles.busMetaText}>
              Model: {driverDash.bus.model} • Capacity: {driverDash.bus.capacity} seats (
              {driverDash.bus.student_seats ?? '-'} Student / {driverDash.bus.staff_seats ?? '-'} Staff)
              {driverDash.bus.coordinator_name ? ` • Coord: ${driverDash.bus.coordinator_name}` : ''}
            </Text>
          )}
        </View>

        {/* Dedicated Trip KM Counter / Odometer Card */}
        <View style={styles.kmCard}>
          <View style={styles.kmHeaderRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.kmTitle}>TRIP DISTANCE COUNTER</Text>
              <Text style={styles.kmSub}>
                {routeProgress.nextStop
                  ? `Next: ${routeProgress.nextStop.stop_name} (${routeProgress.distanceToNextKm ?? '--'} km)`
                  : 'Tracking live route distance'}
              </Text>
            </View>
            <TouchableOpacity style={styles.resetKmBtn} onPress={handleResetOdometer}>
              <Text style={styles.resetKmText}>Reset KM</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.kmStatsRow}>
            <View style={styles.kmStatBox}>
              <Text style={styles.kmBigValue}>{traveledKm.toFixed(2)}</Text>
              <Text style={styles.kmUnit}>KM COVERED</Text>
            </View>
            <View style={styles.kmDivider} />
            <View style={styles.kmStatBox}>
              <Text style={styles.kmMediumValue}>
                {routeProgress.distanceToDestinationKm !== null
                  ? routeProgress.distanceToDestinationKm.toFixed(2)
                  : '--'}
              </Text>
              <Text style={styles.kmUnit}>KM TO CAMPUS</Text>
            </View>
            <View style={styles.kmDivider} />
            <View style={styles.kmStatBox}>
              <Text style={styles.kmMediumValue}>
                {routeProgress.etaToDestinationMins !== null
                  ? `~${routeProgress.etaToDestinationMins}m`
                  : '--'}
              </Text>
              <Text style={styles.kmUnit}>LIVE ETA</Text>
            </View>
          </View>
        </View>

        {/* Real-Time Interactive Live GPS Map */}
        <LiveMap
          busNumber={busNumber}
          routeName={driverDash?.route?.route_name || 'Route 1: Kolhapur CBS to SGI Campus'}
          stops={driverStops}
          activeTrip={driverActiveTrip}
          etaMinutes={routeProgress.etaToDestinationMins}
          distanceKm={routeProgress.distanceToDestinationKm}
          traveledKm={traveledKm}
          trailPoints={trailPoints}
          enableDeviceGps={Platform.OS !== 'android'}
          showMapWhenInactive
          onDeviceGps={handleDeviceGps}
          onDeviceGpsError={handleDeviceGpsError}
          onRefresh={loadDriverDashboard}
        />

        {/* Big Trip Control Action Button */}
        <View style={styles.controlCard}>
          <Text style={styles.cardHeader}>Trip Operational Control</Text>
          <View style={styles.livePhoneGpsBadge}>
            <Text style={styles.livePhoneGpsBadgeText}>📡 Live Phone GPS</Text>
          </View>
          <Text style={styles.gpsStatusNote}>{gpsStatusNote}</Text>

          {tripActive ? (
            <TouchableOpacity
              style={[styles.endTripBtn, tripBusy && { opacity: 0.6 }]}
              onPress={handleEndTrip}
              disabled={tripBusy}
              activeOpacity={0.85}
            >
              <Text style={styles.btnIcon}>⏹️</Text>
              <Text style={styles.endTripBtnText}>END TRIP (COMPLETE COMMUTE)</Text>
            </TouchableOpacity>
          ) : foreignTripActive ? (
            <View style={[styles.startTripBtn, { backgroundColor: '#757575', opacity: 0.85 }]}>
              <Text style={styles.btnIcon}>🔒</Text>
              <Text style={styles.startTripBtnText}>ACTIVE TRIP OWNED BY PREVIOUS CONTROLLER</Text>
            </View>
          ) : (
            <TouchableOpacity
              style={[styles.startTripBtn, tripBusy && { opacity: 0.6 }]}
              onPress={handleStartTrip}
              disabled={tripBusy}
              activeOpacity={0.85}
            >
              <Text style={styles.btnIcon}>▶️</Text>
              <Text style={styles.startTripBtnText}>
                {tripBusy ? 'STARTING TRIP...' : 'START TRIP & SHARE GPS'}
              </Text>
            </TouchableOpacity>
          )}

          {/* GPS Broadcast Switch */}
          <View style={styles.gpsRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.gpsTitle}>Phone GPS Broadcasting</Text>
              <Text style={styles.gpsSub}>
                {gpsSharing
                  ? 'Streaming real device GPS coordinates'
                  : 'Location streaming paused'}
              </Text>
            </View>
            <Switch
              value={gpsSharing}
              onValueChange={v => {
                if (!tripActive) {
                  Alert.alert('Trip Inactive', 'Please start trip first before broadcasting GPS.');
                  return;
                }
                setGpsSharing(v);
              }}
              trackColor={{ false: COLORS.border, true: '#00C853' }}
            />
          </View>
        </View>

        {/* Emergency Breakdown Button */}
        <View style={styles.emergencyRow}>
          <TouchableOpacity
            style={[styles.breakdownBtn, { flex: 1, marginBottom: 0 }]}
            onPress={() => setBreakdownModalOpen(true)}
            activeOpacity={0.85}
          >
            <Text style={{ fontSize: 18, marginRight: 6 }}>🚨</Text>
            <Text style={styles.breakdownText}>REPORT BREAKDOWN</Text>
          </TouchableOpacity>
        </View>

        {/* Assigned Route Stops */}
        <View style={styles.stopsCard}>
          <Text style={styles.cardHeader}>Designated Route Stops</Text>
          {driverStops.map((stop, idx) => (
            <View key={stop.id} style={styles.stopItem}>
              <Text style={styles.stopNum}>{stop.stop_order}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.stopName}>{stop.stop_name}</Text>
                <Text style={styles.stopDetail}>
                  {idx === 0
                    ? 'Starting Depot'
                    : idx === driverStops.length - 1
                    ? 'Destination'
                    : `Route Stop #${stop.stop_order}`}{' '}
                  • +{stop.eta_from_start_mins} mins
                </Text>
              </View>
            </View>
          ))}
        </View>
          </>
        )}
      </ScrollView>

      {/* Breakdown Modal */}
      <BreakdownModal
        visible={breakdownModalOpen}
        busNumber={busNumber}
        onClose={() => setBreakdownModalOpen(false)}
        onSubmit={handleBreakdownSubmit}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA'
  },
  scrollContent: {
    padding: 14,
    paddingBottom: 40
  },
  busBanner: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
    elevation: 1
  },
  busTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  busPuck: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.dangerLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10
  },
  busTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  busPlate: {
    fontSize: 16,
    fontWeight: '900',
    color: COLORS.primary
  },
  routeText: {
    fontSize: 12,
    color: COLORS.text,
    marginTop: 8,
    fontWeight: '600'
  },
  kmCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    marginBottom: 12,
    elevation: 2
  },
  kmHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  kmTitle: {
    fontSize: 11,
    fontWeight: '900',
    color: COLORS.primary,
    letterSpacing: 0.6
  },
  kmSub: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2
  },
  resetKmBtn: {
    backgroundColor: COLORS.dangerLight,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6
  },
  resetKmText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary
  },
  kmStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFF8F8',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 8
  },
  kmStatBox: {
    flex: 1,
    alignItems: 'center'
  },
  kmBigValue: {
    fontSize: 22,
    fontWeight: '900',
    color: COLORS.primary
  },
  kmMediumValue: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.text
  },
  kmUnit: {
    fontSize: 9,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginTop: 2,
    letterSpacing: 0.4
  },
  kmDivider: {
    width: 1,
    height: 28,
    backgroundColor: COLORS.border
  },
  controlCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12
  },
  cardHeader: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 8
  },
  livePhoneGpsBadge: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.primary,
    backgroundColor: COLORS.dangerLight,
    marginBottom: 6
  },
  livePhoneGpsBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.primary
  },
  gpsStatusNote: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginBottom: 12,
    fontStyle: 'italic'
  },
  startTripBtn: {
    backgroundColor: '#00C853',
    borderRadius: 10,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 2
  },
  startTripBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5
  },
  endTripBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 2
  },
  endTripBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5
  },
  btnIcon: {
    fontSize: 18,
    marginRight: 8
  },
  gpsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight
  },
  gpsTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text
  },
  gpsSub: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 2
  },
  breakdownBtn: {
    backgroundColor: '#D32F2F',
    borderRadius: 10,
    paddingVertical: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
    elevation: 2
  },
  breakdownText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.5
  },
  stopsCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  stopItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight
  },
  stopNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.dangerLight,
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 24,
    marginRight: 10
  },
  stopName: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text
  },
  stopDetail: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 1
  },
  tabScroll: {
    flexGrow: 0,
    flexShrink: 0,
    backgroundColor: COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight
  },
  tabBar: {
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 6,
    alignItems: 'center'
  },
  tabItem: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: '#F5F5F5'
  },
  tabItemActive: { backgroundColor: COLORS.primary },
  tabItemText: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  tabItemTextActive: { color: COLORS.white },
  busMetaText: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 4
  },
  emergencyRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12
  },
  sosSideBtn: {
    flex: 0.6,
    backgroundColor: '#263238',
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 12
  },
  sectionHeading: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: 8
  },
  emptyBox: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  emptyText: { fontSize: 12, color: COLORS.textMuted },
  bdCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8
  },
  bdDesc: { fontSize: 12, color: COLORS.text, marginTop: 6 },
  bdNote: { fontSize: 11, color: COLORS.success, fontWeight: '700', marginTop: 4 },
  bdMeta: { fontSize: 10, color: COLORS.textMuted, marginTop: 4 },
  rosterSearchInput: {
    backgroundColor: '#F8F9FA',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    marginBottom: 10
  },
  tableWrap: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    overflow: 'hidden',
    marginTop: 4
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
    paddingVertical: 8,
    paddingHorizontal: 10
  },
  tableHeaderCell: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800'
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight
  },
  tableRowAlt: {
    backgroundColor: '#FFF8F8'
  },
  tableCellName: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text
  },
  tableCellPhone: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary
  },
  tableEmptyRow: {
    padding: 14,
    alignItems: 'center'
  }
});
