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
import { getDirectionalStops, TripDirection } from '../constants/transport';

interface DriverScreenProps {
  onLogout: () => void;
}

type GpsSourceMode = 'DEVICE' | 'SIMULATION';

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
const MIN_MOVEMENT_KM = 0.005; // 5m threshold to filter stationary GPS drift

export const DriverScreen: React.FC<DriverScreenProps> = ({ onLogout }) => {
  const [tripActive, setTripActive] = useState(false);
  const [gpsSharing, setGpsSharing] = useState(true);
  const [gpsSource, setGpsSource] = useState<GpsSourceMode>('DEVICE');
  const [gpsStatusNote, setGpsStatusNote] = useState<string>('Waiting for device GPS fix...');
  const [breakdownModalOpen, setBreakdownModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'COCKPIT' | 'SORTED' | 'BREAKDOWNS' | 'COMPLAINTS' | 'NOTICES'>('COCKPIT');
  const [tripDirection, setTripDirection] = useState<TripDirection>('TO_COLLEGE');
  const [breakdowns, setBreakdowns] = useState<BreakdownReport[]>([]);
  const [driverDash, setDriverDash] = useState<any>(null);
  const [activeTripId, setActiveTripId] = useState<number | undefined>(undefined);
  const [rosterAsc, setRosterAsc] = useState(true);
  const [rosterSearch, setRosterSearch] = useState('');

  // Odometer / KM counter & trail state
  const [traveledKm, setTraveledKm] = useState<number>(0);
  const [trailPoints, setTrailPoints] = useState<GpsPoint[]>([
    { latitude: 16.7032, longitude: 74.2435 }
  ]);

  // Live coordinates state
  const [coords, setCoords] = useState({
    latitude: 16.7032,
    longitude: 74.2435,
    speed: 0,
    accuracy: 5.0,
    lastUpdate: 'Just now'
  });

  const simProgressRef = useRef<{ segmentIndex: number; stepRatio: number }>({
    segmentIndex: 0,
    stepRatio: 0
  });
  const lastBroadcastPosRef = useRef<GpsPoint>({
    latitude: 16.7032,
    longitude: 74.2435
  });
  const traveledKmRef = useRef<number>(0);
  const hasRealDeviceGpsRef = useRef<boolean>(false);

  const driverStops: RouteStop[] = useMemo(() => {
    if (driverDash?.route?.stops && driverDash.route.stops.length > 0) {
      if (tripActive && driverDash?.activeTrip?.direction) {
        return [...driverDash.route.stops].sort((a, b) => a.stop_order - b.stop_order);
      }
      return getDirectionalStops(driverDash.route, tripDirection);
    }
    return tripDirection === 'FROM_COLLEGE' ? [...DEFAULT_STOPS].reverse().map((s, i) => ({ ...s, stop_order: i + 1 })) : DEFAULT_STOPS;
  }, [driverDash, tripActive, tripDirection]);

  const requestLocationPermission = useCallback(async (): Promise<boolean> => {
    if (Platform.OS !== 'android') return true;
    try {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Live GPS Location Permission',
          message:
            'Where Is My Bus needs GPS access to track bus location and count kilometers traveled during your trip.',
          buttonPositive: 'Allow GPS',
          buttonNegative: 'Deny'
        }
      );
      const allowed = granted === PermissionsAndroid.RESULTS.GRANTED;
      if (!allowed) {
        setGpsStatusNote('Location permission denied — switched to Route Simulation.');
        setGpsSource('SIMULATION');
      }
      return allowed;
    } catch {
      return false;
    }
  }, []);

  const recordPositionUpdate = useCallback(
    (newLat: number, newLng: number, newSpeed: number, newAccuracy: number) => {
      if (!tripActive || !gpsSharing) return;
      const prev = lastBroadcastPosRef.current;
      const deltaKm = haversineKm(prev.latitude, prev.longitude, newLat, newLng);

      // Ignore tiny stationary GPS jitter (<5m) and unrealistic jumps (>5km in one tick)
      if (deltaKm >= MIN_MOVEMENT_KM && deltaKm < 5) {
        traveledKmRef.current = Number((traveledKmRef.current + deltaKm).toFixed(3));
        setTraveledKm(traveledKmRef.current);
        lastBroadcastPosRef.current = { latitude: newLat, longitude: newLng };
        setTrailPoints(prevTrail => {
          const next = [...prevTrail, { latitude: newLat, longitude: newLng }];
          return next.length > MAX_TRAIL_POINTS ? next.slice(next.length - MAX_TRAIL_POINTS) : next;
        });
      }

      setCoords({
        latitude: Number(newLat.toFixed(5)),
        longitude: Number(newLng.toFixed(5)),
        speed: Math.round(newSpeed),
        accuracy: Number(newAccuracy.toFixed(1)),
        lastUpdate: new Date().toLocaleTimeString()
      });

      api.postLocation(activeTripId, newLat, newLng, newSpeed, traveledKmRef.current).catch(() => {});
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
          setTripActive(res.data.activeTrip.status === 'ACTIVE');
          if (res.data.activeTrip.direction === 'FROM_COLLEGE' || res.data.activeTrip.direction === 'TO_COLLEGE') {
            setTripDirection(res.data.activeTrip.direction);
          }
          if (
            res.data.activeTrip.current_lat &&
            res.data.activeTrip.current_lng &&
            !(gpsSource === 'DEVICE' && hasRealDeviceGpsRef.current)
          ) {
            const lat = Number(res.data.activeTrip.current_lat);
            const lng = Number(res.data.activeTrip.current_lng);
            lastBroadcastPosRef.current = { latitude: lat, longitude: lng };
            setCoords(prev => ({
              ...prev,
              latitude: lat,
              longitude: lng,
              speed: res.data.activeTrip.current_speed || prev.speed,
              lastUpdate: 'Just now'
            }));
          }
        } else {
          setActiveTripId(undefined);
          setTripActive(false);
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
    requestLocationPermission();
  }, [loadDriverDashboard, loadBreakdowns, requestLocationPermission]);

  // Route-following simulation loop (active when gpsSource === 'SIMULATION')
  useEffect(() => {
    if (!tripActive || !gpsSharing || gpsSource !== 'SIMULATION' || driverStops.length < 2) {
      return;
    }

    setGpsStatusNote('Simulating live bus movement along route stops');
    const interval = setInterval(() => {
      const state = simProgressRef.current;
      let seg = state.segmentIndex;
      let ratio = state.stepRatio + 0.14;

      if (ratio >= 1) {
        seg = (seg + 1) % (driverStops.length - 1);
        ratio = 0;
        if (seg === 0) {
          // Reset loop back to starting depot without adding artificial jump km
          const startStop = driverStops[0];
          lastBroadcastPosRef.current = {
            latitude: startStop.latitude,
            longitude: startStop.longitude
          };
          setTrailPoints([{ latitude: startStop.latitude, longitude: startStop.longitude }]);
        }
      }

      simProgressRef.current = { segmentIndex: seg, stepRatio: ratio };
      const fromStop = driverStops[seg];
      const toStop = driverStops[seg + 1];
      const newLat = fromStop.latitude + (toStop.latitude - fromStop.latitude) * ratio;
      const newLng = fromStop.longitude + (toStop.longitude - fromStop.longitude) * ratio;
      const newSpeed = Math.floor(28 + Math.random() * 16);

      recordPositionUpdate(newLat, newLng, newSpeed, 4.0);
    }, 3000);

    return () => clearInterval(interval);
  }, [tripActive, gpsSharing, gpsSource, driverStops, recordPositionUpdate]);

  const handleDeviceGps = useCallback(
    (reading: DeviceGpsReading) => {
      if (gpsSource !== 'DEVICE') return;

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
          latitude: Number(reading.latitude.toFixed(5)),
          longitude: Number(reading.longitude.toFixed(5)),
          speed: Math.round(reading.speedKmh),
          accuracy: Number(reading.accuracy.toFixed(1)),
          lastUpdate: new Date().toLocaleTimeString()
        });
        return;
      }

      setGpsStatusNote(`Live GPS Connected (±${reading.accuracy}m)`);
      recordPositionUpdate(reading.latitude, reading.longitude, reading.speedKmh, reading.accuracy);
    },
    [tripActive, gpsSharing, gpsSource, recordPositionUpdate]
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
    if (Platform.OS !== 'android' || gpsSource !== 'DEVICE') return;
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
  }, [gpsSource, requestLocationPermission]);

  const routeProgress = useMemo(
    () => computeRouteProgress(coords.latitude, coords.longitude, driverStops, coords.speed),
    [coords.latitude, coords.longitude, coords.speed, driverStops]
  );

  const driverActiveTrip = tripActive
    ? {
        id: driverDash?.activeTrip?.id || 1,
        bus_id: driverDash?.bus?.id || 1,
        status: 'ACTIVE' as const,
        current_lat: coords.latitude,
        current_lng: coords.longitude,
        current_speed: coords.speed,
        last_updated: coords.lastUpdate,
        controller_role: 'DRIVER' as const
      }
    : null;

  const handleSwitchGpsSource = async (mode: GpsSourceMode) => {
    if (mode === 'DEVICE') {
      const ok = await requestLocationPermission();
      if (!ok) return;
      setGpsStatusNote('Waiting for device GPS fix...');
    }
    setGpsSource(mode);
  };

  const handleResetOdometer = () => {
    traveledKmRef.current = 0;
    setTraveledKm(0);
    lastBroadcastPosRef.current = { latitude: coords.latitude, longitude: coords.longitude };
    setTrailPoints([{ latitude: coords.latitude, longitude: coords.longitude }]);
  };

  const handleStartTrip = async () => {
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
            if (gpsSource === 'DEVICE') {
              const allowed = await requestLocationPermission();
              if (!allowed) return;
              if (!hasRealDeviceGpsRef.current) {
                Alert.alert(
                  'Waiting for Phone GPS',
                  'Actual mobile GPS coordinates have not been acquired yet. Please ensure Location/GPS is enabled on your phone and wait for a GPS fix.'
                );
                return;
              }
            }
            const busId = driverDash?.bus?.id || 1;
            const startStop = driverStops[0];
            const startLat = gpsSource === 'SIMULATION' ? startStop.latitude : coords.latitude;
            const startLng = gpsSource === 'SIMULATION' ? startStop.longitude : coords.longitude;

            simProgressRef.current = { segmentIndex: 0, stepRatio: 0 };
            lastBroadcastPosRef.current = { latitude: startLat, longitude: startLng };
            traveledKmRef.current = 0;
            setTraveledKm(0);
            setTrailPoints([{ latitude: startLat, longitude: startLng }]);
            setCoords(prev => ({
              ...prev,
              latitude: startLat,
              longitude: startLng,
              lastUpdate: new Date().toLocaleTimeString()
            }));

            try {
              const startRes = await api.startTrip(busId, startLat, startLng, tripDirection);
              const startedId = startRes?.trip?.id ?? startRes?.trip_id;
              if (startedId) setActiveTripId(startedId);
            } catch (err: any) {
              Alert.alert(
                'Trip Start Failed',
                err?.message || 'Could not start trip on server. Please check connection.'
              );
              return;
            }
            setTripActive(true);
            setGpsSharing(true);
            Alert.alert('Trip Started', 'Live GPS map and KM counter are now active.');
          }
        }
      ]
    );
  };

  const handleEndTrip = async () => {
    Alert.alert(
      'Complete Trip',
      `Total distance recorded: ${traveledKm.toFixed(2)} km. End this trip at Sanjay Ghodawat Institute Main Campus?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Trip',
          style: 'destructive',
          onPress: async () => {
            try {
              await api.endTrip(activeTripId ?? driverDash?.activeTrip?.id);
            } catch (err: any) {
              Alert.alert('End Trip Warning', err?.message || 'Could not notify server, stopping local GPS.');
            }
            setActiveTripId(undefined);
            setTripActive(false);
            setGpsSharing(false);
            traveledKmRef.current = 0;
            setTraveledKm(0);
            setTrailPoints(
              hasRealDeviceGpsRef.current ? [{ latitude: coords.latitude, longitude: coords.longitude }] : []
            );
            setDriverDash((prev: any) => (prev ? { ...prev, activeTrip: null, trailPoints: [] } : prev));
            setGpsStatusNote('Trip Completed — GPS broadcasting stopped.');
            Alert.alert(
              'Trip Ended',
              `Trip completed. Distance covered: ${traveledKm.toFixed(2)} km.`
            );
          }
        }
      ]
    );
  };

  const handleReverseTrip = async () => {
    try {
      const res = await api.reverseTrip(activeTripId ?? driverDash?.activeTrip?.id);
      const nextDir: TripDirection =
        res?.trip?.direction === 'FROM_COLLEGE' ? 'FROM_COLLEGE' : 'TO_COLLEGE';
      setTripDirection(nextDir);
      await loadDriverDashboard();
      Alert.alert(
        'Trip Reversed 🔄',
        res?.message || `Route direction & ETA updated to ${nextDir === 'FROM_COLLEGE' ? 'College → Village' : 'Village → College'}.`
      );
    } catch (err: any) {
      Alert.alert('Reverse Failed', err?.message || 'Could not reverse trip direction.');
    }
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
          enableDeviceGps={gpsSource === 'DEVICE'}
          showMapWhenInactive
          onDeviceGps={handleDeviceGps}
          onDeviceGpsError={handleDeviceGpsError}
          onRefresh={loadDriverDashboard}
        />

        {/* Big Trip Control Action Button */}
        <View style={styles.controlCard}>
          <Text style={styles.cardHeader}>Trip Operational Control</Text>
          <Text style={styles.controlSub}>
            Choose Live Phone GPS for real road tracking or Route Simulation for indoor/emulator testing.
          </Text>

          {/* GPS Source Selector */}
          <View style={styles.sourceSwitchRow}>
            <TouchableOpacity
              style={[styles.sourceBtn, gpsSource === 'DEVICE' && styles.sourceBtnActive]}
              onPress={() => handleSwitchGpsSource('DEVICE')}
            >
              <Text style={[styles.sourceBtnText, gpsSource === 'DEVICE' && styles.sourceBtnTextActive]}>
                📡 Live Phone GPS
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sourceBtn, gpsSource === 'SIMULATION' && styles.sourceBtnActive]}
              onPress={() => handleSwitchGpsSource('SIMULATION')}
            >
              <Text
                style={[styles.sourceBtnText, gpsSource === 'SIMULATION' && styles.sourceBtnTextActive]}
              >
                🛣️ Route Simulation
              </Text>
            </TouchableOpacity>
          </View>

          {/* Trip Direction (Forward vs Reverse) */}
          <View style={[styles.sourceSwitchRow, { marginTop: 6 }]}>
            <TouchableOpacity
              style={[styles.sourceBtn, tripDirection === 'TO_COLLEGE' && styles.sourceBtnActive]}
              disabled={tripActive}
              onPress={() => setTripDirection('TO_COLLEGE')}
            >
              <Text style={[styles.sourceBtnText, tripDirection === 'TO_COLLEGE' && styles.sourceBtnTextActive]}>
                ➡️ To College
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.sourceBtn, tripDirection === 'FROM_COLLEGE' && styles.sourceBtnActive]}
              disabled={tripActive}
              onPress={() => setTripDirection('FROM_COLLEGE')}
            >
              <Text
                style={[styles.sourceBtnText, tripDirection === 'FROM_COLLEGE' && styles.sourceBtnTextActive]}
              >
                🔄 Reverse (From College)
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.gpsStatusNote}>{gpsStatusNote}</Text>

          {tripActive ? (
            <View style={{ gap: 8 }}>
              <TouchableOpacity
                style={[styles.startTripBtn, { backgroundColor: '#1976D2' }]}
                onPress={handleReverseTrip}
                activeOpacity={0.85}
              >
                <Text style={styles.btnIcon}>🔄</Text>
                <Text style={styles.startTripBtnText}>
                  REVERSE TRIP ({tripDirection === 'FROM_COLLEGE' ? 'TO COLLEGE' : 'FROM COLLEGE'})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.endTripBtn}
                onPress={handleEndTrip}
                activeOpacity={0.85}
              >
                <Text style={styles.btnIcon}>⏹️</Text>
                <Text style={styles.endTripBtnText}>END TRIP (COMPLETE COMMUTE)</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={styles.startTripBtn}
              onPress={handleStartTrip}
              activeOpacity={0.85}
            >
              <Text style={styles.btnIcon}>▶️</Text>
              <Text style={styles.startTripBtnText}>START TRIP & SHARE GPS</Text>
            </TouchableOpacity>
          )}

          {/* GPS Broadcast Switch */}
          <View style={styles.gpsRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.gpsTitle}>Phone GPS Broadcasting</Text>
              <Text style={styles.gpsSub}>
                {gpsSharing
                  ? gpsSource === 'DEVICE'
                    ? 'Streaming real device GPS coordinates'
                    : 'Streaming simulated route coordinates every 3s'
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

        {/* Live GPS Telemetry Box */}
        <View style={styles.telemetryCard}>
          <View style={styles.telemetryHeader}>
            <Text style={styles.telemetryTitle}>Live Device GPS Telemetry</Text>
            <View style={[styles.dot, { backgroundColor: gpsSharing ? '#00C853' : '#9E9E9E' }]} />
          </View>

          <View style={styles.metricGrid}>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>LATITUDE</Text>
              <Text style={styles.metricVal}>{coords.latitude}° N</Text>
            </View>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>LONGITUDE</Text>
              <Text style={styles.metricVal}>{coords.longitude}° E</Text>
            </View>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>SPEED</Text>
              <Text style={styles.metricVal}>{coords.speed} km/h</Text>
            </View>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>DISTANCE COVERED</Text>
              <Text style={styles.metricVal}>{traveledKm.toFixed(2)} km</Text>
            </View>
          </View>
          <Text style={styles.telemetryTime}>
            Accuracy: ±{coords.accuracy}m • Last Update: {coords.lastUpdate}
          </Text>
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
    marginBottom: 4
  },
  controlSub: {
    fontSize: 11,
    color: COLORS.textMuted,
    lineHeight: 16,
    marginBottom: 10
  },
  sourceSwitchRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6
  },
  sourceBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8F9FA',
    alignItems: 'center'
  },
  sourceBtnActive: {
    backgroundColor: COLORS.dangerLight,
    borderColor: COLORS.primary
  },
  sourceBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  sourceBtnTextActive: {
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
  telemetryCard: {
    backgroundColor: '#263238',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12
  },
  telemetryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  telemetryTitle: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800'
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  metricItem: {
    width: '48%',
    backgroundColor: '#37474F',
    borderRadius: 6,
    padding: 8
  },
  metricLabel: {
    color: '#90A4AE',
    fontSize: 9,
    fontWeight: '700'
  },
  metricVal: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '800',
    marginTop: 2
  },
  telemetryTime: {
    color: '#B0BEC5',
    fontSize: 10,
    marginTop: 8,
    textAlign: 'right'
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
