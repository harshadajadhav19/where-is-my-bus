import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { COLORS } from '../theme/colors';
import { NotificationItem, UserRole } from '../types';
import { api } from '../services/api';
import { NotificationModal } from './NotificationModal';

interface HeaderProps {
  title?: string;
  subtitle?: string;
  role?: UserRole | null;
  onLogoutPress?: () => void;
  showNotifications?: boolean;
}

const LogoutIcon: React.FC = () => (
  <View style={styles.logoutIconBox}>
    <View style={styles.logoutDoorFrame} />
    <View style={styles.logoutArrowShaft} />
    <View style={styles.logoutArrowHead} />
  </View>
);

export const Header: React.FC<HeaderProps> = ({
  title,
  subtitle,
  role,
  onLogoutPress,
  showNotifications = true
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    if (!showNotifications || !role) return;
    try {
      const res = await api.getNotifications();
      if (res?.success) {
        const list = Array.isArray(res.notifications) ? res.notifications : [];
        setNotifications(list);
        setUnreadCount(
          typeof res.unreadCount === 'number'
            ? res.unreadCount
            : list.filter((n: NotificationItem) => !n.is_read).length
        );
      }
    } catch {
      // Ignore transient polling errors
    }
  }, [role, showNotifications]);

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 15000);
    return () => clearInterval(timer);
  }, [loadNotifications]);

  const handleOpenNotifications = () => {
    setNotifOpen(true);
    loadNotifications();
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markNotificationsRead();
      setNotifications(prev => prev.map(n => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch {
      // Ignore
    }
  };

  const confirmLogout = () => {
    Alert.alert('Logout', 'Do you want to logout and return to the login screen?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Logout', style: 'destructive', onPress: () => onLogoutPress && onLogoutPress() }
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.topRow}>
        <View style={styles.brandRow}>
          <View style={styles.logoBadge}>
            <Text style={styles.logoEmoji}>🚌</Text>
          </View>
          <View>
            <Text style={styles.brandName}>WHERE IS MY BUS?</Text>
            <Text style={styles.instituteName}>Sanjay Ghodawat Institute</Text>
          </View>
        </View>

        <View style={styles.actionRow}>
          {showNotifications && role && (
            <TouchableOpacity
              onPress={handleOpenNotifications}
              style={styles.iconButton}
              accessibilityLabel="Notifications"
              activeOpacity={0.8}
            >
              <Text style={styles.bellIcon}>🔔</Text>
              {unreadCount > 0 && (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>
          )}
          {onLogoutPress && (
            <TouchableOpacity
              onPress={confirmLogout}
              style={styles.logoutButton}
              accessibilityLabel="Logout"
              activeOpacity={0.8}
            >
              <LogoutIcon />
              <Text style={styles.logoutText}>Logout</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {(title || role) && (
        <View style={styles.bottomRow}>
          <View style={{ flex: 1 }}>
            {title ? <Text style={styles.screenTitle}>{title}</Text> : null}
            {subtitle ? <Text style={styles.screenSubtitle}>{subtitle}</Text> : null}
          </View>

          {role && (
            <View style={styles.roleTag}>
              <Text style={styles.roleTagText}>{role}</Text>
            </View>
          )}
        </View>
      )}

      <NotificationModal
        visible={notifOpen}
        notifications={notifications}
        onClose={() => setNotifOpen(false)}
        onMarkAllRead={handleMarkAllRead}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.primary,
    paddingTop: 14,
    paddingBottom: 16,
    paddingHorizontal: 16,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1
  },
  logoBadge: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10
  },
  logoEmoji: {
    fontSize: 20
  },
  brandName: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5
  },
  instituteName: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 10,
    fontWeight: '500'
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative'
  },
  bellIcon: {
    fontSize: 16
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#FFEB3B',
    borderRadius: 8,
    minWidth: 16,
    height: 16,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 3
  },
  badgeText: {
    color: '#000',
    fontSize: 9,
    fontWeight: '800'
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.white,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: 16,
    elevation: 2
  },
  logoutIconBox: {
    width: 14,
    height: 14,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative'
  },
  logoutDoorFrame: {
    position: 'absolute',
    left: 0,
    top: 1,
    bottom: 1,
    width: 8,
    borderTopWidth: 2,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderColor: COLORS.primary,
    borderTopLeftRadius: 2,
    borderBottomLeftRadius: 2
  },
  logoutArrowShaft: {
    position: 'absolute',
    left: 4,
    width: 8,
    height: 2,
    backgroundColor: COLORS.primary,
    borderRadius: 1
  },
  logoutArrowHead: {
    position: 'absolute',
    right: 0,
    width: 6,
    height: 6,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderColor: COLORS.primary,
    transform: [{ rotate: '45deg' }]
  },
  logoutText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '800'
  },
  bottomRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  screenTitle: {
    color: COLORS.white,
    fontSize: 18,
    fontWeight: '700'
  },
  screenSubtitle: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
    marginTop: 2
  },
  roleTag: {
    backgroundColor: COLORS.white,
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 12
  },
  roleTagText: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '800'
  }
});