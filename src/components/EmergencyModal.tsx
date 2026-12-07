import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert,
  Linking,
  ActivityIndicator
} from 'react-native';
import { COLORS } from '../theme/colors';
import { EmergencyAlertItem } from '../types';
import { StatusBadge } from './StatusBadge';
import { api } from '../services/api';

interface EmergencyModalProps {
  visible: boolean;
  busId?: number | null;
  busNumber?: string;
  latitude?: number | null;
  longitude?: number | null;
  onClose: () => void;
}

const EMERGENCY_TYPES: Array<{
  type: EmergencyAlertItem['emergency_type'];
  label: string;
}> = [
  { type: 'SOS', label: '🆘 SOS' },
  { type: 'MEDICAL', label: '🏥 Medical' },
  { type: 'SAFETY', label: '🛡️ Safety' },
  { type: 'ACCIDENT', label: '⚠️ Accident' },
  { type: 'BREAKDOWN', label: '🔧 Breakdown' }
];

export const EmergencyModal: React.FC<EmergencyModalProps> = ({
  visible,
  busId = null,
  busNumber,
  latitude = null,
  longitude = null,
  onClose
}) => {
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [emergencyType, setEmergencyType] = useState<EmergencyAlertItem['emergency_type']>('SOS');
  const [message, setMessage] = useState('');
  const [alerts, setAlerts] = useState<EmergencyAlertItem[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [contacts, setContacts] = useState<any>(null);

  const loadEmergencies = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getEmergencies();
      setAlerts(res.data || []);
      setCanManage(Boolean(res.canManage));
      setContacts(res.contacts || null);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      loadEmergencies();
    }
  }, [visible, loadEmergencies]);

  const callNumber = (phone?: string, label?: string) => {
    if (!phone) {
      Alert.alert('Unavailable', `${label || 'Contact'} phone number is not available.`);
      return;
    }
    Linking.openURL(`tel:${phone}`).catch(() => {
      Alert.alert(label || 'Emergency Contact', `Call: ${phone}`);
    });
  };

  const handleTriggerSos = () => {
    Alert.alert(
      'Send Emergency SOS?',
      `This will immediately alert Transport Administration and the Bus Coordinator${
        busNumber ? ` for ${busNumber}` : ''
      }.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'SEND SOS NOW',
          style: 'destructive',
          onPress: async () => {
            setSubmitting(true);
            try {
              await api.triggerSos({
                emergency_type: emergencyType,
                message:
                  message.trim() || `Urgent ${emergencyType} assistance needed${busNumber ? ` on ${busNumber}` : ''}.`,
                bus_id: busId,
                latitude,
                longitude
              });
              setMessage('');
              await loadEmergencies();
              Alert.alert('SOS Dispatched', 'Transport Admin & Bus Coordinator have been alerted.');
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Could not dispatch SOS.');
            } finally {
              setSubmitting(false);
            }
          }
        }
      ]
    );
  };

  const handleUpdateStatus = async (id: number, status: 'ACKNOWLEDGED' | 'RESOLVED') => {
    try {
      await api.updateEmergencyStatus(id, status);
      await loadEmergencies();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update emergency status.');
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ fontSize: 20, marginRight: 8 }}>🆘</Text>
              <Text style={styles.title}>Emergency & SOS</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
            {/* Emergency Contacts */}
            {contacts && (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>Quick Emergency Contacts</Text>
                {contacts.admin && (
                  <View style={styles.contactRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.contactRole}>Transport Head (Admin)</Text>
                      <Text style={styles.contactName}>{contacts.admin.name}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.callBtn}
                      onPress={() => callNumber(contacts.admin.phone, 'Transport Admin')}
                    >
                      <Text style={styles.callBtnText}>📞 {contacts.admin.phone}</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {contacts.coordinator && (
                  <View style={styles.contactRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.contactRole}>Bus Coordinator</Text>
                      <Text style={styles.contactName}>{contacts.coordinator.name}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.callBtn}
                      onPress={() => callNumber(contacts.coordinator.phone, 'Bus Coordinator')}
                    >
                      <Text style={styles.callBtnText}>📞 {contacts.coordinator.phone}</Text>
                    </TouchableOpacity>
                  </View>
                )}
                {contacts.driver && (
                  <View style={styles.contactRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.contactRole}>Assigned Driver</Text>
                      <Text style={styles.contactName}>{contacts.driver.name}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.callBtn}
                      onPress={() => callNumber(contacts.driver.phone, 'Bus Driver')}
                    >
                      <Text style={styles.callBtnText}>📞 {contacts.driver.phone}</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

            {/* Trigger SOS */}
            <View style={styles.sosCard}>
              <Text style={styles.sosTitle}>Trigger Instant Emergency SOS</Text>
              <Text style={styles.sosSub}>
                Alerts Admin & Coordinator with your bus details{latitude ? ' and live GPS coordinates' : ''}.
              </Text>

              <View style={styles.typeRow}>
                {EMERGENCY_TYPES.map(item => (
                  <TouchableOpacity
                    key={item.type}
                    onPress={() => setEmergencyType(item.type)}
                    style={[styles.typeChip, emergencyType === item.type && styles.typeChipActive]}
                  >
                    <Text style={[styles.typeText, emergencyType === item.type && styles.typeTextActive]}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                style={styles.input}
                placeholder="Briefly describe the emergency (optional)"
                value={message}
                onChangeText={setMessage}
                multiline
                numberOfLines={2}
              />

              <TouchableOpacity
                style={[styles.sosBtn, submitting && { opacity: 0.6 }]}
                onPress={handleTriggerSos}
                disabled={submitting}
              >
                <Text style={styles.sosBtnText}>
                  {submitting ? 'DISPATCHING SOS...' : '🆘 SEND EMERGENCY SOS ALERT'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Recent Alerts */}
            <Text style={styles.sectionTitle}>
              {canManage ? 'Emergency Alerts Queue' : 'My Recent SOS Alerts'}
            </Text>
            {loading ? (
              <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 16 }} />
            ) : alerts.length === 0 ? (
              <Text style={styles.emptyText}>No emergency alerts recorded.</Text>
            ) : (
              alerts.map(a => (
                <View key={a.id} style={styles.alertCard}>
                  <View style={styles.alertTop}>
                    <Text style={styles.alertType}>
                      🚨 {a.emergency_type} • {a.bus_number || 'Campus'}
                    </Text>
                    <StatusBadge status={a.status} />
                  </View>
                  <Text style={styles.alertMsg}>{a.message}</Text>
                  <Text style={styles.alertMeta}>
                    By {a.reporter_name} ({a.user_role}) • {new Date(a.created_at).toLocaleString()}
                  </Text>
                  {a.latitude != null && a.longitude != null && (
                    <Text style={styles.alertGps}>
                      📍 GPS: {Number(a.latitude).toFixed(4)}°N, {Number(a.longitude).toFixed(4)}°E
                    </Text>
                  )}
                  {canManage && a.status !== 'RESOLVED' && (
                    <View style={styles.manageRow}>
                      {a.status === 'ACTIVE' && (
                        <TouchableOpacity
                          style={styles.ackBtn}
                          onPress={() => handleUpdateStatus(a.id, 'ACKNOWLEDGED')}
                        >
                          <Text style={styles.ackText}>Acknowledge</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.resolveBtn}
                        onPress={() => handleUpdateStatus(a.id, 'RESOLVED')}
                      >
                        <Text style={styles.resolveText}>✓ Mark Resolved</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end'
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
    padding: 16
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    marginBottom: 12
  },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.primary },
  closeBtn: { padding: 6 },
  closeText: { fontSize: 16, color: COLORS.textMuted, fontWeight: 'bold' },
  card: {
    backgroundColor: '#FAFAFA',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    marginBottom: 12
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: 8
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight
  },
  contactRole: { fontSize: 10, color: COLORS.textMuted, fontWeight: '600' },
  contactName: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  callBtn: {
    backgroundColor: COLORS.dangerLight,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6
  },
  callBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  sosCard: {
    backgroundColor: '#FFF5F5',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    marginBottom: 14
  },
  sosTitle: { fontSize: 14, fontWeight: '900', color: COLORS.primary },
  sosSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2, marginBottom: 10 },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  typeChip: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  typeChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  typeText: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  typeTextActive: { color: COLORS.white },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 12,
    backgroundColor: COLORS.white,
    color: COLORS.text,
    minHeight: 56,
    textAlignVertical: 'top'
  },
  sosBtn: {
    marginTop: 10,
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center'
  },
  sosBtnText: { color: COLORS.white, fontSize: 13, fontWeight: '900' },
  emptyText: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', paddingVertical: 16 },
  alertCard: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8
  },
  alertTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  alertType: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  alertMsg: { fontSize: 12, color: COLORS.text, marginBottom: 4 },
  alertMeta: { fontSize: 10, color: COLORS.textMuted },
  alertGps: { fontSize: 10, color: COLORS.info, fontWeight: '700', marginTop: 3 },
  manageRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  ackBtn: {
    flex: 1,
    backgroundColor: COLORS.warningLight,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center'
  },
  ackText: { fontSize: 11, fontWeight: '800', color: COLORS.warning },
  resolveBtn: {
    flex: 1,
    backgroundColor: COLORS.successLight,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center'
  },
  resolveText: { fontSize: 11, fontWeight: '800', color: COLORS.success }
});
