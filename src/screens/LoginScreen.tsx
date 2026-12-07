import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StatusBar,
  Alert
} from 'react-native';
import { COLORS } from '../theme/colors';
import { UserRole } from '../types';
import { api } from '../services/api';
import { validateLoginIdentifier } from '../utils/validation';

interface LoginScreenProps {
  onLoginSuccess: (user: any, token: string) => void;
  onNavigateRegister: () => void;
}

const ROLES: { role: UserRole; label: string; icon: string; desc: string }[] = [
  { role: 'STUDENT', label: 'Student', icon: '🎓', desc: 'Track bus, view ETA & upload fee receipt' },
  { role: 'PARENT', label: 'Parent', icon: '👨‍👩‍👧', desc: 'Monitor your child’s commute & arrival alerts' },
  { role: 'DRIVER', label: 'Driver', icon: '🚌', desc: 'Start trips & share mobile GPS live' },
  { role: 'COORDINATOR', label: 'Coordinator', icon: '📋', desc: 'Approved student list & substitute trip duty' },
  { role: 'STAFF', label: 'Staff', icon: '👔', desc: 'Salary deduction transport tracking' },
  { role: 'ADMIN', label: 'Admin', icon: '🛡️', desc: 'Approvals, users, permissions & bus fleet' }
];

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  onNavigateRegister
}) => {
  const [selectedRole, setSelectedRole] = useState<UserRole>('STUDENT');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [identifierError, setIdentifierError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRoleSelect = (role: UserRole) => {
    setSelectedRole(role);
  };

  const handleLogin = async () => {
    const idErr = validateLoginIdentifier(identifier);
    const pwErr = !password.trim()
      ? 'Please enter your password.'
      : password.length > 6
      ? 'Password must be maximum 6 characters.'
      : null;

    setIdentifierError(idErr);
    setPasswordError(pwErr);

    if (idErr || pwErr) {
      Alert.alert('Validation Error', idErr || pwErr || 'Please check your login details.');
      return;
    }

    setLoading(true);
    try {
      const res = await api.login(selectedRole, identifier.trim(), password);
      if (!res || !res.user || !res.token) {
        throw new Error('Login failed. Please try again.');
      }
      api.setToken(res.token);
      api.setCurrentUser(res.user);
      onLoginSuccess(res.user, res.token);
    } catch (err: any) {
      Alert.alert('Login Failed', err?.message || 'Invalid email/phone or password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* Header Banner */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerRow}>
            <View style={styles.headerLogo}>
              <Text style={{ fontSize: 24 }}>🚌</Text>
            </View>
            <View>
              <Text style={styles.brandTitle}>WHERE IS MY BUS?</Text>
              <Text style={styles.brandSub}>Sanjay Ghodawat Institute</Text>
            </View>
          </View>
        </View>
        <Text style={styles.headerWelcome}>Overview • Institutional Login</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Role Selector Grid */}
        <Text style={styles.sectionTitle}>1. Select Your Role</Text>
        <View style={styles.rolesGrid}>
          {ROLES.map(item => {
            const isSelected = selectedRole === item.role;
            return (
              <TouchableOpacity
                key={item.role}
                onPress={() => handleRoleSelect(item.role)}
                style={[styles.roleCard, isSelected && styles.roleCardActive]}
                activeOpacity={0.8}
              >
                <Text style={styles.roleIcon}>{item.icon}</Text>
                <Text style={[styles.roleLabel, isSelected && styles.roleLabelActive]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Input Form */}
        <View style={styles.formCard}>
          <Text style={styles.sectionTitle}>2. Enter Credentials</Text>

          <Text style={styles.inputLabel}>Institutional Email / 10-Digit Mobile</Text>
          <TextInput
            style={[styles.input, identifierError ? styles.inputError : null]}
            value={identifier}
            onChangeText={val => {
              setIdentifier(val);
              if (identifierError) setIdentifierError(null);
            }}
            placeholder="e.g. name@sgi.edu.in or 9822011223"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {identifierError ? <Text style={styles.errorText}>{identifierError}</Text> : null}

          <Text style={styles.inputLabel}>Password</Text>
          <TextInput
            style={[styles.input, passwordError ? styles.inputError : null]}
            value={password}
            onChangeText={val => {
              setPassword(val);
              if (passwordError) setPasswordError(null);
            }}
            placeholder="Enter password"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          {passwordError ? <Text style={styles.errorText}>{passwordError}</Text> : null}

          <TouchableOpacity
            style={[styles.loginBtn, loading && styles.btnDisabled]}
            onPress={handleLogin}
            disabled={loading}
            activeOpacity={0.85}
          >
            <Text style={styles.loginBtnText}>
              {loading ? 'AUTHENTICATING...' : `LOGIN AS ${selectedRole}  →`}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={onNavigateRegister} style={styles.registerLink}>
            <Text style={styles.registerText}>
              New user? <Text style={styles.registerHighlight}>Create Account</Text>
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8F9FA'
  },
  header: {
    backgroundColor: COLORS.primary,
    paddingTop: 16,
    paddingBottom: 20,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1
  },
  headerLogo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.white,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12
  },
  brandTitle: {
    color: COLORS.white,
    fontSize: 17,
    fontWeight: '900',
    letterSpacing: 0.5
  },
  brandSub: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '600'
  },
  serverBtn: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8
  },
  serverBtnText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800'
  },
  headerWelcome: {
    color: COLORS.white,
    fontSize: 13,
    marginTop: 10,
    fontWeight: '500'
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: 10,
    letterSpacing: 0.3
  },
  rolesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 16
  },
  roleCard: {
    width: '48.5%',
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    elevation: 1
  },
  roleCardActive: {
    borderColor: COLORS.primary,
    backgroundColor: '#FFF8F8'
  },
  roleIcon: {
    fontSize: 22,
    marginBottom: 4
  },
  roleLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.text
  },
  roleLabelActive: {
    color: COLORS.primary
  },
  roleDesc: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 2,
    lineHeight: 14
  },
  formCard: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    elevation: 2
  },
  inputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 10,
    marginBottom: 4
  },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
    color: COLORS.text,
    backgroundColor: COLORS.card
  },
  inputError: {
    borderColor: COLORS.danger,
    backgroundColor: '#FFF8F8'
  },
  errorText: {
    color: COLORS.danger,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 4
  },
  loginBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 18,
    elevation: 2
  },
  btnDisabled: {
    opacity: 0.6
  },
  loginBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5
  },
  registerLink: {
    marginTop: 16,
    alignItems: 'center'
  },
  registerText: {
    fontSize: 12,
    color: COLORS.textMuted
  },
  registerHighlight: {
    color: COLORS.primary,
    fontWeight: '700'
  },
  serverInfoText: {
    fontSize: 10,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 10
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 16
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.primary
  },
  modalSub: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 4,
    marginBottom: 10,
    lineHeight: 16
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 14
  },
  modalCancel: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center'
  },
  modalCancelText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  modalSave: {
    flex: 1.5,
    backgroundColor: COLORS.primary,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center'
  },
  modalSaveText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.white
  }
});
