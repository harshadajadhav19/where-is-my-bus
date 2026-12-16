import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Image,
  ActivityIndicator
} from 'react-native';
import { launchImageLibrary } from 'react-native-image-picker';
import { COLORS } from '../theme/colors';
import { Header } from '../components/Header';
import { StatusBadge } from '../components/StatusBadge';
import { LiveMap } from '../components/LiveMap';
import { ComplaintsSection } from '../components/ComplaintsSection';
import { AnnouncementsSection } from '../components/AnnouncementsSection';
import { api } from '../services/api';
import { FeeReceipt, Route } from '../types';
import { CURRENT_ACADEMIC_YEAR } from '../constants/transport';
import {
  MAX_PHOTO_SIZE_BYTES,
  MAX_PHOTO_SIZE_MB,
  formatFileSizeMb
} from '../utils/validation';

interface StudentScreenProps {
  onLogout: () => void;
}

export const StudentScreen: React.FC<StudentScreenProps> = ({ onLogout }) => {
  const [loading, setLoading] = useState(true);
  const [dash, setDash] = useState<any>(null);

  // Tabs: Track, Notices, Complaints
  const [activeTab, setActiveTab] = useState<'DASHBOARD' | 'ANNOUNCEMENTS' | 'COMPLAINTS'>('DASHBOARD');

  const loadDashboard = useCallback(async (silent = false) => {
    try {
      const res = await api.getStudentDashboard();
      setDash(res.data);
    } catch (err: any) {
      if (!silent) {
        Alert.alert('Error', err?.message || 'Could not load your details.');
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      await loadDashboard();
      setLoading(false);
    })();

    const pollInterval = setInterval(() => {
      loadDashboard(true);
    }, 4000);

    return () => clearInterval(pollInterval);
  }, [loadDashboard]);

  const feeStatus: 'PENDING' | 'APPROVED' | 'REJECTED' = dash?.profile?.fee_status || 'PENDING';
  const rejectionReason: string | null = dash?.profile?.rejection_reason || null;
  const bus = dash?.bus;
  const route: Route | null = dash?.route || null;
  const profile = dash?.profile;
  const activeTrip = dash?.activeTrip;
  const currentReceipt: FeeReceipt | null =
    Array.isArray(dash?.receipts) && dash.receipts.length > 0 ? dash.receipts[0] : null;
  const linkedParent = Array.isArray(dash?.linkedParents) ? dash.linkedParents[0] : null;

  const busFee: number = dash?.feeDetails?.bus_fee ?? route?.bus_fee ?? 14500;
  const totalFee: number = busFee;
  const academicYear: string = profile?.academic_year || CURRENT_ACADEMIC_YEAR;

  const studentPhotoUrl = api.getFileUrl(profile?.photo_url);
  const uploadedReceiptUrl = currentReceipt ? api.getFileUrl(currentReceipt.receipt_url) : null;
  const isReceiptImage = Boolean(
    currentReceipt?.receipt_original_name &&
      /\.(jpg|jpeg|png|webp)$/i.test(currentReceipt.receipt_original_name)
  );

  // Student Profile Photo upload/remove
  const handleUpdateStudentPhoto = async () => {
    try {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
        maxWidth: 1200,
        maxHeight: 1200,
        selectionLimit: 1
      });
      if (result.didCancel) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_PHOTO_SIZE_BYTES) {
        Alert.alert(
          'Photo Too Large',
          `Selected photo (${formatFileSizeMb(asset.fileSize)}) exceeds the ${MAX_PHOTO_SIZE_MB} MB limit.`
        );
        return;
      }
      await api.uploadStudentPhoto({
        uri: asset.uri,
        name: asset.fileName || `student_photo_${Date.now()}.jpg`,
        type: asset.type || 'image/jpeg'
      });
      await loadDashboard(true);
      Alert.alert('Photo Updated', 'Your student photo has been updated.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update student photo.');
    }
  };

  const handleRemoveStudentPhoto = () => {
    Alert.alert('Remove Photo', 'Are you sure you want to remove your student photo?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.removeStudentPhoto();
            await loadDashboard(true);
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not remove photo.');
          }
        }
      }
    ]);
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
      {/* Note: No Notifications bell and No Profile icon in Student Header */}
      <Header
        title="Student Transport"
        subtitle={dash?.student?.full_name || dash?.student?.name || 'Student'}
        role="STUDENT"
        onLogoutPress={onLogout}
      />

      {/* Tabs: Track, Notices, Complaints (Profile, Lost & Found, Notifications, Emergency removed) */}
      <View style={styles.tabBar}>
        {(
          [
            { key: 'DASHBOARD', label: '🚌 Track & Fees' },
            { key: 'ANNOUNCEMENTS', label: '📣 Notices' },
            { key: 'COMPLAINTS', label: '📝 Complaints' }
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
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {activeTab === 'ANNOUNCEMENTS' && (
          <AnnouncementsSection title="Student Bus Announcements" />
        )}

        {activeTab === 'COMPLAINTS' && (
          <ComplaintsSection busId={bus?.id || null} title="Student Complaints" />
        )}

        {activeTab === 'DASHBOARD' && (
          <>
            <Text style={{ fontSize: 16, fontWeight: '900', color: COLORS.text, marginBottom: 8 }}>
              Overview
            </Text>
            {/* Student Identity & Photo Card */}
            <View style={styles.studentIdentityCard}>
              <View style={styles.identityRow}>
                {studentPhotoUrl ? (
                  <Image source={{ uri: studentPhotoUrl }} style={styles.studentPhoto} />
                ) : (
                  <View style={styles.studentPhotoPlaceholder}>
                    <Text style={{ fontSize: 24 }}>🎓</Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.studentName}>{dash?.student?.full_name || 'Student'}</Text>
                  <Text style={styles.studentMeta}>{dash?.student?.email}</Text>
                  <Text style={styles.studentMeta}>
                    Mobile: {dash?.student?.phone} • Academic Year: {academicYear}
                  </Text>
                </View>
              </View>
            </View>

            {/* Static Fee Breakdown & Receipt Upload Card */}
            <View style={styles.feeCard}>
              <View style={styles.feeTop}>
                <View>
                  <Text style={styles.feeTitle}>Fee Details & Receipt Status</Text>
                  <Text style={styles.feeSub}>Academic Year {academicYear}</Text>
                </View>
                <StatusBadge status={feeStatus} />
              </View>

              {/* Applicable Fee Breakdown (Bus Fee Only) */}
              <View style={styles.feeBreakdownBox}>
                <View style={styles.feeRow}>
                  <Text style={styles.feeBreakLabel}>
                    Bus Fee ({route?.route_name ? 'Route-wise' : 'Standard'}):
                  </Text>
                  <Text style={styles.feeBreakVal}>₹{busFee.toLocaleString()}</Text>
                </View>
                <View style={styles.feeDivider} />
                <View style={styles.feeRow}>
                  <Text style={styles.feeTotalLabel}>Total Applicable Fee:</Text>
                  <Text style={styles.feeTotalVal}>₹{totalFee.toLocaleString()}</Text>
                </View>
                <Text style={styles.feeLockedNote}>
                  Predefined bus fee amount is fixed and cannot be edited manually.
                </Text>
              </View>

              {feeStatus === 'APPROVED' && (
                <View style={styles.statusDetailBoxApproved}>
                  <Text style={styles.statusIcon}>✅</Text>
                  <Text style={styles.statusTextApproved}>
                    Receipt verified by Admin. Full live GPS bus tracking is active!
                  </Text>
                </View>
              )}

              {feeStatus === 'PENDING' && (
                <View style={styles.statusDetailBoxPending}>
                  <Text style={styles.statusIcon}>⏳</Text>
                  <Text style={styles.statusTextPending}>
                    {currentReceipt
                      ? 'Receipt submitted during registration and pending Admin verification. Tracking will unlock once approved.'
                      : 'No receipt found on file. Contact Transport Admin if you need assistance.'}
                  </Text>
                </View>
              )}

              {feeStatus === 'REJECTED' && (
                <View style={styles.statusDetailBoxRejected}>
                  <Text style={styles.statusIcon}>❌</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rejectedTitle}>Fee Receipt Rejected by Admin</Text>
                    <Text style={styles.rejectedReason}>
                      Reason:{' '}
                      {rejectionReason ||
                        'Receipt image unreadable or invalid. Please contact Transport Administration.'}
                    </Text>
                  </View>
                </View>
              )}

              {/* Display Uploaded Receipt (Read-Only after login — uploaded during registration) */}
              {currentReceipt ? (
                <View style={styles.uploadedReceiptBox}>
                  <View style={styles.uploadedHeader}>
                    <Text style={styles.uploadedTitle}>
                      📄 Registered Receipt ({currentReceipt.receipt_number || `RCPT-${currentReceipt.id}`})
                    </Text>
                    <StatusBadge status={currentReceipt.status} />
                  </View>
                  <Text style={styles.uploadedMeta}>File: {currentReceipt.receipt_original_name}</Text>
                  <Text style={styles.uploadedMeta}>
                    Amount: ₹{Number(currentReceipt.amount).toLocaleString()} • {currentReceipt.term_semester}
                  </Text>
                  <Text style={styles.uploadedMeta}>
                    Submitted: {new Date(currentReceipt.created_at).toLocaleString()}
                  </Text>

                  {isReceiptImage && uploadedReceiptUrl ? (
                    <Image
                      source={{ uri: uploadedReceiptUrl }}
                      style={styles.uploadedPreviewImage}
                      resizeMode="contain"
                    />
                  ) : null}
                </View>
              ) : null}
            </View>

            {/* Live Tracking Map Section */}
            {dash?.canTrackBus ? (
              activeTrip ? (
                <LiveMap
                  busNumber={bus?.bus_number || ''}
                  routeName={route?.route_name || ''}
                  stops={route?.stops || []}
                  userPickupPoint={profile?.pickup_point || ''}
                  userDropPoint={profile?.drop_location || ''}
                  activeTrip={activeTrip as any}
                  trailPoints={dash?.trailPoints || []}
                  etaMinutes={dash?.etaMinutes ?? null}
                  distanceKm={dash?.distanceToPickupKm ?? null}
                  onRefresh={() => loadDashboard()}
                />
              ) : (
                <View style={styles.lockedTrackingCard}>
                  <Text style={{ fontSize: 36, marginBottom: 8 }}>🚌</Text>
                  <Text style={styles.lockedTitle}>No Active Bus Trip</Text>
                  <Text style={styles.lockedDesc}>
                    Your bus has not started its trip yet. Live tracking will appear here once the driver starts.
                  </Text>
                  <TouchableOpacity style={styles.refreshBtn} onPress={() => loadDashboard()}>
                    <Text style={styles.refreshBtnText}>Refresh</Text>
                  </TouchableOpacity>
                </View>
              )
            ) : (
              <View style={styles.lockedTrackingCard}>
                <Text style={{ fontSize: 36, marginBottom: 8 }}>🔒</Text>
                <Text style={styles.lockedTitle}>Live Tracking Locked</Text>
                <Text style={styles.lockedDesc}>
                  Live bus tracking is accessible only after your bus fee receipt has been approved by the Admin.
                </Text>
              </View>
            )}

              {/* Commute Details (Fixed Route — Controlled by Transport Admin) */}
            <View style={styles.detailsCard}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardHeader}>My Commute & Route Details</Text>
              </View>

              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Assigned Bus:</Text>
                <Text style={styles.detailValue}>{bus ? bus.bus_number : 'Not assigned yet'}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Assigned Route:</Text>
                <Text style={styles.detailValue}>{route ? route.route_name : 'Not assigned yet'}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>City:</Text>
                <Text style={styles.detailValue}>{profile?.city || route?.city || '-'}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Registered Pick-Up:</Text>
                <Text style={[styles.detailValue, { color: COLORS.success, fontWeight: '800' }]}>
                  {profile?.pickup_point || '-'}
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Drop Location:</Text>
                <Text style={styles.detailValue}>{profile?.drop_location || '-'}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Driver:</Text>
                <Text style={styles.detailValue}>
                  {bus?.driver_name || 'Unassigned'}
                  {bus?.driver_phone && bus.driver_phone !== 'N/A' ? ` (${bus.driver_phone})` : ''}
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Coordinator:</Text>
                <Text style={styles.detailValue}>
                  {bus?.coordinator_name || 'Unassigned'}
                  {bus?.coordinator_phone && bus.coordinator_phone !== 'N/A'
                    ? ` (${bus.coordinator_phone})`
                    : ''}
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Parent Contact:</Text>
                <Text style={styles.detailValue}>
                  {linkedParent?.full_name ? `${linkedParent.full_name} ` : ''}
                  {linkedParent?.phone || profile?.parent_phone
                    ? `(+91 ${linkedParent?.phone || profile?.parent_phone})`
                    : '-'}
                </Text>
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA'
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.white,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    gap: 6
  },
  tabItem: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: '#F5F5F5'
  },
  tabItemActive: { backgroundColor: COLORS.primary },
  tabItemText: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  tabItemTextActive: { color: COLORS.white },
  scrollContent: {
    padding: 14,
    paddingBottom: 40
  },
  studentIdentityCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
    elevation: 1
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  studentPhoto: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 2,
    borderColor: COLORS.primary,
    marginRight: 12
  },
  studentPhotoPlaceholder: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: COLORS.dangerLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12
  },
  studentName: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  studentMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  photoActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight
  },
  photoActionBtn: {
    flex: 1,
    backgroundColor: '#FFF5F5',
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 7,
    alignItems: 'center'
  },
  photoActionText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  photoRemoveBtn: {
    backgroundColor: COLORS.dangerLight,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    alignItems: 'center'
  },
  photoRemoveText: { fontSize: 11, fontWeight: '800', color: COLORS.danger },
  feeCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
    elevation: 1
  },
  feeTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  feeTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.text
  },
  feeSub: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2
  },
  feeBreakdownBox: {
    backgroundColor: '#FFF8F8',
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: 'rgba(198,40,40,0.2)',
    marginTop: 10
  },
  feeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 2
  },
  feeBreakLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600', flex: 1 },
  feeBreakVal: { fontSize: 12, color: COLORS.text, fontWeight: '700' },
  feeDivider: { height: 1, backgroundColor: 'rgba(198,40,40,0.18)', marginVertical: 5 },
  feeTotalLabel: { fontSize: 12, color: COLORS.text, fontWeight: '800' },
  feeTotalVal: { fontSize: 14, color: COLORS.primary, fontWeight: '900' },
  feeLockedNote: { fontSize: 10, color: COLORS.textMuted, marginTop: 4, fontStyle: 'italic' },
  statusDetailBoxApproved: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.successLight,
    padding: 10,
    borderRadius: 8,
    marginTop: 10
  },
  statusIcon: { fontSize: 16, marginRight: 8 },
  statusTextApproved: { fontSize: 11, color: COLORS.success, fontWeight: '600', flex: 1 },
  statusDetailBoxPending: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.warningLight,
    padding: 10,
    borderRadius: 8,
    marginTop: 10
  },
  statusTextPending: { fontSize: 11, color: '#E65100', fontWeight: '600', flex: 1 },
  statusDetailBoxRejected: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.dangerLight,
    padding: 10,
    borderRadius: 8,
    marginTop: 10
  },
  rejectedTitle: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  rejectedReason: { fontSize: 11, color: '#B71C1C', marginTop: 2 },
  uploadedReceiptBox: {
    marginTop: 12,
    backgroundColor: '#FAFAFA',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  uploadedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6
  },
  uploadedTitle: { fontSize: 12, fontWeight: '800', color: COLORS.text, flex: 1, marginRight: 6 },
  uploadedMeta: { fontSize: 11, color: COLORS.textMuted, marginVertical: 1 },
  uploadedPreviewImage: {
    width: '100%',
    height: 160,
    borderRadius: 8,
    marginTop: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  singleReceiptNote: {
    fontSize: 10,
    color: COLORS.info,
    fontWeight: '600',
    marginTop: 8
  },
  removeUploadedBtn: {
    marginTop: 10,
    backgroundColor: COLORS.dangerLight,
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(198,40,40,0.3)'
  },
  removeUploadedText: { fontSize: 12, fontWeight: '800', color: COLORS.danger },
  reuploadBtn: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: '#FFF8F8'
  },
  reuploadBtnText: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  uploadForm: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    paddingTop: 10
  },
  formHeader: { fontSize: 12, fontWeight: '800', color: COLORS.primary, marginBottom: 4 },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.text, marginTop: 6, marginBottom: 2 },
  fileLimitHint: { fontSize: 10, color: COLORS.textMuted, marginBottom: 6 },
  errorText: { fontSize: 11, color: COLORS.danger, fontWeight: '600', marginTop: 4 },
  photoChoiceRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, marginBottom: 6 },
  photoChoiceBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 8,
    borderWidth: 1.5
  },
  cameraBtn: { backgroundColor: '#FFF5F5', borderColor: COLORS.primary, marginRight: 5 },
  galleryBtn: { backgroundColor: '#F0F7FF', borderColor: '#0284C7', marginLeft: 5 },
  photoChoiceIcon: { fontSize: 16, marginRight: 6 },
  photoChoiceBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.text },
  previewWrap: {
    marginTop: 10,
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  previewImage: { width: '100%', height: 160, borderRadius: 8, backgroundColor: COLORS.card },
  previewInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: 6
  },
  fileName: { fontSize: 11, color: COLORS.textMuted, flex: 1, marginRight: 8 },
  removePhotoBtn: {
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4
  },
  removePhotoText: { color: '#DC2626', fontSize: 11, fontWeight: '700' },
  submitReceiptBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 12
  },
  submitReceiptText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  lockedTrackingCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    marginVertical: 10
  },
  lockedTitle: { fontSize: 16, fontWeight: '800', color: COLORS.primary },
  lockedDesc: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18
  },
  refreshBtn: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 18
  },
  refreshBtnText: { color: COLORS.primary, fontSize: 12, fontWeight: '700' },
  detailsCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 4,
    marginBottom: 12
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    paddingBottom: 6,
    marginBottom: 8
  },
  cardHeader: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  editRouteBtn: {
    backgroundColor: COLORS.dangerLight,
    paddingVertical: 5,
    paddingHorizontal: 9,
    borderRadius: 6
  },
  editRouteBtnText: { fontSize: 10, fontWeight: '800', color: COLORS.primary },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    gap: 10
  },
  detailLabel: { fontSize: 12, color: COLORS.textMuted },
  detailValue: { fontSize: 12, fontWeight: '700', color: COLORS.text, flexShrink: 1, textAlign: 'right' },
  dirRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  dirBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FAFAFA',
    alignItems: 'center'
  },
  dirBtnActive: { borderColor: COLORS.primary, backgroundColor: COLORS.dangerLight },
  dirText: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  dirTextActive: { color: COLORS.primary }
});
