import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Alert } from 'react-native';
import { COLORS } from '../theme/colors';
import { Header } from '../components/Header';
import { LiveMap } from '../components/LiveMap';
import { AnnouncementsSection } from '../components/AnnouncementsSection';
import { ComplaintsSection } from '../components/ComplaintsSection';
import { api } from '../services/api';

interface ParentScreenProps {
  onLogout: () => void;
}

export const ParentScreen: React.FC<ParentScreenProps> = ({ onLogout }) => {
  const [activeTab, setActiveTab] = useState<'DASHBOARD' | 'ANNOUNCEMENTS' | 'COMPLAINTS'>('DASHBOARD');
  const [dash, setDash] = useState<any>(null);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await api.getParentDashboard();
      if (res?.data) {
        setDash(res.data);
      }
    } catch {
      // Keep last known state
    }
  }, []);

  useEffect(() => {
    loadDashboard();

    const pollInterval = setInterval(() => {
      loadDashboard();
    }, 4000);

    return () => clearInterval(pollInterval);
  }, [loadDashboard]);
  const parentName = dash?.parent?.name || dash?.parent?.full_name || 'Parent / Guardian';
  const child = dash?.children?.[0];
  const childName = child?.student?.name || child?.student?.full_name || 'Not Linked';
  const pickupPoint = child?.profile?.pickup_point || 'Not Set';
  const dropLocation = child?.profile?.drop_location || child?.route?.primary_drop_point || child?.route?.end_point || 'Not Set';
  const busNumber = child?.bus?.bus_number || 'Unassigned';
  const routeName = child?.route?.route_name || 'Unassigned Route';
  const driverName = child?.bus?.driver_name || 'Unassigned';
  const driverPhone = child?.bus?.driver_phone || 'N/A';
  const coordName = child?.bus?.coordinator_name || 'Unassigned';
  const coordPhone = child?.bus?.coordinator_phone || 'N/A';
  const feeApproved = child ? child?.profile?.fee_status === 'APPROVED' : false;

  return (
    <View style={styles.container}>
      <Header
        title="Parent Transport Portal"
        subtitle={`${parentName} • Linked Guardian`}
        role="PARENT"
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
          <AnnouncementsSection title="Parent & Bus Announcements" />
        )}

        {activeTab === 'COMPLAINTS' && (
          <ComplaintsSection busId={child?.bus?.id || null} title="Parent Complaints & Queries" />
        )}

        {activeTab === 'DASHBOARD' && (
          <>
        {/* Linked Child Card */}
        <View style={styles.childCard}>
          <View style={styles.childTop}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={styles.childAvatar}>
                <Text style={{ fontSize: 22 }}>🎓</Text>
              </View>
              <View>
                <Text style={styles.childName}>{childName}</Text>
                <Text style={styles.childRoll}>SGI Kolhapur • Bus {busNumber}</Text>
              </View>
            </View>
            <View style={styles.verifiedTag}>
              <Text style={styles.verifiedText}>
                {feeApproved ? 'Admin Verified' : 'Fee Pending'}
              </Text>
            </View>
          </View>

          <View style={styles.routeBanner}>
            <Text style={styles.routeIcon}>📍</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.routeLabel}>Designated Stop & Route</Text>
              <Text style={styles.routeName}>{pickupPoint} → {dropLocation}</Text>
            </View>
          </View>
        </View>

        {/* Live Child's Bus Tracking Map synced with Driver GPS */}
        {feeApproved ? (
          <LiveMap
            busNumber={busNumber}
            routeName={routeName}
            stops={child?.route?.stops || []}
            userPickupPoint={pickupPoint}
            userDropPoint={dropLocation}
            activeTrip={child?.activeTrip || null}
            trailPoints={child?.trailPoints || []}
            etaMinutes={child?.etaMinutes ?? null}
            distanceKm={child?.distanceToPickupKm ?? null}
            onRefresh={() => {
              loadDashboard();
              Alert.alert('Updated', 'Synced with child’s live bus telemetry.');
            }}
          />
        ) : (
          <View style={styles.childCard}>
            <Text style={styles.cardHeader}>Live Tracking Locked</Text>
            <Text style={styles.childRoll}>
              Live bus tracking will unlock once the student’s bus fee receipt is approved by Admin.
            </Text>
          </View>
        )}

        {/* Emergency Bus Contacts */}
        <View style={styles.contactsCard}>
          <Text style={styles.cardHeader}>Emergency Transport Contacts</Text>
          <View style={styles.contactRow}>
            <View>
              <Text style={styles.contactRole}>Assigned Driver</Text>
              <Text style={styles.contactName}>{driverName}</Text>
            </View>
            <TouchableOpacity
              style={styles.callBtn}
              onPress={() => Alert.alert('Driver Phone', driverPhone || 'Not assigned')}
            >
              <Text style={styles.callBtnText}>📞 Call Driver</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.divider} />

          <View style={styles.contactRow}>
            <View>
              <Text style={styles.contactRole}>Faculty Bus Coordinator</Text>
              <Text style={styles.contactName}>{coordName}</Text>
            </View>
            <TouchableOpacity
              style={styles.callBtn}
              onPress={() => Alert.alert('Coordinator Phone', coordPhone || 'Not assigned')}
            >
              <Text style={styles.callBtnText}>📞 Call Coord</Text>
            </TouchableOpacity>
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
  childCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
    elevation: 1
  },
  childTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  childAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.dangerLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10
  },
  childName: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.text
  },
  childRoll: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 1
  },
  verifiedTag: {
    backgroundColor: COLORS.successLight,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6
  },
  verifiedText: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.success
  },
  routeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAFAFA',
    borderRadius: 8,
    padding: 10,
    marginTop: 12,
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  routeIcon: {
    fontSize: 18,
    marginRight: 8
  },
  routeLabel: {
    fontSize: 10,
    color: COLORS.textMuted,
    fontWeight: '700'
  },
  routeName: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 2
  },
  contactsCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginVertical: 10
  },
  cardHeader: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    paddingBottom: 4
  },
  contactRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4
  },
  contactRole: {
    fontSize: 10,
    color: COLORS.textMuted,
    fontWeight: '600'
  },
  contactName: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 2
  },
  callBtn: {
    backgroundColor: COLORS.dangerLight,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'rgba(198, 40, 40, 0.2)'
  },
  callBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.borderLight,
    marginVertical: 10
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
  tabItemTextActive: { color: COLORS.white },
  sosBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4
  },
  sosBtnText: { color: COLORS.white, fontSize: 12, fontWeight: '900' }
});
