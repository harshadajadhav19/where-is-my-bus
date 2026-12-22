import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  TextInput,
  ActivityIndicator,
  Platform,
  PermissionsAndroid,
  NativeEventEmitter,
  NativeModules
} from 'react-native';
import { COLORS } from '../theme/colors';
import { Header } from '../components/Header';
import { StatusBadge } from '../components/StatusBadge';
import { LiveMap, DeviceGpsReading } from '../components/LiveMap';
import { BreakdownModal } from '../components/BreakdownModal';
import { ComplaintsSection } from '../components/ComplaintsSection';
import { AnnouncementsSection } from '../components/AnnouncementsSection';
import { api } from '../services/api';
import { haversineKm } from '../utils/geo';
import {
  BreakdownReport,
  CoordinatorPermissions,
  FeeReceipt
} from '../types';

interface CoordinatorScreenProps {
  onLogout: () => void;
}

interface StudentRosterItem {
  id: number;
  name: string;
  student_phone: string;
  parent_phone: string;
  pickup_point: string;
  drop_location: string;
  fee_status: string;
}

type CoordTab =
  | 'OVERVIEW'
  | 'SORTED'
  | 'RECEIPTS'
  | 'APPROVALS'
  | 'COMPLAINTS'
  | 'BREAKDOWNS'
  | 'NOTICES';

