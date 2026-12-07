import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator
} from 'react-native';
import { COLORS } from '../theme/colors';
import { AnnouncementItem } from '../types';
import { StatusBadge } from './StatusBadge';
import { api } from '../services/api';

interface AnnouncementsSectionProps {
  buses?: Array<{ id: number; bus_number: string }>;
  defaultBusId?: number | null;
  isCoordinator?: boolean;
  title?: string;
}

const ADMIN_AUDIENCES = [
  'ALL',
  'STUDENTS',
  'PARENTS',
  'DRIVERS',
  'STAFF',
  'COORDINATORS',
  'BUS_SPECIFIC'
] as const;

const COORD_AUDIENCES = ['BUS_SPECIFIC', 'STUDENTS', 'PARENTS', 'DRIVERS', 'STAFF'] as const;

export const AnnouncementsSection: React.FC<AnnouncementsSectionProps> = ({
  buses = [],
  defaultBusId = null,
  isCoordinator = false,
  title = 'Transport Announcements'
}) => {
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [canCreate, setCanCreate] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [audience, setAudience] = useState<string>(isCoordinator ? 'BUS_SPECIFIC' : 'ALL');
  const [priority, setPriority] = useState<'NORMAL' | 'IMPORTANT' | 'URGENT'>('NORMAL');
  const [selectedBusId, setSelectedBusId] = useState<number | null>(defaultBusId);
  const [submitting, setSubmitting] = useState(false);

  const loadAnnouncements = useCallback(async () => {
    try {
      const res = await api.getAnnouncements();
      setItems(res.data || []);
      setCanCreate(Boolean(res.canCreate));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnnouncements();
  }, [loadAnnouncements]);

  const handlePublish = async () => {
    if (!annTitle.trim() || !annMessage.trim()) {
      Alert.alert('Required', 'Please enter announcement title and message.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createAnnouncement({
        title: annTitle.trim(),
        message: annMessage.trim(),
        audience,
        bus_id: audience === 'BUS_SPECIFIC' || isCoordinator ? selectedBusId ?? defaultBusId : null,
        priority
      });
      setAnnTitle('');
      setAnnMessage('');
      setShowForm(false);
      await loadAnnouncements();
      Alert.alert('Published', res.message || 'Announcement published and notifications sent.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not publish announcement.');
    } finally {
      setSubmitting(false);
    }
  };

  const audienceList = isCoordinator ? COORD_AUDIENCES : ADMIN_AUDIENCES;

  return (
    <View style={styles.container}>
      <View style={styles.topHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionSub}>
            Official schedules, route updates & notices
          </Text>
        </View>
        {canCreate && (
          <TouchableOpacity style={styles.newBtn} onPress={() => setShowForm(v => !v)}>
            <Text style={styles.newBtnText}>{showForm ? '✕ Close' : '+ Announce'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {canCreate && showForm && (
        <View style={styles.formCard}>
          <Text style={styles.label}>Title</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Morning Pickup Rescheduled"
            value={annTitle}
            onChangeText={setAnnTitle}
          />

          <Text style={styles.label}>Priority</Text>
          <View style={styles.chipRow}>
            {(['NORMAL', 'IMPORTANT', 'URGENT'] as const).map(p => (
              <TouchableOpacity
                key={p}
                onPress={() => setPriority(p)}
                style={[styles.chip, priority === p && styles.chipActive]}
              >
                <Text style={[styles.chipText, priority === p && styles.chipTextActive]}>{p}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.label}>Target Audience</Text>
          <View style={styles.chipRow}>
            {audienceList.map(a => (
              <TouchableOpacity
                key={a}
                onPress={() => setAudience(a)}
                style={[styles.chip, audience === a && styles.chipActive]}
              >
                <Text style={[styles.chipText, audience === a && styles.chipTextActive]}>
                  {a.replace('_', ' ')}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {!isCoordinator && audience === 'BUS_SPECIFIC' && buses.length > 0 && (
            <>
              <Text style={styles.label}>Select Bus</Text>
              <View style={styles.chipRow}>
                {buses.map(b => (
                  <TouchableOpacity
                    key={b.id}
                    onPress={() => setSelectedBusId(b.id)}
                    style={[styles.chip, selectedBusId === b.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, selectedBusId === b.id && styles.chipTextActive]}>
                      {b.bus_number}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}

          <Text style={styles.label}>Message</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Write your announcement message..."
            value={annMessage}
            onChangeText={setAnnMessage}
            multiline
            numberOfLines={3}
          />

          <TouchableOpacity
            style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
            onPress={handlePublish}
            disabled={submitting}
          >
            <Text style={styles.submitBtnText}>
              {submitting ? 'PUBLISHING...' : 'PUBLISH ANNOUNCEMENT'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 20 }} />
      ) : items.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>No announcements posted yet.</Text>
        </View>
      ) : (
        items.map(a => (
          <View key={a.id} style={styles.card}>
            <View style={styles.cardTop}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.cardTitle}>📣 {a.title}</Text>
                <Text style={styles.cardMeta}>
                  Audience: {a.audience.replace('_', ' ')}
                  {a.bus_number ? ` (${a.bus_number})` : ''} • By {a.created_by_name}
                </Text>
              </View>
              <StatusBadge status={a.priority} />
            </View>
            <Text style={styles.cardMessage}>{a.message}</Text>
            <Text style={styles.cardDate}>
              Date: {new Date(a.created_at).toLocaleString()}
            </Text>
          </View>
        ))
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { marginBottom: 12 },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  sectionSub: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  newBtn: {
    backgroundColor: COLORS.primary,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8
  },
  newBtnText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  formCard: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12
  },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.text, marginTop: 8, marginBottom: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 4 },
  chip: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.white
  },
  chipActive: { backgroundColor: COLORS.dangerLight, borderColor: COLORS.primary },
  chipText: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted },
  chipTextActive: { color: COLORS.primary },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 12,
    color: COLORS.text,
    backgroundColor: COLORS.card
  },
  textArea: { height: 70, textAlignVertical: 'top' },
  submitBtn: {
    marginTop: 12,
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center'
  },
  submitBtnText: { color: COLORS.white, fontSize: 12, fontWeight: '800' },
  emptyBox: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  emptyText: { fontSize: 12, color: COLORS.textMuted },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 8
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 },
  cardTitle: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
  cardMeta: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  cardMessage: { fontSize: 12, color: COLORS.text, lineHeight: 18, marginBottom: 6 },
  cardDate: { fontSize: 10, color: COLORS.textMuted }
});
