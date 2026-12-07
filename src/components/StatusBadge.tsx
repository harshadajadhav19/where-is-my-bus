import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { COLORS } from '../theme/colors';

interface StatusBadgeProps {
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ACTIVE' | 'COMPLETED' | 'OPEN' | 'RESOLVED' | string;
  label?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, label }) => {
  let bg = COLORS.borderLight;
  let text = COLORS.textMuted;

  switch (status.toUpperCase()) {
    case 'APPROVED':
    case 'RESOLVED':
      bg = COLORS.successLight;
      text = COLORS.success;
      break;
    case 'PENDING':
    case 'OPEN':
    case 'IN_PROGRESS':
    case 'ACKNOWLEDGED':
    case 'IMPORTANT':
      bg = COLORS.warningLight;
      text = COLORS.warning;
      break;
    case 'REJECTED':
    case 'REPORTED':
    case 'URGENT':
      bg = COLORS.dangerLight;
      text = COLORS.danger;
      break;
    case 'ACTIVE':
      bg = COLORS.infoLight;
      text = COLORS.info;
      break;
    case 'COMPLETED':
    case 'NORMAL':
      bg = '#ECEFF1';
      text = '#455A64';
      break;
  }

  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.text, { color: text }]}>{label || status}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    alignSelf: 'flex-start'
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3
  }
});
