import React from 'react';
import { View, Text, Modal, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { COLORS } from '../theme/colors';
import { NotificationItem } from '../types';

interface NotificationModalProps {
  visible: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  onMarkAllRead: () => void;
}

export const NotificationModal: React.FC<NotificationModalProps> = ({
  visible,
  notifications,
  onClose,
  onMarkAllRead
}) => {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ fontSize: 20, marginRight: 8 }}>🔔</Text>
              <Text style={styles.title}>Notifications</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.actionRow}>
            <Text style={styles.subText}>{notifications.length} updates recorded</Text>
            {notifications.some(n => !n.is_read) && (
              <TouchableOpacity onPress={onMarkAllRead} style={styles.markReadBtn}>
                <Text style={styles.markReadText}>Mark all read</Text>
              </TouchableOpacity>
            )}
          </View>

          <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 20 }}>
            {notifications.length === 0 ? (
              <View style={styles.empty}>
                <Text style={{ fontSize: 32, marginBottom: 8 }}>📭</Text>
                <Text style={styles.emptyText}>No notifications yet.</Text>
              </View>
            ) : (
              notifications.map(item => {
                let icon = '📢';
                if (item.type === 'BUS_APPROACHING') icon = '📍';
                else if (item.type === 'TRIP_STARTED') icon = '🚀';
                else if (item.type === 'TRIP_COMPLETED') icon = '🏁';
                else if (item.type === 'BREAKDOWN') icon = '🚨';
                else if (item.type === 'FEE_STATUS') icon = '💳';
                else if (item.type === 'EMERGENCY') icon = '🆘';
                else if (item.type === 'COMPLAINT') icon = '📝';
                else if (item.type === 'ANNOUNCEMENT') icon = '📣';

                return (
                  <View
                    key={item.id}
                    style={[styles.itemCard, !item.is_read && styles.unreadCard]}
                  >
                    <View style={styles.itemTop}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                        <Text style={styles.itemIcon}>{icon}</Text>
                        <Text style={[styles.itemTitle, !item.is_read && styles.unreadTitle]}>
                          {item.title}
                        </Text>
                      </View>
                      <Text style={styles.itemTime}>{item.created_at}</Text>
                    </View>
                    <Text style={styles.itemMessage}>{item.message}</Text>
                  </View>
                );
              })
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
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end'
  },
  sheet: {
    backgroundColor: COLORS.white,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '80%',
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
  closeBtn: {
    padding: 6
  },
  closeText: {
    fontSize: 16,
    color: COLORS.textMuted,
    fontWeight: 'bold'
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10
  },
  subText: {
    fontSize: 12,
    color: COLORS.textMuted
  },
  markReadBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: COLORS.dangerLight,
    borderRadius: 6
  },
  markReadText: {
    fontSize: 11,
    color: COLORS.primary,
    fontWeight: '700'
  },
  list: {
    marginTop: 6
  },
  empty: {
    padding: 40,
    alignItems: 'center'
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 13
  },
  itemCard: {
    backgroundColor: '#FAFAFA',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  unreadCard: {
    backgroundColor: '#FFF8F8',
    borderColor: 'rgba(198, 40, 40, 0.25)'
  },
  itemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6
  },
  itemIcon: {
    fontSize: 16,
    marginRight: 6
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.text
  },
  unreadTitle: {
    fontWeight: '800',
    color: COLORS.primary
  },
  itemTime: {
    fontSize: 10,
    color: COLORS.textMuted
  },
  itemMessage: {
    fontSize: 12,
    color: COLORS.text,
    lineHeight: 18
  }
});
