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
import { ComplaintItem } from '../types';
import { StatusBadge } from './StatusBadge';
import { Dropdown } from './Dropdown';
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_SUBJECTS_BY_CATEGORY
} from '../constants/transport';
import { api } from '../services/api';

interface ComplaintsSectionProps {
  busId?: number | null;
  allowSubmit?: boolean;
  title?: string;
}

export const ComplaintsSection: React.FC<ComplaintsSectionProps> = ({
  busId = null,
  allowSubmit = true,
  title = 'Complaints & Support'
}) => {
  const [loading, setLoading] = useState(true);
  const [complaints, setComplaints] = useState<ComplaintItem[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [canApprove, setCanApprove] = useState(false);
  const [approvalFilter, setApprovalFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [showForm, setShowForm] = useState(false);

  const [category, setCategory] = useState<string>(COMPLAINT_CATEGORIES[0]);
  const [subject, setSubject] = useState<string>(
    COMPLAINT_SUBJECTS_BY_CATEGORY[COMPLAINT_CATEGORIES[0]][0]
  );
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [noteById, setNoteById] = useState<Record<number, string>>({});

  const loadComplaints = useCallback(async () => {
    try {
      const res = await api.getComplaints();
      setComplaints(res.data || []);
      setCanManage(Boolean(res.canManage));
      setCanApprove(Boolean(res.canApprove));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadComplaints();
  }, [loadComplaints]);

  const subjectOptions = (COMPLAINT_SUBJECTS_BY_CATEGORY[category] || COMPLAINT_SUBJECTS_BY_CATEGORY.Other).map(
    s => ({ label: s, value: s })
  );

  const handleCategorySelect = (selectedCategory: string) => {
    setCategory(selectedCategory);
    const nextSubjects =
      COMPLAINT_SUBJECTS_BY_CATEGORY[selectedCategory] || COMPLAINT_SUBJECTS_BY_CATEGORY.Other;
    setSubject(nextSubjects[0] || '');
  };

  const handleSubmit = async () => {
    if (!category || !subject.trim() || !description.trim()) {
      Alert.alert('Required', 'Please select a complaint category, subject, and enter description.');
      return;
    }
    setSubmitting(true);
    try {
      await api.createComplaint({
        category,
        subject: subject.trim(),
        description: description.trim(),
        bus_id: busId
      });
      setDescription('');
      setShowForm(false);
      await loadComplaints();
      Alert.alert(
        'Submitted for Approval',
        'Your complaint has been submitted for Admin approval. It will appear in the relevant module once approved.'
      );
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not submit complaint.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproval = async (id: number, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await api.reviewComplaintApproval(id, decision, noteById[id]);
      await loadComplaints();
      Alert.alert(
        decision === 'APPROVED' ? 'Complaint Approved' : 'Complaint Rejected',
        decision === 'APPROVED'
          ? 'The complaint is now approved and visible to the relevant module.'
          : 'The complaint has been rejected and will remain hidden from other modules.'
      );
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update complaint approval.');
    }
  };

  const handleStatusChange = async (
    id: number,
    nextStatus: 'PENDING' | 'IN_PROGRESS' | 'RESOLVED'
  ) => {
    try {
      await api.updateComplaintStatus(id, nextStatus, noteById[id]);
      await loadComplaints();
      Alert.alert('Updated', `Complaint status updated to ${nextStatus}.`);
    } catch (err: any) {
      Alert.alert('Permission / Update Error', err?.message || 'Could not update complaint.');
    }
  };

  const visibleComplaints = complaints.filter(c => {
    const appStatus = c.approval_status || 'PENDING';
    return approvalFilter === 'ALL' ? true : appStatus === approvalFilter;
  });

  return (
    <View style={styles.container}>
      <View style={styles.topHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionSub}>
            {canApprove
              ? 'Approve or reject submitted complaints before they become visible across modules.'
              : canManage
              ? 'View and resolve Admin-approved complaints for your assigned bus.'
              : 'Submit transport issues for Admin approval and track status.'}
          </Text>
        </View>
        {allowSubmit && (
          <TouchableOpacity
            style={styles.newBtn}
            onPress={() => setShowForm(v => !v)}
          >
            <Text style={styles.newBtnText}>{showForm ? '✕ Close' : '+ New'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {allowSubmit && showForm && (
        <View style={styles.formCard}>
          <Dropdown
            label="Complaint Category"
            value={category}
            options={COMPLAINT_CATEGORIES.map(c => ({ label: c, value: c }))}
            onSelect={handleCategorySelect}
          />

          <Dropdown
            label="Complaint Subject"
            value={subject}
            options={subjectOptions}
            onSelect={setSubject}
          />

          <Text style={styles.label}>Description</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholder="Provide details (bus stop, timing, issue)..."
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={3}
          />

          <View style={styles.noticeBox}>
            <Text style={styles.noticeText}>
              ℹ️ Note: Student complaints require Admin approval before becoming visible to other modules.
            </Text>
          </View>

          <TouchableOpacity
            style={[styles.submitBtn, submitting && { opacity: 0.6 }]}
            onPress={handleSubmit}
            disabled={submitting}
          >
            <Text style={styles.submitBtnText}>
              {submitting ? 'SUBMITTING...' : 'SUBMIT FOR ADMIN APPROVAL'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Approval Status Filter */}
      <View style={styles.chipRow}>
        {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map(st => (
          <TouchableOpacity
            key={st}
            onPress={() => setApprovalFilter(st)}
            style={[styles.chip, approvalFilter === st && styles.chipActive]}
          >
            <Text style={[styles.chipText, approvalFilter === st && styles.chipTextActive]}>
              {st}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 20 }} />
      ) : visibleComplaints.length === 0 ? (
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>No complaints found in this view.</Text>
        </View>
      ) : (
        visibleComplaints.map(c => {
          const appStatus = c.approval_status || 'PENDING';
          return (
            <View key={c.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text style={styles.cardSubject}>{c.subject}</Text>
                  <Text style={styles.cardMeta}>
                    {c.user_name} ({c.user_role}) • {c.bus_number || 'General'} • {c.category}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <StatusBadge status={appStatus} label={`Approval: ${appStatus}`} />
                  {appStatus === 'APPROVED' && (
                    <StatusBadge status={c.status} label={c.status.replace('_', ' ')} />
                  )}
                </View>
              </View>

              <Text style={styles.cardDesc}>{c.description}</Text>

              {c.approval_note ? (
                <View
                  style={[
                    styles.noteBox,
                    { backgroundColor: appStatus === 'REJECTED' ? COLORS.dangerLight : COLORS.infoLight }
                  ]}
                >
                  <Text
                    style={[
                      styles.noteText,
                      { color: appStatus === 'REJECTED' ? COLORS.danger : COLORS.info }
                    ]}
                  >
                    Admin Note: {c.approval_note}
                  </Text>
                </View>
              ) : null}

              {c.resolution_note ? (
                <View style={styles.noteBox}>
                  <Text style={styles.noteText}>Resolution Note: {c.resolution_note}</Text>
                </View>
              ) : null}

              <Text style={styles.timeText}>
                Submitted: {new Date(c.created_at).toLocaleString()}
              </Text>

              {/* Admin Approval Controls for PENDING complaints */}
              {canApprove && appStatus === 'PENDING' && (
                <View style={styles.manageBox}>
                  <TextInput
                    style={styles.noteInput}
                    placeholder="Optional approval / rejection note..."
                    value={noteById[c.id] ?? ''}
                    onChangeText={val => setNoteById(prev => ({ ...prev, [c.id]: val }))}
                  />
                  <View style={styles.actionRow}>
                    <TouchableOpacity
                      style={styles.resolveBtn}
                      onPress={() => handleApproval(c.id, 'APPROVED')}
                    >
                      <Text style={styles.resolveBtnText}>✓ Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.rejectBtn}
                      onPress={() => handleApproval(c.id, 'REJECTED')}
                    >
                      <Text style={styles.rejectBtnText}>✕ Reject</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Resolution Controls (only once Approved) */}
              {canManage && appStatus === 'APPROVED' && c.status !== 'RESOLVED' && (
                <View style={styles.manageBox}>
                  <TextInput
                    style={styles.noteInput}
                    placeholder="Optional resolution note..."
                    value={noteById[c.id] ?? ''}
                    onChangeText={val => setNoteById(prev => ({ ...prev, [c.id]: val }))}
                  />
                  <View style={styles.actionRow}>
                    {c.status === 'PENDING' && (
                      <TouchableOpacity
                        style={styles.progressBtn}
                        onPress={() => handleStatusChange(c.id, 'IN_PROGRESS')}
                      >
                        <Text style={styles.progressBtnText}>Mark In Progress</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      style={styles.resolveBtn}
                      onPress={() => handleStatusChange(c.id, 'RESOLVED')}
                    >
                      <Text style={styles.resolveBtnText}>✓ Mark Resolved</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          );
        })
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
  label: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, marginTop: 10, marginBottom: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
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
  noticeBox: {
    backgroundColor: COLORS.infoLight,
    borderRadius: 8,
    padding: 8,
    marginTop: 10
  },
  noticeText: {
    fontSize: 11,
    color: COLORS.info,
    fontWeight: '600'
  },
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
  cardSubject: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  cardMeta: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  cardDesc: { fontSize: 12, color: COLORS.text, lineHeight: 17, marginBottom: 6 },
  noteBox: {
    backgroundColor: COLORS.successLight,
    borderRadius: 6,
    padding: 8,
    marginBottom: 6
  },
  noteText: { fontSize: 11, color: COLORS.success, fontWeight: '600' },
  timeText: { fontSize: 10, color: COLORS.textMuted },
  manageBox: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.borderLight },
  noteInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 6,
    padding: 8,
    fontSize: 11,
    backgroundColor: COLORS.card,
    marginBottom: 8
  },
  actionRow: { flexDirection: 'row', gap: 8 },
  progressBtn: {
    flex: 1,
    backgroundColor: COLORS.warningLight,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center'
  },
  progressBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.warning },
  resolveBtn: {
    flex: 1,
    backgroundColor: COLORS.successLight,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center'
  },
  resolveBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.success },
  rejectBtn: {
    flex: 1,
    backgroundColor: COLORS.dangerLight,
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center'
  },
  rejectBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.danger }
});