export const CoordinatorScreen: React.FC<CoordinatorScreenProps> = ({ onLogout }) => {
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<CoordTab>('OVERVIEW');
  const [dash, setDash] = useState<any>(null);
  const [canControlTrip, setCanControlTrip] = useState(false);
  const [substituteTripActive, setSubstituteTripActive] = useState(false);

  const [breakdownModalOpen, setBreakdownModalOpen] = useState(false);
  const [coordGpsNote, setCoordGpsNote] = useState<string>('');

  const coordCoordsRef = useRef<{ latitude: number; longitude: number; speedKmh: number }>({
    latitude: 0,
    longitude: 0,
    speedKmh: 0
  });
  const lastCoordBroadcastRef = useRef<{ latitude: number; longitude: number }>({
    latitude: 0,
    longitude: 0
  });
  const coordWeakFixRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  const hasRealDeviceGpsRef = useRef<boolean>(false);
  const lastPostTimeRef = useRef<number>(0);

  const requestLocationPermission = useCallback(async (): Promise<boolean> => {
    if (Platform.OS !== 'android') return true;
    try {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
          title: 'Live GPS Location Permission',
          message:
            'Where Is My Bus needs GPS access when Coordinator takes over a substitute trip.',
          buttonPositive: 'Allow GPS',
          buttonNegative: 'Deny'
        }
      );
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      return false;
    }
  }, []);

  // Roster search & sort
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterSortAsc, setRosterSortAsc] = useState(true);
  const [staffSearch, setStaffSearch] = useState('');
  const [staffSortAsc, setStaffSortAsc] = useState(true);

  // Receipt & Approval status filter
  const [receiptFilter, setReceiptFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [rejectReason, setRejectReason] = useState('Invalid or unreadable fee receipt.');
  const [rejectingReceiptId, setRejectingReceiptId] = useState<number | null>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await api.getCoordinatorDashboard();
      if (res?.data) {
        setDash(res.data);
        setCanControlTrip(Boolean(res.data.canControlTrip ?? res.data.permissions?.can_control_trip));
        setSubstituteTripActive(
          Boolean(res.data.activeTrip && res.data.activeTrip.status === 'ACTIVE')
        );
      }
    } catch {
      // Keep last known state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
    const pollInterval = setInterval(() => {
      loadDashboard();
    }, 2000);
    return () => clearInterval(pollInterval);
  }, [loadDashboard]);

  const handleDeviceGps = useCallback(
    (reading: DeviceGpsReading) => {
      if (reading.latitude === 0 && reading.longitude === 0) return;
      hasRealDeviceGpsRef.current = true;
      coordCoordsRef.current = {
        latitude: reading.latitude,
        longitude: reading.longitude,
        speedKmh: reading.speedKmh
      };

      const isCoordController =
        substituteTripActive &&
        canControlTrip &&
        dash?.activeTrip?.controller_role === 'COORDINATOR';

      if (!isCoordController) return;

      const prev = lastCoordBroadcastRef.current;
      const hasPrev = prev.latitude !== 0 || prev.longitude !== 0;
      const deltaMeters = hasPrev
        ? haversineKm(prev.latitude, prev.longitude, reading.latitude, reading.longitude) * 1000
        : 0;
      const now = Date.now();

      if (hasPrev && deltaMeters >= 5000) return;

      if (reading.accuracy > 55) {
        let weakConfirmed = false;
        if (
          reading.accuracy <= 75 &&
          hasPrev &&
          deltaMeters >= 8 &&
          reading.speedKmh >= 2.5 &&
          reading.speedKmh <= 120
        ) {
          const prevWeak = coordWeakFixRef.current;
          if (prevWeak && now - prevWeak.ts <= 15000) {
            const stepMeters =
              haversineKm(prevWeak.lat, prevWeak.lng, reading.latitude, reading.longitude) * 1000;
            if (stepMeters >= 2 && stepMeters <= 60) {
              weakConfirmed = true;
            }
          }
          coordWeakFixRef.current = { lat: reading.latitude, lng: reading.longitude, ts: now };
        } else {
          coordWeakFixRef.current = null;
        }
        if (!weakConfirmed) {
          setCoordGpsNote(`Low GPS accuracy (±${Math.round(reading.accuracy)}m) — holding position`);
          return;
        }
      } else {
        coordWeakFixRef.current = null;
      }

      const isGenuineMove = !hasPrev || deltaMeters >= 2 || reading.speedKmh >= 1.2;
      if (isGenuineMove) {
        if (!hasPrev || deltaMeters >= 2) {
          lastCoordBroadcastRef.current = { latitude: reading.latitude, longitude: reading.longitude };
        }
        if (now - lastPostTimeRef.current >= 1000) {
          lastPostTimeRef.current = now;
          const cleanSpeed = reading.speedKmh >= 1.2 ? Math.round(reading.speedKmh) : 0;
          api
            .postLocation(dash?.activeTrip?.id, reading.latitude, reading.longitude, cleanSpeed)
            .then(() => {
              setCoordGpsNote(`Coordinator GPS active (±${reading.accuracy.toFixed(1)}m) • Synced`);
            })
            .catch((err: any) => {
              setCoordGpsNote(err?.message || 'GPS sync failed — retrying...');
            });
        }
      } else if (now - lastPostTimeRef.current >= 10000) {
        lastPostTimeRef.current = now;
        api
          .postLocation(dash?.activeTrip?.id, prev.latitude, prev.longitude, 0)
          .then(() => {
            setCoordGpsNote(`Coordinator GPS stationary (±${reading.accuracy.toFixed(1)}m)`);
          })
          .catch((err: any) => {
            setCoordGpsNote(err?.message || 'GPS heartbeat failed — retrying...');
          });
      }
    },
    [substituteTripActive, canControlTrip, dash?.activeTrip?.id, dash?.activeTrip?.controller_role]
  );

  const handleDeviceGpsRef = useRef(handleDeviceGps);
  handleDeviceGpsRef.current = handleDeviceGps;

  useEffect(() => {
    if (Platform.OS !== 'android' || !canControlTrip) return;
    const gpsMod = NativeModules.GpsLocationModule;
    if (!gpsMod) return;

    let cancelled = false;
    const emitter = new NativeEventEmitter(gpsMod);
    const updateSub = emitter.addListener('GpsLocationUpdate', (reading: any) => {
      if (!cancelled && reading?.latitude != null && reading?.longitude != null) {
        handleDeviceGpsRef.current(reading as DeviceGpsReading);
      }
    });

    (async () => {
      const allowed = await requestLocationPermission();
      if (!cancelled && allowed) {
        gpsMod.startWatching().catch(() => {});
      }
    })();

    return () => {
      cancelled = true;
      updateSub.remove();
      gpsMod.stopWatching();
    };
  }, [canControlTrip, requestLocationPermission]);

  const permissions: CoordinatorPermissions | null = dash?.permissions || null;
  const approvedStudents: StudentRosterItem[] = useMemo(() => {
    const raw: StudentRosterItem[] = Array.isArray(dash?.students) ? dash.students : [];
    const q = rosterSearch.trim().toLowerCase();
    const filtered = q
      ? raw.filter(
          s =>
            s.name.toLowerCase().includes(q) ||
            s.pickup_point.toLowerCase().includes(q) ||
            s.student_phone.includes(q)
        )
      : raw;
    return [...filtered].sort((a, b) =>
      rosterSortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)
    );
  }, [dash?.students, rosterSearch, rosterSortAsc]);

  const sortedStaff = useMemo(() => {
    const raw: any[] = Array.isArray(dash?.staff) ? dash.staff : [];
    const q = staffSearch.trim().toLowerCase();
    const filtered = q
      ? raw.filter(
          st =>
            String(st.full_name || '').toLowerCase().includes(q) ||
            String(st.phone || '').toLowerCase().includes(q) ||
            String(st.designation || '').toLowerCase().includes(q) ||
            String(st.pickup_point || '').toLowerCase().includes(q)
        )
      : raw;
    return [...filtered].sort((a, b) =>
      staffSortAsc
        ? String(a.full_name || '').localeCompare(String(b.full_name || ''))
        : String(b.full_name || '').localeCompare(String(a.full_name || ''))
    );
  }, [dash?.staff, staffSearch, staffSortAsc]);

  const bus = dash?.bus;
  const busNumber = bus?.bus_number || 'Unassigned';
  const routeName = dash?.route?.route_name || 'Unassigned Route';
  const driverName = bus?.driver_name || 'Unassigned';
  const driverPhone = bus?.driver_phone || '';
  const coordName = dash?.coordinator?.full_name || dash?.coordinator?.name || 'Coordinator';
  const coordDept = dash?.coordinator?.department || 'Transport Operations';

  const feeReceipts: FeeReceipt[] = dash?.feeReceipts || [];
  const filteredReceipts = feeReceipts.filter(r =>
    receiptFilter === 'ALL' ? true : r.status === receiptFilter
  );

  const approvalReceipts: FeeReceipt[] = dash?.approvalReceipts || [];
  const approvalStaff: any[] = dash?.approvalStaff || [];
  const breakdowns: BreakdownReport[] = dash?.breakdowns || [];
  const busStats = dash?.busStats;

  const handleSubstituteStartTrip = async () => {
    if (!canControlTrip) {
      Alert.alert(
        'Action Denied by Server',
        'Trip control permission has not been granted to you by Campus Transport Admin.'
      );
      return;
    }
    Alert.alert(
      'Start Substitute Trip',
      'The regular driver is absent. Broadcast real-time GPS from your phone to students & parents?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Start Substitute Trip',
          onPress: async () => {
            try {
              const allowed = await requestLocationPermission();
              if (!allowed) {
                Alert.alert('Permission Required', 'Please allow GPS permission to broadcast live location.');
                return;
              }
              if (!hasRealDeviceGpsRef.current) {
                Alert.alert(
                  'Waiting for Phone GPS',
                  'Actual mobile GPS coordinates have not been acquired yet. Please ensure Location/GPS is enabled on your phone and try again.'
                );
                return;
              }
              await api.startTrip(
                bus?.id || 1,
                coordCoordsRef.current.latitude,
                coordCoordsRef.current.longitude
              );
              setSubstituteTripActive(true);
              loadDashboard();
              Alert.alert('Substitute Trip Started', 'Your phone is now broadcasting live GPS.');
            } catch (err: any) {
              Alert.alert('Denied', err?.message || 'Could not start trip.');
            }
          }
        }
      ]
    );
  };

  const handleSubstituteEndTrip = async () => {
    setCoordGpsNote('Pending server sync: Ending substitute trip...');
    try {
      await api.endTrip(dash?.activeTrip?.id);
    } catch (err: any) {
      setCoordGpsNote('Substitute Trip End failed — please retry.');
      Alert.alert(
        'Trip End Sync Pending',
        err?.message || 'Could not confirm Trip End with server. Please retry.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Retry End Trip', onPress: () => handleSubstituteEndTrip() }
        ]
      );
      return;
    }
    setSubstituteTripActive(false);
    lastCoordBroadcastRef.current = { latitude: 0, longitude: 0 };
    setCoordGpsNote('');
    loadDashboard();
    Alert.alert('Trip Ended', 'Substitute trip duty marked as completed.');
  };

  const handleReverseSubstituteTrip = async () => {
    try {
      const res = await api.reverseTrip(dash?.activeTrip?.id);
      await loadDashboard();
      Alert.alert('Trip Reversed 🔄', res?.message || 'Route direction & ETA updated.');
    } catch (err: any) {
      Alert.alert('Reverse Failed', err?.message || 'Could not reverse trip.');
    }
  };

  const handleBreakdownSubmit = async (desc: string) => {
    try {
      await api.reportBreakdown(bus?.id || 1, desc, dash?.activeTrip?.current_lat, dash?.activeTrip?.current_lng);
      await loadDashboard();
      Alert.alert('Breakdown Reported', 'Transport Admin has been alerted.');
    } catch (err: any) {
      Alert.alert('Permission Error', err?.message || 'Could not report breakdown.');
    }
  };

  const handleUpdateBreakdown = async (id: number, status: 'IN_PROGRESS' | 'RESOLVED') => {
    try {
      await api.updateBreakdownStatus(id, status);
      await loadDashboard();
    } catch (err: any) {
      Alert.alert('Permission Error', err?.message || 'Could not update breakdown.');
    }
  };

  const handleReviewReceipt = async (id: number, decision: 'APPROVED' | 'REJECTED', reason?: string) => {
    try {
      await api.reviewCoordinatorReceipt(id, decision, reason);
      setRejectingReceiptId(null);
      await loadDashboard();
      Alert.alert('Success', `Receipt marked as ${decision}.`);
    } catch (err: any) {
      Alert.alert('Permission Denied', err?.message || 'Could not review receipt.');
    }
  };

  const handleReviewStaff = async (id: number, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await api.reviewCoordinatorStaff(id, decision);
      await loadDashboard();
      Alert.alert('Success', `Staff request marked as ${decision}.`);
    } catch (err: any) {
      Alert.alert('Permission Denied', err?.message || 'Could not review staff request.');
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Header
        title="Bus Coordinator"
        subtitle={coordName}
        role="COORDINATOR"
        onLogoutPress={onLogout}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabScroll} contentContainerStyle={styles.tabBar}>
        {(
          [
            { key: 'OVERVIEW', label: '🚌 Overview' },
            { key: 'SORTED', label: '✅ Approval' },
            { key: 'RECEIPTS', label: '💳 Fee Receipts' },
            { key: 'APPROVALS', label: '🛡️ Staff Approvals' },
            { key: 'COMPLAINTS', label: '📝 Complaints' },
            { key: 'BREAKDOWNS', label: `🚨 Breakdowns (${breakdowns.length})` },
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
        {activeTab === 'OVERVIEW' && (
          <>
            <Text style={styles.sectionTitle}>Overview</Text>
            {/* Assigned Bus Info & Seat Stats */}
            <View style={styles.busCard}>
              <View style={styles.busTop}>
                <View>
                  <Text style={styles.busTitle}>Assigned College Bus</Text>
                  <Text style={styles.busPlate}>{busNumber}</Text>
                </View>
                <StatusBadge status={substituteTripActive ? 'ACTIVE' : 'COMPLETED'} />
              </View>
              <Text style={styles.routeText}>Route: {routeName}</Text>
              <Text style={styles.driverText}>
                Assigned Driver: {driverName} {driverPhone ? `(${driverPhone})` : ''}
              </Text>

              {busStats && (
                <View style={styles.seatRow}>
                  <View style={styles.seatBox}>
                    <Text style={styles.seatVal}>
                      {busStats.approvedStudents}/{busStats.studentSeats}
                    </Text>
                    <Text style={styles.seatLabel}>Student Seats</Text>
                  </View>
                  <View style={styles.seatBox}>
                    <Text style={styles.seatVal}>
                      {busStats.approvedStaff}/{busStats.staffSeats}
                    </Text>
                    <Text style={styles.seatLabel}>Staff Seats</Text>
                  </View>
                  <View style={styles.seatBox}>
                    <Text style={styles.seatVal}>{busStats.totalCapacity}</Text>
                    <Text style={styles.seatLabel}>Bus Capacity</Text>
                  </View>
                </View>
              )}
            </View>

            {/* Quick Breakdown Action */}
            <View style={styles.quickActionRow}>
              <TouchableOpacity
                style={styles.quickBtn}
                onPress={() => setBreakdownModalOpen(true)}
              >
                <Text style={styles.quickBtnText}>🚨 Report Breakdown</Text>
              </TouchableOpacity>
            </View>

            {/* Live Bus Location Map */}
            <LiveMap
              busNumber={busNumber}
              routeName={routeName}
              stops={dash?.route?.stops || []}
              activeTrip={dash?.activeTrip || null}
              trailPoints={dash?.trailPoints || []}
              traveledKm={dash?.traveledKm ?? 0}
              enableDeviceGps={canControlTrip}
              showMapWhenInactive
              onDeviceGps={handleDeviceGps}
              onRefresh={loadDashboard}
            />

            {/* Substitute Trip Duty */}
            <View style={styles.substituteCard}>
              <View style={styles.permRow}>
                <Text style={styles.cardHeader}>Substitute Trip Control</Text>
                <StatusBadge
                  status={canControlTrip ? 'APPROVED' : 'REJECTED'}
                  label={canControlTrip ? 'Admin Permitted' : 'Permission Required'}
                />
              </View>

              <Text style={styles.substituteDesc}>
                Authorized coordinators can start trips and broadcast mobile GPS only when explicitly enabled by Admin.
              </Text>
              {coordGpsNote ? (
                <Text style={[styles.substituteDesc, { color: COLORS.primary, fontWeight: '700' }]}>
                  {coordGpsNote}
                </Text>
              ) : null}

              {substituteTripActive ? (
                <View style={{ gap: 8 }}>
                  {canControlTrip && (
                    <TouchableOpacity
                      style={[styles.startBtn, { backgroundColor: '#1976D2' }]}
                      onPress={handleReverseSubstituteTrip}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.btnText}>🔄 REVERSE TRIP DIRECTION</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.endBtn}
                    onPress={handleSubstituteEndTrip}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.btnText}>⏹️ END ACTIVE TRIP</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={[styles.startBtn, !canControlTrip && styles.btnDisabled]}
                  onPress={handleSubstituteStartTrip}
                  disabled={!canControlTrip}
                  activeOpacity={0.85}
                >
                  <Text style={styles.btnText}>▶️ START SUBSTITUTE TRIP (DRIVER ABSENT)</Text>
                </TouchableOpacity>
              )}
            </View>
          </>
        )}

        {activeTab === 'SORTED' && (
          <View>
            <View style={styles.rosterCard}>
              <View style={styles.rosterHeader}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.cardHeader}>
                    Sorted Student & Staff List ({approvedStudents.length + sortedStaff.length})
                  </Text>
                  <Text style={styles.rosterSub}>{busNumber} • Name & Phone Table</Text>
                </View>
                <TouchableOpacity
                  style={styles.sortBtn}
                  onPress={() => {
                    setRosterSortAsc(v => !v);
                    setStaffSortAsc(v => !v);
                  }}
                >
                  <Text style={styles.sortBtnText}>{rosterSortAsc ? 'A → Z' : 'Z → A'}</Text>
                </TouchableOpacity>
              </View>

              <TextInput
                style={styles.searchInput}
                placeholder="Search student or staff name, phone, or stop..."
                value={rosterSearch}
                onChangeText={val => {
                  setRosterSearch(val);
                  setStaffSearch(val);
                }}
              />

              <Text style={[styles.rosterSub, { fontWeight: '800', color: COLORS.primary, marginBottom: 6 }]}>
                Approved Students ({approvedStudents.length})
              </Text>
              <View style={styles.tableWrap}>
                <View style={styles.tableHeaderRow}>
                  <Text style={[styles.tableHeaderCell, { flex: 1.4 }]}>Name</Text>
                  <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: 'right' }]}>Phone No.</Text>
                </View>
                {approvedStudents.length === 0 ? (
                  <View style={styles.tableEmptyRow}>
                    <Text style={styles.emptyText}>No approved students assigned to {busNumber}.</Text>
                  </View>
                ) : (
                  approvedStudents.map((student, idx) => (
                    <View
                      key={`srt-stu-${student.id}`}
                      style={[styles.tableRow, idx % 2 === 1 && styles.tableRowAlt]}
                    >
                      <Text style={[styles.tableCellName, { flex: 1.4 }]} numberOfLines={1}>
                        {student.name}
                      </Text>
                      <Text style={[styles.tableCellPhone, { flex: 1, textAlign: 'right' }]}>
                        {student.student_phone}
                      </Text>
                    </View>
                  ))
                )}
              </View>

              <Text style={[styles.rosterSub, { fontWeight: '800', color: COLORS.primary, marginTop: 14, marginBottom: 6 }]}>
                Assigned Staff ({sortedStaff.length})
              </Text>
              <View style={styles.tableWrap}>
                <View style={styles.tableHeaderRow}>
                  <Text style={[styles.tableHeaderCell, { flex: 1.4 }]}>Name</Text>
                  <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: 'right' }]}>Phone No.</Text>
                </View>
                {sortedStaff.length === 0 ? (
                  <View style={styles.tableEmptyRow}>
                    <Text style={styles.emptyText}>No staff assigned to {busNumber}.</Text>
                  </View>
                ) : (
                  sortedStaff.map((st: any, idx: number) => (
                    <View
                      key={`srt-st-${st.id}`}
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
            </View>
          </View>
        )}

        {activeTab === 'RECEIPTS' && (
          <View>
            <Text style={styles.sectionTitle}>Admin-Approved Fee Receipts ({busNumber})</Text>
            <Text style={styles.rosterSub}>
              Showing only fee receipts approved by Admin (sorted A → Z).
            </Text>
            {feeReceipts.length === 0 ? (
              <View style={[styles.lockedCard, { marginTop: 8 }]}>
                <Text style={styles.emptyText}>No Admin-approved fee receipts found for {busNumber}.</Text>
              </View>
            ) : (
              [...feeReceipts]
                .filter(r => r.status === 'APPROVED')
                .sort((a, b) =>
                  String(a.student_name || '').localeCompare(String(b.student_name || ''))
                )
                .map(r => (
                  <View key={r.id} style={[styles.infoCard, { marginTop: 8 }]}>
                    <View style={styles.busTop}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.studentName}>{r.student_name}</Text>
                        <Text style={styles.driverText}>
                          Receipt #{r.receipt_number || r.id} • {r.student_phone}
                        </Text>
                      </View>
                      <StatusBadge status={r.status} />
                    </View>
                    <View style={styles.receiptBox}>
                      <Text style={styles.receiptLine}>Amount: ₹{Number(r.amount).toLocaleString()}</Text>
                      <Text style={styles.receiptLine}>Term: {r.term_semester}</Text>
                      <Text style={styles.receiptLine}>File: {r.receipt_original_name}</Text>
                      <Text style={styles.receiptLine}>Bus: {r.bus_number}</Text>
                      <Text style={styles.receiptLine}>
                        Approved: {r.reviewed_at ? new Date(r.reviewed_at).toLocaleDateString() : 'Verified'}
                      </Text>
                    </View>
                  </View>
                ))
            )}
          </View>
        )}

        {activeTab === 'APPROVALS' && (
          <View>
            <Text style={styles.sectionTitle}>Coordinator Approvals ({busNumber})</Text>
            {!permissions?.can_manage_approvals ? (
              <View style={styles.lockedCard}>
                <Text style={{ fontSize: 28, marginBottom: 6 }}>🔒</Text>
                <Text style={styles.lockedTitle}>Approval Permission Not Granted</Text>
                <Text style={styles.lockedDesc}>
                  Only Admin or a Coordinator explicitly permitted by Admin can approve or reject pending requests.
                </Text>
              </View>
            ) : (
              <>
                <Text style={styles.subHeading}>
                  Fee Receipt approvals are managed exclusively by Admin.
                </Text>

                <Text style={[styles.subHeading, { marginTop: 12 }]}>
                  Staff Transport Requests ({approvalStaff.length})
                </Text>
                {approvalStaff.length === 0 ? (
                  <Text style={styles.emptyText}>No staff transport requests for {busNumber}.</Text>
                ) : (
                  approvalStaff.map(st => (
                    <View key={st.id} style={styles.infoCard}>
                      <View style={styles.busTop}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.studentName}>{st.full_name}</Text>
                          <Text style={styles.driverText}>{st.pickup_point} • {st.phone}</Text>
                        </View>
                        <StatusBadge status={st.transport_status} />
                      </View>
                      {st.transport_status === 'PENDING' && (
                        <View style={styles.phoneRow}>
                          <TouchableOpacity
                            style={styles.approveBtn}
                            onPress={() => handleReviewStaff(st.id, 'APPROVED')}
                          >
                            <Text style={styles.actionBtnText}>✓ Approve</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.rejectBtn}
                            onPress={() => handleReviewStaff(st.id, 'REJECTED')}
                          >
                            <Text style={styles.actionBtnText}>✕ Reject</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  ))
                )}
              </>
            )}
          </View>
        )}

        {activeTab === 'COMPLAINTS' && (
          <ComplaintsSection busId={bus?.id || null} title="Bus Complaints" />
        )}

        {activeTab === 'BREAKDOWNS' && (
          <View>
            <View style={styles.rosterHeader}>
              <Text style={styles.sectionTitle}>Breakdowns ({busNumber})</Text>
              {permissions?.can_manage_breakdowns && (
                <TouchableOpacity
                  style={styles.addSmallBtn}
                  onPress={() => setBreakdownModalOpen(true)}
                >
                  <Text style={styles.addSmallBtnText}>+ Report</Text>
                </TouchableOpacity>
              )}
            </View>
            {breakdowns.length === 0 ? (
              <View style={styles.lockedCard}>
                <Text style={styles.emptyText}>No breakdowns reported for {busNumber}.</Text>
              </View>
            ) : (
              breakdowns.map(b => (
                <View key={b.id} style={styles.infoCard}>
                  <View style={styles.busTop}>
                    <Text style={styles.busPlate}>🚨 {b.bus_number}</Text>
                    <StatusBadge status={b.status} />
                  </View>
                  <Text style={styles.substituteDesc}>{b.description}</Text>
                  <Text style={styles.driverText}>
                    Driver: {b.driver_name} • {new Date(b.reported_at).toLocaleString()}
                  </Text>
                  {permissions?.can_manage_breakdowns && b.status !== 'RESOLVED' && (
                    <View style={styles.phoneRow}>
                      {b.status === 'REPORTED' && (
                        <TouchableOpacity
                          style={styles.progressBtn}
                          onPress={() => handleUpdateBreakdown(b.id, 'IN_PROGRESS')}
                        >
                          <Text style={styles.progressBtnText}>Mark In Progress</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.approveBtn}
                        onPress={() => handleUpdateBreakdown(b.id, 'RESOLVED')}
                      >
                        <Text style={styles.actionBtnText}>✓ Resolve</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        )}

        {activeTab === 'NOTICES' && (
          <AnnouncementsSection
            defaultBusId={bus?.id || null}
            isCoordinator
            title="Bus Announcements"
          />
        )}
      </ScrollView>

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
  container: { flex: 1, backgroundColor: '#F8F9FA' },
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
    paddingHorizontal: 11,
    borderRadius: 8,
    backgroundColor: '#F5F5F5'
  },
  tabItemActive: { backgroundColor: COLORS.primary },
  tabItemText: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  tabItemTextActive: { color: COLORS.white },
  scrollContent: { padding: 14, paddingBottom: 40 },
  busCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
    elevation: 1
  },
  busTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  busTitle: { fontSize: 11, color: COLORS.textMuted, fontWeight: '700' },
  busPlate: { fontSize: 16, fontWeight: '900', color: COLORS.primary },
  routeText: { fontSize: 12, color: COLORS.text, fontWeight: '600', marginTop: 6 },
  driverText: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  seatRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight
  },
  seatBox: {
    flex: 1,
    backgroundColor: '#FAFAFA',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center'
  },
  seatVal: { fontSize: 14, fontWeight: '900', color: COLORS.primary },
  seatLabel: { fontSize: 10, color: COLORS.textMuted, fontWeight: '600' },
  quickActionRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  quickBtn: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border
  },
  quickBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.text },
  substituteCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12
  },
  permRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardHeader: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  substituteDesc: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16, marginVertical: 8 },
  startBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    elevation: 2
  },
  endBtn: {
    backgroundColor: '#263238',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    elevation: 2
  },
  btnDisabled: { backgroundColor: COLORS.disabled },
  btnText: { color: COLORS.white, fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
  deniedNote: { fontSize: 10, color: COLORS.primary, fontWeight: '600', marginTop: 8 },
  rosterCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  rosterHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8
  },
  rosterSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  sortBtn: {
    backgroundColor: COLORS.dangerLight,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6
  },
  sortBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  searchInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 9,
    fontSize: 12,
    backgroundColor: COLORS.card,
    marginBottom: 10
  },
  studentItem: {
    backgroundColor: '#FAFAFA',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  studentTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4
  },
  studentName: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  studentMetaRow: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 2 },
  metaLabel: { fontSize: 11, color: COLORS.textMuted },
  metaVal: { fontSize: 11, fontWeight: '600', color: COLORS.text },
  phoneRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  phoneChip: {
    backgroundColor: COLORS.dangerLight,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6
  },
  phoneChipText: { fontSize: 10, fontWeight: '700', color: COLORS.primary },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text, marginBottom: 10 },
  subHeading: { fontSize: 13, fontWeight: '800', color: COLORS.primary, marginBottom: 6 },
  lockedCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border
  },
  lockedTitle: { fontSize: 14, fontWeight: '800', color: COLORS.primary },
  lockedDesc: { fontSize: 11, color: COLORS.textMuted, textAlign: 'center', marginTop: 4 },
  emptyText: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', paddingVertical: 12 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  filterChip: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white
  },
  filterChipActive: { backgroundColor: COLORS.dangerLight, borderColor: COLORS.primary },
  filterText: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted },
  filterTextActive: { color: COLORS.primary },
  infoCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8
  },
  receiptBox: {
    backgroundColor: '#FAFAFA',
    borderRadius: 8,
    padding: 8,
    marginTop: 8
  },
  receiptLine: { fontSize: 11, color: COLORS.text, marginVertical: 1 },
  approveBtn: {
    flex: 1,
    backgroundColor: COLORS.success,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center'
  },
  rejectBtn: {
    flex: 1,
    backgroundColor: COLORS.danger,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center'
  },
  progressBtn: {
    flex: 1,
    backgroundColor: COLORS.warningLight,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center'
  },
  progressBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.warning },
  actionBtnText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  cancelSmallBtn: {
    flex: 0.7,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center'
  },
  cancelSmallText: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  addSmallBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6
  },
  addSmallBtnText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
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
