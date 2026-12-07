import React, { useState } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Alert
} from 'react-native';
import { COLORS } from '../theme/colors';
import { LostFoundItem } from '../types';
import { StatusBadge } from './StatusBadge';

interface LostFoundModalProps {
  visible: boolean;
  items: LostFoundItem[];
  buses?: Array<{ id: number; bus_number: string }>;
  defaultBusId?: number | null;
  canManage?: boolean;
  onClose: () => void;
  onSubmitItem: (item: {
    type: 'LOST' | 'FOUND';
    title: string;
    description: string;
    item_date: string;
    bus_id?: number | null;
    contact_details?: string;
  }) => void;
  onResolveItem?: (id: number, note?: string) => void;
}

export const LostFoundModal: React.FC<LostFoundModalProps> = ({
  visible,
  items,
  buses = [],
  defaultBusId = null,
  canManage = false,
  onClose,
  onSubmitItem,
  onResolveItem
}) => {
  const [tab, setTab] = useState<'LIST' | 'REPORT'>('LIST');
  const [filterType, setFilterType] = useState<'ALL' | 'LOST' | 'FOUND'>('ALL');
  const [type, setType] = useState<'LOST' | 'FOUND'>('LOST');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [itemDate, setItemDate] = useState(new Date().toISOString().split('T')[0]);
  const [contactDetails, setContactDetails] = useState('');
  const [selectedBusId, setSelectedBusId] = useState<number | null>(defaultBusId);

  const filteredItems = items.filter(i => (filterType === 'ALL' ? true : i.type === filterType));

  const submit = () => {
    if (!title.trim() || !description.trim()) {
      Alert.alert('Missing Info', 'Please enter a title and description.');
      return;
    }
    onSubmitItem({
      type,
      title: title.trim(),
      description: description.trim(),
      item_date: itemDate.trim() || new Date().toISOString().split('T')[0],
      bus_id: selectedBusId ?? defaultBusId,
      contact_details: contactDetails.trim() || undefined
    });
    setTitle('');
    setDescription('');
    setContactDetails('');
    setTab('LIST');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ fontSize: 20, marginRight: 8 }}>🎒</Text>
              <Text style={styles.title}>Lost & Found</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.tabRow}>
            <TouchableOpacity
              onPress={() => setTab('LIST')}
              style={[styles.tabBtn, tab === 'LIST' && styles.tabActive]}
            >
              <Text style={[styles.tabText, tab === 'LIST' && styles.tabTextActive]}>
                Items ({items.length})
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setTab('REPORT')}
              style={[styles.tabBtn, tab === 'REPORT' && styles.tabActive]}
            >
              <Text style={[styles.tabText, tab === 'REPORT' && styles.tabTextActive]}>
                + Report Item
              </Text>
            </TouchableOpacity>
          </View>

          {tab === 'LIST' ? (
            <>
              <View style={styles.filterRow}>
                {(['ALL', 'LOST', 'FOUND'] as const).map(ft => (
                  <TouchableOpacity
                    key={ft}
                    onPress={() => setFilterType(ft)}
                    style={[styles.filterChip, filterType === ft && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterText, filterType === ft && styles.filterTextActive]}>
                      {ft}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 20 }}>
                {filteredItems.length === 0 ? (
                  <View style={styles.empty}>
                    <Text style={{ fontSize: 32, marginBottom: 8 }}>📦</Text>
                    <Text style={styles.emptyText}>No lost or found items reported.</Text>
                  </View>
                ) : (
                  filteredItems.map(item => (
                    <View key={item.id} style={styles.itemCard}>
                      <View style={styles.itemTop}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                          <StatusBadge
                            status={item.type === 'LOST' ? 'REJECTED' : 'APPROVED'}
                            label={item.type}
                          />
                          <Text style={styles.itemTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                        </View>
                        <StatusBadge status={item.status} />
                      </View>
                      <Text style={styles.itemDesc}>{item.description}</Text>
                      {item.contact_details ? (
                        <Text style={styles.itemContact}>📞 Contact: {item.contact_details}</Text>
                      ) : null}
                      {item.resolution_note ? (
                        <Text style={styles.itemResolvedNote}>Note: {item.resolution_note}</Text>
                      ) : null}
                      <View style={styles.itemFooter}>
                        <Text style={styles.itemMeta}>Bus: {item.bus_number || 'Unassigned'}</Text>
                        <Text style={styles.itemMeta}>Date: {item.item_date}</Text>
                      </View>
                      {canManage && item.status === 'OPEN' && onResolveItem && (
                        <TouchableOpacity
                          style={styles.resolveBtn}
                          onPress={() => onResolveItem(item.id, 'Marked resolved')}
                        >
                          <Text style={styles.resolveBtnText}>✓ Mark as Resolved</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ))
                )}
              </ScrollView>
            </>
          ) : (
            <ScrollView style={styles.form} keyboardShouldPersistTaps="handled">
              <Text style={styles.label}>Select Category</Text>
              <View style={styles.catRow}>
                <TouchableOpacity
                  onPress={() => setType('LOST')}
                  style={[styles.catBtn, type === 'LOST' && styles.catActiveLost]}
                >
                  <Text style={[styles.catText, type === 'LOST' && styles.catTextActive]}>
                    I Lost an Item
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setType('FOUND')}
                  style={[styles.catBtn, type === 'FOUND' && styles.catActiveFound]}
                >
                  <Text style={[styles.catText, type === 'FOUND' && styles.catTextActive]}>
                    I Found an Item
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={styles.label}>Item Name / Title</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Blue Milton Water Bottle, ID Card"
                value={title}
                onChangeText={setTitle}
              />

              {buses.length > 0 && (
                <>
                  <Text style={styles.label}>Associated Bus</Text>
                  <View style={styles.filterRow}>
                    {buses.map(b => (
                      <TouchableOpacity
                        key={b.id}
                        onPress={() => setSelectedBusId(b.id)}
                        style={[styles.filterChip, (selectedBusId ?? defaultBusId) === b.id && styles.filterChipActive]}
                      >
                        <Text
                          style={[
                            styles.filterText,
                            (selectedBusId ?? defaultBusId) === b.id && styles.filterTextActive
                          ]}
                        >
                          {b.bus_number}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              )}

              <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                placeholder="YYYY-MM-DD"
                value={itemDate}
                onChangeText={setItemDate}
              />

              <Text style={styles.label}>Contact Details (Optional)</Text>
              <TextInput
                style={styles.input}
                placeholder="Phone number or pickup desk details"
                value={contactDetails}
                onChangeText={setContactDetails}
              />

              <Text style={styles.label}>Description & Bus Seat Details</Text>
              <TextInput
                style={[styles.input, styles.textArea]}
                placeholder="Describe where it was left or found (e.g., Seat 12)"
                multiline
                numberOfLines={3}
                value={description}
                onChangeText={setDescription}
              />

              <TouchableOpacity onPress={submit} style={styles.submitBtn}>
                <Text style={styles.submitText}>Submit Report</Text>
              </TouchableOpacity>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end'
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '88%',
    padding: 16
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.text
  },
  closeBtn: { padding: 6 },
  closeText: { fontSize: 16, color: COLORS.textMuted, fontWeight: 'bold' },
  tabRow: {
    flexDirection: 'row',
    marginVertical: 10,
    backgroundColor: COLORS.card,
    borderRadius: 8,
    padding: 4
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: 6
  },
  tabActive: {
    backgroundColor: COLORS.white,
    elevation: 2
  },
  tabText: {
    fontSize: 12,
    color: COLORS.textMuted,
    fontWeight: '600'
  },
  tabTextActive: {
    color: COLORS.primary,
    fontWeight: '800'
  },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8
  },
  filterChip: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8F9FA'
  },
  filterChipActive: {
    backgroundColor: COLORS.dangerLight,
    borderColor: COLORS.primary
  },
  filterText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  filterTextActive: {
    color: COLORS.primary
  },
  list: { maxHeight: 400 },
  empty: { padding: 40, alignItems: 'center' },
  emptyText: { color: COLORS.textMuted, fontSize: 13 },
  itemCard: {
    backgroundColor: '#FAFAFA',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  itemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: 6
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.text,
    flexShrink: 1
  },
  itemDesc: {
    fontSize: 12,
    color: COLORS.text,
    lineHeight: 18,
    marginBottom: 4
  },
  itemContact: {
    fontSize: 11,
    color: COLORS.info,
    fontWeight: '600',
    marginBottom: 4
  },
  itemResolvedNote: {
    fontSize: 11,
    color: COLORS.success,
    fontWeight: '600',
    marginBottom: 4
  },
  itemFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    paddingTop: 6
  },
  itemMeta: { fontSize: 10, color: COLORS.textMuted },
  resolveBtn: {
    marginTop: 8,
    backgroundColor: COLORS.successLight,
    borderRadius: 6,
    paddingVertical: 7,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#C8E6C9'
  },
  resolveBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.success
  },
  form: { maxHeight: 430 },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 10,
    marginBottom: 4
  },
  catRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 6
  },
  catBtn: {
    flex: 1,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    alignItems: 'center'
  },
  catActiveLost: {
    backgroundColor: COLORS.dangerLight,
    borderColor: COLORS.primary
  },
  catActiveFound: {
    backgroundColor: COLORS.successLight,
    borderColor: COLORS.success
  },
  catText: { fontSize: 12, color: COLORS.text, fontWeight: '600' },
  catTextActive: { fontWeight: '800', color: COLORS.text },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: COLORS.text,
    backgroundColor: COLORS.card
  },
  textArea: { height: 70, textAlignVertical: 'top' },
  submitBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 16,
    marginBottom: 20
  },
  submitText: { color: COLORS.white, fontSize: 14, fontWeight: '800' }
});
