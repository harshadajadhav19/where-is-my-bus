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
import { StatusBadge } from './StatusBadge';
import { api } from '../services/api';

interface ProfileSectionProps {
  onLogout: () => void;
  busNumber?: string;
  routeName?: string;
  onProfileUpdated?: () => void;
}

export const ProfileSection: React.FC<ProfileSectionProps> = ({
  onLogout,
  busNumber,
  routeName,
  onProfileUpdated
}) => {
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [userData, setUserData] = useState<any>(null);
  const [profileData, setProfileData] = useState<any>(null);
  const [linkedParents, setLinkedParents] = useState<any[]>([]);
  const [linkedChildren, setLinkedChildren] = useState<any[]>([]);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [pickupPoint, setPickupPoint] = useState('');
  const [dropLocation, setDropLocation] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [licenseNumber, setLicenseNumber] = useState('');
  const [department, setDepartment] = useState('');

  const loadProfile = useCallback(async () => {
    try {
      const res = await api.getProfile();
      setUserData(res.user);
      setProfileData(res.profile);
      setLinkedParents(res.linkedParents || []);
      setLinkedChildren(res.linkedChildren || []);

      setFullName(res.user?.full_name || '');
      setPhone(res.user?.phone || '');
      setPickupPoint(res.profile?.pickup_point || '');
      setDropLocation(res.profile?.drop_location || '');
      setParentPhone(res.profile?.parent_phone || '');
      setLicenseNumber(res.profile?.license_number || '');
      setDepartment(res.profile?.department || '');
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSave = async () => {
    if (!fullName.trim() || !phone.trim()) {
      Alert.alert('Required', 'Full name and mobile number are required.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.updateProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        pickup_point: pickupPoint.trim(),
        drop_location: dropLocation.trim(),
        parent_phone: parentPhone.trim(),
        license_number: licenseNumber.trim(),
        department: department.trim()
      });
      if (res.user) api.setCurrentUser(res.user);
      setEditing(false);
      await loadProfile();
      onProfileUpdated?.();
      Alert.alert('Saved', 'Your profile has been updated.');
    } catch (err: any) {
      Alert.alert('Update Failed', err?.message || 'Could not update profile.');
    } finally {
      setSaving(false);
    }
  };

  const confirmLogout = () => {
    Alert.alert('Logout', 'Are you sure you want to logout from your account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Logout',
        style: 'destructive',
        onPress: async () => {
          await api.logout();
          onLogout();
        }
      }
    ]);
  };

  if (loading) {
    return <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 30 }} />;
  }

  const role = userData?.role || '';

  return (
    <View>
      <View style={styles.card}>
        <View style={styles.cardTop}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <View style={styles.avatar}>
              <Text style={{ fontSize: 22 }}>
                {role === 'STUDENT'
                  ? '🎓'
                  : role === 'PARENT'
                  ? '👨‍👩‍👧'
                  : role === 'DRIVER'
                  ? '🚌'
                  : role === 'COORDINATOR'
                  ? '📋'
                  : '👔'}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{userData?.full_name || 'User'}</Text>
              <Text style={styles.email}>{userData?.email || ''}</Text>
            </View>
          </View>
          <StatusBadge status="ACTIVE" label={role} />
        </View>

        {!editing ? (
          <>
            <View style={styles.row}>
              <Text style={styles.rowLabel}>Mobile Number</Text>
              <Text style={styles.rowVal}>{userData?.phone || '-'}</Text>
            </View>
            {busNumber ? (
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Assigned Bus</Text>
                <Text style={styles.rowVal}>{busNumber}</Text>
              </View>
            ) : null}
            {routeName ? (
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Assigned Route</Text>
                <Text style={styles.rowVal}>{routeName}</Text>
              </View>
            ) : null}
            {(role === 'STUDENT' || role === 'STAFF') && profileData && (
              <>
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Pick-Up Point</Text>
                  <Text style={styles.rowVal}>{profileData.pickup_point || '-'}</Text>
                </View>
                <View style={styles.row}>
                  <Text style={styles.rowLabel}>Drop Location</Text>
                  <Text style={styles.rowVal}>{profileData.drop_location || '-'}</Text>
                </View>
              </>
            )}
            {role === 'DRIVER' && profileData && (
              <View style={styles.row}>
                <Text style={styles.rowLabel}>License Number</Text>
                <Text style={styles.rowVal}>{profileData.license_number || '-'}</Text>
              </View>
            )}
            {role === 'COORDINATOR' && profileData && (
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Department</Text>
                <Text style={styles.rowVal}>{profileData.department || '-'}</Text>
              </View>
            )}

            <TouchableOpacity style={styles.editBtn} onPress={() => setEditing(true)}>
              <Text style={styles.editBtnText}>✏️ Edit Profile Details</Text>
            </TouchableOpacity>
          </>
        ) : (
          <View style={{ marginTop: 10 }}>
            <Text style={styles.label}>Full Name</Text>
            <TextInput style={styles.input} value={fullName} onChangeText={setFullName} />

            <Text style={styles.label}>Mobile Number</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
            />

            {(role === 'STUDENT' || role === 'STAFF') && (
              <>
                <Text style={styles.label}>Pick-Up Point</Text>
                <TextInput
                  style={styles.input}
                  value={pickupPoint}
                  onChangeText={setPickupPoint}
                />
                <Text style={styles.label}>Drop Location</Text>
                <TextInput
                  style={styles.input}
                  value={dropLocation}
                  onChangeText={setDropLocation}
                />
              </>
            )}

            {role === 'STUDENT' && (
              <>
                <Text style={styles.label}>Parent / Guardian Phone</Text>
                <TextInput
                  style={styles.input}
                  value={parentPhone}
                  onChangeText={setParentPhone}
                  keyboardType="phone-pad"
                />
              </>
            )}

            {role === 'DRIVER' && (
              <>
                <Text style={styles.label}>License Number</Text>
                <TextInput
                  style={styles.input}
                  value={licenseNumber}
                  onChangeText={setLicenseNumber}
                />
              </>
            )}

            {role === 'COORDINATOR' && (
              <>
                <Text style={styles.label}>Department</Text>
                <TextInput
                  style={styles.input}
                  value={department}
                  onChangeText={setDepartment}
                />
              </>
            )}

            <View style={styles.btnRow}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setEditing(false)}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                onPress={handleSave}
                disabled={saving}
              >
                <Text style={styles.saveText}>{saving ? 'Saving...' : 'Save Changes'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>

      {/* Parent Profile Card for Student */}
      {role === 'STUDENT' && (
        <View style={styles.card}>
          <Text style={styles.cardHeader}>Parent / Guardian Profile</Text>
          {linkedParents.length > 0 ? (
            linkedParents.map(p => (
              <View key={p.id} style={styles.linkedItem}>
                <Text style={styles.linkedName}>👨‍👩‍👧 {p.full_name}</Text>
                <Text style={styles.linkedMeta}>Phone: {p.phone}</Text>
                <Text style={styles.linkedMeta}>Email: {p.email}</Text>
              </View>
            ))
          ) : (
            <View>
              <View style={styles.row}>
                <Text style={styles.rowLabel}>Registered Parent Phone</Text>
                <Text style={styles.rowVal}>{profileData?.parent_phone || 'Not linked yet'}</Text>
              </View>
              <Text style={styles.hint}>
                When a parent registers with this phone number, their Parent Profile automatically links here.
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Linked Student Cards for Parent */}
      {role === 'PARENT' && (
        <View style={styles.card}>
          <Text style={styles.cardHeader}>Linked Student Profile(s)</Text>
          {linkedChildren.length > 0 ? (
            linkedChildren.map(ch => (
              <View key={ch.id} style={styles.linkedItem}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={styles.linkedName}>🎓 {ch.full_name}</Text>
                  <StatusBadge status={ch.fee_status} />
                </View>
                <Text style={styles.linkedMeta}>Bus: {ch.bus_number} • Stop: {ch.pickup_point}</Text>
                <Text style={styles.linkedMeta}>Student Phone: {ch.phone}</Text>
              </View>
            ))
          ) : (
            <Text style={styles.hint}>No linked students found for your mobile number.</Text>
          )}
        </View>
      )}

      {/* Proper Logout Button (replaces any Switch Account) */}
      <TouchableOpacity style={styles.logoutBtn} onPress={confirmLogout} activeOpacity={0.85}>
        <Text style={styles.logoutBtnText}>⏻ LOGOUT OF SESSION</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: COLORS.dangerLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10
  },
  name: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  email: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  cardHeader: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 8,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F5F5F5'
  },
  rowLabel: { fontSize: 12, color: COLORS.textMuted },
  rowVal: { fontSize: 12, fontWeight: '700', color: COLORS.text, flexShrink: 1, textAlign: 'right' },
  editBtn: {
    marginTop: 12,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
    backgroundColor: '#FFF8F8'
  },
  editBtnText: { color: COLORS.primary, fontSize: 12, fontWeight: '800' },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, marginTop: 8, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 9,
    fontSize: 12,
    color: COLORS.text,
    backgroundColor: COLORS.card
  },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center'
  },
  cancelText: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  saveBtn: {
    flex: 1.5,
    backgroundColor: COLORS.primary,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center'
  },
  saveText: { fontSize: 12, fontWeight: '800', color: COLORS.white },
  linkedItem: {
    backgroundColor: '#FAFAFA',
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    marginBottom: 6
  },
  linkedName: { fontSize: 13, fontWeight: '800', color: COLORS.text, marginBottom: 2 },
  linkedMeta: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  hint: { fontSize: 11, color: COLORS.textMuted, marginTop: 6, lineHeight: 16 },
  logoutBtn: {
    backgroundColor: '#263238',
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 16
  },
  logoutBtnText: { color: COLORS.white, fontSize: 13, fontWeight: '900', letterSpacing: 0.5 }
});
