import React, { useState } from 'react';
import { View, Text, Modal, StyleSheet, TouchableOpacity, TextInput, Alert } from 'react-native';
import { COLORS } from '../theme/colors';

interface BreakdownModalProps {
  visible: boolean;
  busNumber: string;
  onClose: () => void;
  onSubmit: (description: string) => void;
}

export const BreakdownModal: React.FC<BreakdownModalProps> = ({
  visible,
  busNumber,
  onClose,
  onSubmit
}) => {
  const [description, setDescription] = useState('');

  const handleReport = () => {
    if (!description.trim()) {
      Alert.alert('Required', 'Please describe the breakdown condition.');
      return;
    }
    onSubmit(description.trim());
    setDescription('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.top}>
            <View style={styles.alertCircle}>
              <Text style={{ fontSize: 24 }}>🚨</Text>
            </View>
            <Text style={styles.title}>Report Bus Breakdown</Text>
            <Text style={styles.subtitle}>
              Emergency breakdown notification for {busNumber}. This will immediately alert Campus Transport Admin and the Bus Coordinator.
            </Text>
          </View>

          <Text style={styles.label}>Describe Issue / Location</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. Engine overheating near Shiroli bridge, tire puncture..."
            multiline
            numberOfLines={3}
            value={description}
            onChangeText={setDescription}
          />

          <View style={styles.btnRow}>
            <TouchableOpacity onPress={onClose} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity onPress={handleReport} style={styles.confirmBtn}>
              <Text style={styles.confirmText}>Alert Admin & Coordinator</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 16,
    padding: 20,
    width: '100%',
    maxWidth: 400
  },
  top: {
    alignItems: 'center',
    marginBottom: 16
  },
  alertCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: COLORS.dangerLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.primary
  },
  subtitle: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 6
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: COLORS.text,
    backgroundColor: COLORS.card,
    height: 80,
    textAlignVertical: 'top'
  },
  btnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center'
  },
  cancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  confirmBtn: {
    flex: 2,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center'
  },
  confirmText: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.white
  }
});
