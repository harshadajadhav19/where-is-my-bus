import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  FlatList,
  StyleSheet
} from 'react-native';
import { COLORS } from '../theme/colors';

export interface DropdownOption {
  label: string;
  value: string;
  subtitle?: string;
}

interface DropdownProps {
  label: string;
  value: string;
  options: DropdownOption[];
  placeholder?: string;
  error?: string | null;
  disabled?: boolean;
  onSelect: (value: string) => void;
}

export const Dropdown: React.FC<DropdownProps> = ({
  label,
  value,
  options,
  placeholder = 'Select an option',
  error,
  disabled = false,
  onSelect
}) => {
  const [open, setOpen] = useState(false);
  const selected = options.find(opt => opt.value === value);

  return (
    <View style={styles.wrapper}>
      <Text style={styles.label}>{label}</Text>
      <TouchableOpacity
        style={[
          styles.trigger,
          error ? styles.triggerError : null,
          disabled ? styles.triggerDisabled : null
        ]}
        onPress={() => {
          if (!disabled && options.length > 0) {
            setOpen(true);
          }
        }}
        activeOpacity={0.75}
      >
        <View style={{ flex: 1 }}>
          <Text
            style={[styles.triggerText, !selected && styles.placeholderText]}
            numberOfLines={1}
          >
            {selected ? selected.label : placeholder}
          </Text>
          {selected?.subtitle ? (
            <Text style={styles.triggerSub} numberOfLines={1}>
              {selected.subtitle}
            </Text>
          ) : null}
        </View>
        <Text style={styles.chevron}>▼</Text>
      </TouchableOpacity>
      {error ? <Text style={styles.errorText}>{error}</Text> : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <TouchableOpacity
          style={styles.overlay}
          activeOpacity={1}
          onPress={() => setOpen(false)}
        >
          <View style={styles.sheet} onStartShouldSetResponder={() => true}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{label}</Text>
              <TouchableOpacity onPress={() => setOpen(false)} style={styles.closeBtn}>
                <Text style={styles.closeText}>✕</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={options}
              keyExtractor={item => item.value}
              style={{ maxHeight: 340 }}
              renderItem={({ item }) => {
                const isSelected = item.value === value;
                return (
                  <TouchableOpacity
                    style={[styles.optionRow, isSelected && styles.optionRowActive]}
                    onPress={() => {
                      onSelect(item.value);
                      setOpen(false);
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optionLabel, isSelected && styles.optionLabelActive]}>
                        {item.label}
                      </Text>
                      {item.subtitle ? (
                        <Text style={styles.optionSub}>{item.subtitle}</Text>
                      ) : null}
                    </View>
                    {isSelected && <Text style={styles.check}>✓</Text>}
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: { marginTop: 8 },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 4
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: COLORS.card
  },
  triggerError: {
    borderColor: COLORS.danger,
    backgroundColor: '#FFF8F8'
  },
  triggerDisabled: {
    opacity: 0.6
  },
  triggerText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.text
  },
  placeholderText: {
    color: COLORS.textMuted,
    fontWeight: '400'
  },
  triggerSub: {
    fontSize: 10,
    color: COLORS.primary,
    fontWeight: '700',
    marginTop: 2
  },
  chevron: {
    fontSize: 10,
    color: COLORS.primary,
    marginLeft: 8
  },
  errorText: {
    fontSize: 11,
    color: COLORS.danger,
    fontWeight: '600',
    marginTop: 4
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20
  },
  sheet: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    overflow: 'hidden',
    elevation: 6
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    paddingHorizontal: 16,
    paddingVertical: 12
  },
  sheetTitle: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800'
  },
  closeBtn: { padding: 4 },
  closeText: { color: COLORS.white, fontSize: 15, fontWeight: '800' },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight
  },
  optionRowActive: {
    backgroundColor: COLORS.dangerLight
  },
  optionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.text
  },
  optionLabelActive: {
    color: COLORS.primary,
    fontWeight: '800'
  },
  optionSub: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2
  },
  check: {
    fontSize: 15,
    fontWeight: '900',
    color: COLORS.primary,
    marginLeft: 8
  }
});
