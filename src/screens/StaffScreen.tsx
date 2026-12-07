import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { COLORS } from '../theme/colors';
import { Header } from '../components/Header';
import { StatusBadge } from '../components/StatusBadge';
import { LiveMap } from '../components/LiveMap';
import { AnnouncementsSection } from '../components/AnnouncementsSection';
import { ComplaintsSection } from '../components/ComplaintsSection';
import { api } from '../services/api';

interface StaffScreenProps {
  onLogout: () => void;
}

export const StaffScreen: React.FC<StaffScreenProps> = ({ onLogout }) => {
  const [activeTab, setActiveTab] = useState<'DASHBOARD' | 'ANNOUNCEMENTS' | 'COMPLAINTS'>('DASHBOARD');
  const [dash, setDash] = useState<any>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await api.getStaffDashboard();
      if (res?.data) {
        setDash(res.data);
      }
    } catch {
      // Keep last known or offline fallback
    }
  }, []);

  useEffect(() => {
    loadDashboard();

    const pollInterval = setInterval(() => {
      loadDashboard();
    }, 4000);

    return () => clearInterval(pollInterval);
  }, [loadDashboard]);

  const staffName = dash?.staff?.name || dash?.staff?.full_name || 'Staff Member';
  const transportStatus: 'APPROVED' | 'PENDING' | 'REJECTED' =
    dash?.profile?.transport_status || 'PENDING';
  const busNumber = dash?.bus?.bus_number || 'Unassigned';
  const routeName = dash?.route?.route_name || 'Unassigned Route';
  const pickupPoint = dash?.profile?.pickup_point || 'Not Set';
  const dropPoint = dash?.profile?.drop_location || dash?.route?.primary_drop_point || dash?.route?.end_point || 'Not Set';
  const canTrack = Boolean(dash?.canTrackBus);

  return (
    <View style={styles.container}>
      <Header
        title="Staff Transport Portal"
        subtitle={`${staffName} • Faculty Member`}
        role="STAFF"
        onLogoutPress={onLogout}
      />

      <View style={styles.tabBar}>
        {(
          [
            { key: 'DASHBOARD', label: '🚌 Overview' },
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
          <AnnouncementsSection title="Staff Transport Announcements" />
        )}

        {activeTab === 'COMPLAINTS' && (
          <ComplaintsSection busId={dash?.bus?.id || null} title="Staff Complaints" />
        )}

        {activeTab === 'DASHBOARD' && (
          <>
        <Text style={{ fontSize: 16, fontWeight: '900', color: COLORS.text, marginBottom: 8 }}>
          Overview
        </Text>
        {/* Salary Deduction Transport Banner (NO FEE RECEIPT) */}
        <View style={styles.salaryCard}>
          <View style={styles.salaryTop}>
            <View style={styles.staffTrackBrandRow}>
              <View style={styles.staffTrackLogoBadge}>
                <Text style={styles.staffTrackLogoEmoji}>🚌</Text>
                <Text style={styles.staffTrackLogoTag}>BUS</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.salaryTitle}>🚌 Bus {busNumber}</Text>
              </View>
            </View>
            <StatusBadge status={transportStatus} />
          </View>

          <View style={styles.deductionNotice}>
            <Text style={{ fontSize: 18, marginRight: 8 }}>💼</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.deductionTitle}>No Fee Receipt Required</Text>
              <Text style={styles.deductionDesc}>
                Faculty transport fees are deducted from monthly payroll in coordination with the college accounts department.
              </Text>
            </View>
          </View>
        </View>

        {/* Live Bus Tracking Map synced with Driver GPS */}
        {canTrack ? (
          <LiveMap
            busNumber={busNumber}
            routeName={routeName}
            stops={dash?.route?.stops || []}
            userPickupPoint={pickupPoint}
            userDropPoint={dropPoint}
            activeTrip={dash?.activeTrip || null}
            trailPoints={dash?.trailPoints || []}
            etaMinutes={dash?.etaMinutes ?? null}
            distanceKm={dash?.distanceToPickupKm ?? null}
            onRefresh={() => {
              loadDashboard();
              Alert.alert('Updated', 'Refreshed latest bus GPS coordinates.');
            }}
          />
        ) : (
          <View style={styles.salaryCard}>
            <Text style={styles.salaryTitle}>Transport Approval Pending</Text>
            <Text style={styles.salarySub}>
              Live GPS map will unlock once Admin approves your staff transport request.
            </Text>
          </View>
        )}

        {/* Assigned Details Card */}
        <View style={styles.detailsCard}>
          <Text style={styles.cardHeader}>Staff Commute Allocation</Text>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Assigned Bus:</Text>
            <Text style={styles.detailValue}>{busNumber}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Assigned Route:</Text>
            <Text style={[styles.detailValue, { flex: 1, textAlign: 'right' }]}>{routeName}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>City:</Text>
            <Text style={styles.detailValue}>{dash?.profile?.city || dash?.route?.city || '-'}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Staff Pick-Up Point:</Text>
            <Text style={[styles.detailValue, { color: '#00C853', fontWeight: '800' }]}>
              {pickupPoint}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Drop Location:</Text>
            <Text style={styles.detailValue}>{dropPoint}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Driver:</Text>
            <Text style={styles.detailValue}>
              {dash?.bus?.driver_name || 'Unassigned'}
              {dash?.bus?.driver_phone && dash.bus.driver_phone !== 'N/A' ? ` (${dash.bus.driver_phone})` : ''}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Faculty Coordinator:</Text>
            <Text style={styles.detailValue}>
              {dash?.bus?.coordinator_name || 'Unassigned'}
              {dash?.bus?.coordinator_phone && dash.bus.coordinator_phone !== 'N/A'
                ? ` (${dash.bus.coordinator_phone})`
                : ''}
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
  scrollContent: {
    padding: 14,
    paddingBottom: 40
  },
  salaryCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
    elevation: 1
  },
  salaryTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10
  },
  staffTrackBrandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: 10
  },
  staffTrackLogoBadge: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLORS.primary,
    justifyContent: 'center',
    alignItems: 'center',
    flexShrink: 0,
    elevation: 2
  },
  staffTrackLogoEmoji: {
    fontSize: 18,
    lineHeight: 20
  },
  staffTrackLogoTag: {
    color: COLORS.white,
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.6,
    marginTop: 1
  },
  salaryTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.text
  },
  salarySub: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2
  },
  deductionNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    borderRadius: 8,
    padding: 10,
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#C8E6C9'
  },
  deductionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#2E7D32'
  },
  deductionDesc: {
    fontSize: 10,
    color: '#388E3C',
    marginTop: 2,
    lineHeight: 14
  },
  detailsCard: {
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
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    paddingBottom: 4
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5
  },
  detailLabel: {
    fontSize: 12,
    color: COLORS.textMuted
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text
  },
  actionGrid: {
    flexDirection: 'row',
    gap: 10
  },
  actionCard: {
    flex: 1,
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center'
  },
  actionIcon: {
    fontSize: 22,
    marginBottom: 4
  },
  actionTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text
  },
  actionSub: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 2
  },
  sosActionCard: {
    borderColor: COLORS.primary,
    backgroundColor: '#FFF5F5'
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
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: '#F5F5F5'
  },
  tabItemActive: { backgroundColor: COLORS.primary },
  tabItemText: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  tabItemTextActive: { color: COLORS.white }
});
