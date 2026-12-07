import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  StatusBar,
  Alert,
  Switch,
  Image,
  Platform,
  PermissionsAndroid
} from 'react-native';
import { launchCamera, launchImageLibrary } from 'react-native-image-picker';
import { COLORS } from '../theme/colors';
import { Route, UserRole } from '../types';
import { api } from '../services/api';
import { Dropdown } from '../components/Dropdown';
import {
  ACADEMIC_YEARS,
  CURRENT_ACADEMIC_YEAR,
  getPickupAndDropOptions
} from '../constants/transport';
import {
  MAX_PHOTO_SIZE_BYTES,
  MAX_PHOTO_SIZE_MB,
  MAX_RECEIPT_SIZE_BYTES,
  MAX_RECEIPT_SIZE_MB,
  formatFileSizeMb,
  isValidEmail,
  isValidPhone
} from '../utils/validation';

interface RegisterScreenProps {
  onRegisterSuccess: (user: any) => void;
  onNavigateLogin: () => void;
}

type PickedPhoto = { uri: string; name?: string; type?: string; fileSize?: number };

const REGISTERABLE_ROLES: { role: UserRole; label: string }[] = [
  { role: 'STUDENT', label: 'Student' },
  { role: 'STAFF', label: 'Staff' },
  { role: 'PARENT', label: 'Parent' },
  { role: 'DRIVER', label: 'Driver' },
  { role: 'COORDINATOR', label: 'Coordinator' },
  { role: 'ADMIN', label: 'Admin' }
];

export const RegisterScreen: React.FC<RegisterScreenProps> = ({
  onRegisterSuccess,
  onNavigateLogin
}) => {
  const [role, setRole] = useState<UserRole>('STUDENT');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Dynamic buses, routes & institutional config from backend
  const [buses, setBuses] = useState<any[]>([]);
  const [routes, setRoutes] = useState<Route[]>([]);
  const [pickupPointsByCity, setPickupPointsByCity] = useState<
    Record<
      string,
      Array<{
        stop_name: string;
        stop_order: number;
        eta_from_start_mins: number;
        route_id: number;
        bus_fee: number;
        drop_point: string;
      }>
    >
  >({});
  const [busByCity, setBusByCity] = useState<
    Record<
      string,
      {
        bus_id: number;
        bus_number: string;
        model: string;
        route_id: number;
        bus_fee: number;
        drop_point: string;
      }
    >
  >({});
  const [academicYears, setAcademicYears] = useState<string[]>(ACADEMIC_YEARS);
  const [selectedCity, setSelectedCity] = useState<string>('');
  const [selectedBusId, setSelectedBusId] = useState<number | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<number | null>(null);

  // Student fields
  const [academicYear, setAcademicYear] = useState<string>(CURRENT_ACADEMIC_YEAR);
  const [pickupPoint, setPickupPoint] = useState('');
  const [dropLocation, setDropLocation] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [studentPhoto, setStudentPhoto] = useState<PickedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [studentReceipt, setStudentReceipt] = useState<PickedPhoto | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);

  // Staff specific salary deduction & payment settings
  const [salaryDeductionConsent, setSalaryDeductionConsent] = useState(true);
  const [staffFeePaymentEnabled, setStaffFeePaymentEnabled] = useState(true);
  const [staffSalaryEnabled, setStaffSalaryEnabled] = useState(true);

  // Driver fields
  const [licenseNumber, setLicenseNumber] = useState('');

  // Parent -> Child linking fields
  const [childName, setChildName] = useState('');
  const [childPhone, setChildPhone] = useState('');

  // Field validation errors
  const [errors, setErrors] = useState<Record<string, string | null>>({});

  useEffect(() => {
    api
      .getPublicBusesAndRoutes()
      .then(res => {
        if (res?.settings) {
          setStaffFeePaymentEnabled(res.settings.staff_fee_payment_enabled !== false);
          setStaffSalaryEnabled(res.settings.staff_salary_deduction_enabled !== false);
        }
        if (Array.isArray(res?.academicYears) && res.academicYears.length > 0) {
          setAcademicYears(res.academicYears);
          setAcademicYear(res.currentAcademicYear || res.academicYears[0]);
        }
        const loadedBuses = Array.isArray(res?.buses) ? res.buses : [];
        const loadedRoutes: Route[] = Array.isArray(res?.routes) ? res.routes : [];
        setBuses(loadedBuses);
        setRoutes(loadedRoutes);
        if (res?.busByCity && typeof res.busByCity === 'object') {
          setBusByCity(res.busByCity);
        } else {
          const derivedBusByCity: Record<string, any> = {};
          loadedRoutes.forEach(rt => {
            const c = String(rt.city || rt.start_point?.split(/\s+/)[0] || '').trim();
            if (!c || derivedBusByCity[c]) return;
            const b = loadedBuses.find((bus: any) => bus.route_id === rt.id);
            if (b) {
              derivedBusByCity[c] = {
                bus_id: b.id,
                bus_number: b.bus_number,
                model: b.model || '',
                route_id: rt.id,
                bus_fee: rt.bus_fee ?? 14500,
                drop_point: rt.primary_drop_point || rt.end_point || 'SGI Main Campus Atigre'
              };
            }
          });
          setBusByCity(derivedBusByCity);
        }
        if (res?.pickupPointsByCity && typeof res.pickupPointsByCity === 'object') {
          setPickupPointsByCity(res.pickupPointsByCity);
        } else {
          // Fallback: derive common city-wise pickup points from loadedRoutes
          const derived: Record<string, any[]> = {};
          loadedRoutes.forEach(rt => {
            const c = String(rt.city || rt.start_point?.split(/\s+/)[0] || '').trim();
            if (!c) return;
            if (!derived[c]) derived[c] = [];
            const opts = getPickupAndDropOptions(rt, 'TO_COLLEGE');
            const drop = rt.primary_drop_point || rt.end_point || opts.defaultDrop;
            opts.pickupOptions.forEach(st => {
              if (!derived[c].some(x => x.stop_name === st.stop_name)) {
                derived[c].push({
                  stop_name: st.stop_name,
                  stop_order: st.stop_order,
                  eta_from_start_mins: st.eta_from_start_mins,
                  route_id: rt.id,
                  bus_fee: rt.bus_fee ?? 14500,
                  drop_point: drop
                });
              }
            });
          });
          setPickupPointsByCity(derived);
        }
      })
      .catch(() => null);
  }, []);

  const availableCities = useMemo(() => {
    const keys = Object.keys(pickupPointsByCity);
    if (keys.length > 0) {
      return [...keys].sort((a, b) => a.localeCompare(b));
    }
    const citySet = new Set<string>();
    routes.forEach(r => {
      const c = String(r.city || r.start_point?.split(/\s+/)[0] || '').trim();
      if (c) citySet.add(c);
    });
    return Array.from(citySet).sort((a, b) => a.localeCompare(b));
  }, [pickupPointsByCity, routes]);

  const cityPickupOptions = useMemo(() => {
    if (!selectedCity) return [];
    const direct = pickupPointsByCity[selectedCity];
    if (Array.isArray(direct)) return direct;
    const matchKey = Object.keys(pickupPointsByCity).find(
      k => k.toLowerCase() === selectedCity.trim().toLowerCase()
    );
    return matchKey ? pickupPointsByCity[matchKey] : [];
  }, [pickupPointsByCity, selectedCity]);

  const cityBusInfo = useMemo(() => {
    if (!selectedCity) return null;
    if (busByCity[selectedCity]) return busByCity[selectedCity];
    const matchKey = Object.keys(busByCity).find(
      k => k.toLowerCase() === selectedCity.trim().toLowerCase()
    );
    return matchKey ? busByCity[matchKey] : null;
  }, [busByCity, selectedCity]);

  const assignedBusNumber = useMemo(() => {
    if (selectedBusId) {
      const b = buses.find(bus => bus.id === selectedBusId);
      if (b?.bus_number) return b.bus_number;
    }
    return cityBusInfo?.bus_number || '';
  }, [buses, selectedBusId, cityBusInfo]);

  const selectedRoute = useMemo(
    () => (selectedRouteId ? routes.find(r => r.id === selectedRouteId) || null : null),
    [routes, selectedRouteId]
  );

  const routeBuses = useMemo(
    () => (selectedRouteId ? buses.filter(b => b.route_id === selectedRouteId) : []),
    [buses, selectedRouteId]
  );

  const staticDropPoint = selectedRoute
    ? selectedRoute.primary_drop_point || selectedRoute.end_point || 'SGI Main Campus Atigre'
    : cityBusInfo?.drop_point || '';

  const applicableBusFee = selectedRoute?.bus_fee ?? cityBusInfo?.bus_fee ?? 0;
  const totalApplicableFee = applicableBusFee;

  const clearError = (key: string) => {
    if (errors[key]) {
      setErrors(prev => ({ ...prev, [key]: null }));
    }
  };

  const handleSelectCity = (city: string) => {
    setSelectedCity(city);
    setPickupPoint('');

    const matchedKey =
      busByCity[city]
        ? city
        : Object.keys(busByCity).find(k => k.toLowerCase() === city.trim().toLowerCase());
    const info = matchedKey ? busByCity[matchedKey] : null;

    setSelectedRouteId(info ? info.route_id : null);
    setSelectedBusId(info ? info.bus_id : null);
    setDropLocation(info ? info.drop_point : '');

    clearError('city');
    clearError('pickupPoint');
    clearError('bus');
    clearError('dropLocation');
  };

  const handleSelectPickup = (stopName: string) => {
    setPickupPoint(stopName);
    const matchedOption = cityPickupOptions.find(p => p.stop_name === stopName) || null;
    const mappedRouteId = matchedOption ? matchedOption.route_id : cityBusInfo?.route_id ?? null;
    setSelectedRouteId(mappedRouteId);

    const rt = mappedRouteId ? routes.find(r => r.id === mappedRouteId) : null;
    const fixedDrop =
      matchedOption?.drop_point ||
      (rt ? rt.primary_drop_point || rt.end_point || 'SGI Main Campus Atigre' : cityBusInfo?.drop_point || '');
    setDropLocation(fixedDrop);

    if (mappedRouteId) {
      const staticBus =
        cityBusInfo && cityBusInfo.route_id === mappedRouteId
          ? cityBusInfo.bus_id
          : buses.find(b => b.route_id === mappedRouteId)?.id ?? null;
      setSelectedBusId(staticBus);
    } else {
      setSelectedBusId(null);
    }

    clearError('pickupPoint');
    clearError('bus');
    clearError('dropLocation');
  };

  const requestCameraPermission = async (): Promise<boolean> => {
    if (Platform.OS !== 'android') return true;
    try {
      const granted = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA, {
        title: 'Camera Permission',
        message: 'Where Is My Bus needs camera access to capture your student profile photo.',
        buttonPositive: 'Allow',
        buttonNegative: 'Cancel'
      });
      return granted === PermissionsAndroid.RESULTS.GRANTED;
    } catch {
      return false;
    }
  };

  const validateAndSetPhoto = (asset: any) => {
    if (!asset || !asset.uri) return;
    if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_PHOTO_SIZE_BYTES) {
      const msg = `Photo size (${formatFileSizeMb(asset.fileSize)}) exceeds the ${MAX_PHOTO_SIZE_MB} MB maximum limit. Please choose a smaller photo.`;
      setPhotoError(msg);
      Alert.alert('Photo Size Limit Exceeded', msg);
      return;
    }
    setPhotoError(null);
    setStudentPhoto({
      uri: asset.uri,
      name: asset.fileName || `student_photo_${Date.now()}.jpg`,
      type: asset.type || 'image/jpeg',
      fileSize: asset.fileSize
    });
  };

  const pickStudentPhotoCamera = async () => {
    const ok = await requestCameraPermission();
    if (!ok) {
      Alert.alert('Permission Denied', 'Camera permission is required or pick a photo from gallery.');
      return;
    }
    try {
      const res = await launchCamera({
        mediaType: 'photo',
        quality: 0.8,
        maxWidth: 1200,
        maxHeight: 1200,
        saveToPhotos: false
      });
      if (res.didCancel) return;
      if (res.errorCode) {
        Alert.alert('Camera Error', res.errorMessage || 'Could not capture photo.');
        return;
      }
      validateAndSetPhoto(res.assets?.[0]);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not open camera.');
    }
  };

  const pickStudentPhotoGallery = async () => {
    try {
      const res = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
        maxWidth: 1200,
        maxHeight: 1200,
        selectionLimit: 1
      });
      if (res.didCancel) return;
      if (res.errorCode) {
        Alert.alert('Gallery Error', res.errorMessage || 'Could not pick photo.');
        return;
      }
      validateAndSetPhoto(res.assets?.[0]);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not open gallery.');
    }
  };

  const validateAndSetReceipt = (asset: any) => {
    if (!asset || !asset.uri) return;
    if (typeof asset.fileSize === 'number' && asset.fileSize > MAX_RECEIPT_SIZE_BYTES) {
      const msg = `Receipt size (${formatFileSizeMb(asset.fileSize)}) exceeds the ${MAX_RECEIPT_SIZE_MB} MB maximum limit. Please choose a smaller file.`;
      setReceiptError(msg);
      Alert.alert('Receipt Size Limit Exceeded', msg);
      return;
    }
    setReceiptError(null);
    clearError('receipt');
    setStudentReceipt({
      uri: asset.uri,
      name: asset.fileName || `fee_receipt_${Date.now()}.jpg`,
      type: asset.type || 'image/jpeg',
      fileSize: asset.fileSize
    });
  };

  const pickReceiptCamera = async () => {
    if (studentReceipt) {
      Alert.alert('One Receipt Only', 'Please remove the previously selected receipt before uploading another.');
      return;
    }
    const ok = await requestCameraPermission();
    if (!ok) {
      Alert.alert('Permission Denied', 'Camera permission is required or choose a receipt from gallery.');
      return;
    }
    try {
      const res = await launchCamera({
        mediaType: 'photo',
        quality: 0.8,
        maxWidth: 1600,
        maxHeight: 1600,
        saveToPhotos: false
      });
      if (res.didCancel) return;
      if (res.errorCode) {
        Alert.alert('Camera Error', res.errorMessage || 'Could not capture receipt.');
        return;
      }
      validateAndSetReceipt(res.assets?.[0]);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not open camera.');
    }
  };

  const pickReceiptGallery = async () => {
    if (studentReceipt) {
      Alert.alert('One Receipt Only', 'Please remove the previously selected receipt before uploading another.');
      return;
    }
    try {
      const res = await launchImageLibrary({
        mediaType: 'photo',
        quality: 0.8,
        maxWidth: 1600,
        maxHeight: 1600,
        selectionLimit: 1
      });
      if (res.didCancel) return;
      if (res.errorCode) {
        Alert.alert('Gallery Error', res.errorMessage || 'Could not pick receipt.');
        return;
      }
      validateAndSetReceipt(res.assets?.[0]);
    } catch (e: any) {
      Alert.alert('Error', e?.message || 'Could not open gallery.');
    }
  };

  const validateAllFields = (): boolean => {
    const nextErrors: Record<string, string | null> = {};

    if (!fullName.trim() || fullName.trim().length < 2) {
      nextErrors.fullName = 'Full name must be at least 2 characters.';
    }
    if (!email.trim() || !isValidEmail(email.trim())) {
      nextErrors.email = 'Please enter a valid email address (e.g. name@sgi.edu.in).';
    }
    if (!phone.trim() || !isValidPhone(phone.trim())) {
      nextErrors.phone = 'Mobile number must be exactly 10 digits.';
    }
    if (!password.trim() || password.length > 6) {
      nextErrors.password = 'Password must be maximum 6 characters.';
    }

    if (role === 'STUDENT') {
      if (!academicYear) {
        nextErrors.academicYear = 'Please select an academic year.';
      }
      if (!selectedCity) {
        nextErrors.city = 'Please select a city.';
      }
      if (!pickupPoint || !cityPickupOptions.some(s => s.stop_name === pickupPoint)) {
        nextErrors.pickupPoint = 'Please select a valid pick-up point from the dropdown.';
      } else if (!selectedRoute) {
        nextErrors.pickupPoint = 'Selected pick-up point could not be mapped to an active route.';
      } else if (routeBuses.length === 0) {
        nextErrors.bus = 'No bus available for this pick-up point.';
      } else if (!selectedBusId || !routeBuses.some(b => b.id === selectedBusId)) {
        nextErrors.bus = 'Please select a bus number.';
      }
      if (!staticDropPoint && selectedRoute) {
        nextErrors.dropLocation = 'Drop point is not configured for the selected pick-up point.';
      }
      if (!parentPhone.trim() || !isValidPhone(parentPhone.trim())) {
        nextErrors.parentPhone = 'Parent/Guardian mobile number must be exactly 10 digits.';
      }
      if (photoError) {
        nextErrors.photo = photoError;
      }
      if (receiptError) {
        nextErrors.receipt = receiptError;
      }
      if (!studentReceipt) {
        nextErrors.receipt = 'Please upload your fee receipt during registration.';
      }
    } else if (role === 'STAFF') {
      if (!staffFeePaymentEnabled) {
        nextErrors.pickupPoint = 'Staff registration is disabled because Fee Payment setting is OFF.';
      } else if (!selectedCity) {
        nextErrors.city = 'Please select a city.';
      } else if (!pickupPoint || !cityPickupOptions.some(s => s.stop_name === pickupPoint)) {
        nextErrors.pickupPoint = 'Please select a valid pick-up point from the dropdown.';
      } else if (!selectedRoute) {
        nextErrors.pickupPoint = 'Selected pick-up point could not be mapped to an active route.';
      } else if (routeBuses.length === 0) {
        nextErrors.bus = 'No bus available for this pick-up point.';
      } else if (!selectedBusId || !routeBuses.some(b => b.id === selectedBusId)) {
        nextErrors.bus = 'Please select a bus number.';
      } else if (!staticDropPoint) {
        nextErrors.dropLocation = 'Drop point is not configured for the selected pick-up point.';
      } else if (staffSalaryEnabled && !salaryDeductionConsent) {
        nextErrors.pickupPoint = 'Salary deduction payment consent is required to register as Staff.';
      }
    } else if (role === 'PARENT') {
      if (!childName.trim() || childName.trim().length < 2) {
        nextErrors.childName = 'Please enter your child’s full name.';
      }
      if (!childPhone.trim() || !isValidPhone(childPhone.trim())) {
        nextErrors.childPhone = 'Child’s mobile number must be exactly 10 digits.';
      }
    }

    setErrors(nextErrors);
    const firstError = Object.values(nextErrors).find(Boolean);
    if (firstError) {
      Alert.alert('Validation Error', firstError);
      return false;
    }
    return true;
  };

  const handleRegister = async () => {
    if (!validateAllFields()) return;

    setSubmitting(true);
    try {
      const payload = {
        role,
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim(),
        password,
        assigned_bus_id: selectedBusId,
        assigned_route_id: selectedRouteId,
        city: selectedCity,
        academic_year: academicYear,
        trip_direction: 'TO_COLLEGE',
        pickup_point: pickupPoint,
        drop_location: staticDropPoint || dropLocation,
        parent_phone: parentPhone.trim(),
        salary_deduction_consent: salaryDeductionConsent,
        license_number: licenseNumber.trim(),
        child_name: childName.trim(),
        child_phone: childPhone.trim()
      };

      const res = await api.register(
        payload,
        role === 'STUDENT' ? studentPhoto : null,
        role === 'STUDENT' ? studentReceipt : null
      );

      const newUser = res?.user || {
        role,
        full_name: fullName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim()
      };

      Alert.alert(
        'Registration Successful',
        role === 'STUDENT'
          ? 'Account & fee receipt submitted! Please login to check your Admin approval status.'
          : role === 'STAFF'
          ? 'Staff account created! Salary deduction transport request submitted for Admin verification.'
          : role === 'ADMIN'
          ? 'Admin account created successfully! You can now log in as Admin.'
          : 'Account created successfully! You can now log in.',
        [{ text: 'Continue to Login', onPress: () => onRegisterSuccess(newUser) }]
      );
    } catch (err: any) {
      Alert.alert('Registration Failed', err?.message || 'Could not create account. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onNavigateLogin} style={styles.backBtn}>
          <Text style={styles.backText}>← Back to Login</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Create New Account</Text>
        <Text style={styles.headerSub}>SGI Smart College Bus System</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {/* Role Selector */}
        <Text style={styles.sectionLabel}>Select Account Type</Text>
        <View style={styles.roleTabs}>
          {REGISTERABLE_ROLES.map(r => (
            <TouchableOpacity
              key={r.role}
              onPress={() => {
                setRole(r.role);
                setErrors({});
              }}
              style={[styles.roleTab, role === r.role && styles.roleTabActive]}
            >
              <Text style={[styles.roleTabText, role === r.role && styles.roleTabTextActive]}>
                {r.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Basic Fields */}
        <View style={styles.card}>
          <Text style={styles.cardHeader}>Personal Details ({role})</Text>

          <Text style={styles.label}>Full Name *</Text>
          <TextInput
            style={[styles.input, errors.fullName ? styles.inputError : null]}
            placeholder="Enter full name"
            value={fullName}
            onChangeText={v => {
              setFullName(v);
              clearError('fullName');
            }}
          />
          {errors.fullName ? <Text style={styles.errorText}>{errors.fullName}</Text> : null}

          <Text style={styles.label}>Email Address *</Text>
          <TextInput
            style={[styles.input, errors.email ? styles.inputError : null]}
            placeholder="name@sgi.edu.in"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            value={email}
            onChangeText={v => {
              setEmail(v);
              clearError('email');
            }}
          />
          {errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}

          <Text style={styles.label}>Mobile Number (10 Digits) *</Text>
          <TextInput
            style={[styles.input, errors.phone ? styles.inputError : null]}
            placeholder="Enter 10-digit mobile number"
            keyboardType="number-pad"
            maxLength={12}
            value={phone}
            onChangeText={v => {
              setPhone(v.replace(/\s+/g, ''));
              clearError('phone');
            }}
          />
          {errors.phone ? <Text style={styles.errorText}>{errors.phone}</Text> : null}

          <Text style={styles.label}>Password (max 6 characters) *</Text>
          <TextInput
            style={[styles.input, errors.password ? styles.inputError : null]}
            placeholder="Choose secure password"
            secureTextEntry
            value={password}
            onChangeText={v => {
              setPassword(v);
              clearError('password');
            }}
          />
          {errors.password ? <Text style={styles.errorText}>{errors.password}</Text> : null}
        </View>

        {/* Admin / Manager Info */}
        {role === 'ADMIN' && (
          <View style={styles.card}>
            <Text style={styles.cardHeader}>Admin / Transport Manager Setup</Text>
            <View style={styles.infoBanner}>
              <Text style={styles.infoText}>
                🛡️ Admin accounts have access to fee receipt approvals, route & stop management, complaint moderation, and fleet oversight.
              </Text>
            </View>
          </View>
        )}

        {/* Shared City, Pick-up Point, Bus & Fixed Drop Selection for Student & Staff (NO Select Route) */}
        {(role === 'STUDENT' || role === 'STAFF') && (
          <View style={styles.card}>
            <Text style={styles.cardHeader}>Bus, City & Stop Selection</Text>

            <Dropdown
              label="1. Select City *"
              placeholder={availableCities.length === 0 ? 'No cities available' : 'Choose a city'}
              value={selectedCity}
              options={availableCities.map(city => ({
                label: city,
                value: city
              }))}
              disabled={availableCities.length === 0}
              error={errors.city}
              onSelect={handleSelectCity}
            />

            <Dropdown
              label="2. Select Pick-up Point *"
              placeholder={
                !selectedCity
                  ? 'Select a city first'
                  : cityPickupOptions.length === 0
                  ? 'No pick-up points available for this city'
                  : 'Choose a pick-up point'
              }
              value={pickupPoint}
              options={cityPickupOptions.map(st => ({
                label: st.stop_name,
                value: st.stop_name,
                subtitle: `Stop #${st.stop_order} • +${st.eta_from_start_mins} mins`
              }))}
              disabled={!selectedCity || cityPickupOptions.length === 0}
              error={
                selectedCity && cityPickupOptions.length === 0
                  ? 'No pick-up points available for this city.'
                  : errors.pickupPoint
              }
              onSelect={handleSelectPickup}
            />

            <View style={{ marginTop: 10 }}>
              <Text style={styles.label}>3. Bus Number (Fixed) *</Text>
              <View style={styles.fixedDropBox}>
                <Text
                  style={[
                    styles.fixedDropText,
                    !assignedBusNumber && { color: COLORS.textMuted, fontWeight: '400' }
                  ]}
                >
                  {assignedBusNumber || 'Select a city to view assigned bus'}
                </Text>
                <Text style={styles.fixedDropBadge}>🔒 Fixed</Text>
              </View>
              {errors.bus ? <Text style={styles.errorText}>{errors.bus}</Text> : null}
            </View>

            <View style={{ marginTop: 10 }}>
              <Text style={styles.label}>4. Drop Point (Fixed) *</Text>
              <View style={styles.fixedDropBox}>
                <Text
                  style={[
                    styles.fixedDropText,
                    !staticDropPoint && { color: COLORS.textMuted, fontWeight: '400' }
                  ]}
                >
                  {staticDropPoint || 'Select a city to view fixed drop point'}
                </Text>
                <Text style={styles.fixedDropBadge}>🔒 Fixed</Text>
              </View>
              {errors.dropLocation ? <Text style={styles.errorText}>{errors.dropLocation}</Text> : null}
            </View>
          </View>
        )}

        {(role === 'DRIVER' || role === 'COORDINATOR') && (
          <View style={styles.card}>
            <Text style={styles.cardHeader}>Bus Assignment Policy</Text>
            <View style={styles.infoBanner}>
              <Text style={styles.infoText}>
                🔒 Bus & Route access is strictly controlled and assigned by the Transport Admin after registration.
              </Text>
            </View>
          </View>
        )}

        {/* Role Specific Fields: STUDENT */}
        {role === 'STUDENT' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardHeader}>Student Academic & Photo Details</Text>

              <Dropdown
                label="Academic Year *"
                value={academicYear}
                options={academicYears.map(yr => ({
                  label: yr === CURRENT_ACADEMIC_YEAR ? `${yr} (Current Academic Year)` : yr,
                  value: yr
                }))}
                error={errors.academicYear}
                onSelect={val => {
                  setAcademicYear(val);
                  clearError('academicYear');
                }}
              />
            </View>

            <View style={styles.card}>
              <Text style={styles.cardHeader}>Parent Contact & Fee Details</Text>

              <Text style={styles.label}>Parent/Guardian Phone Number (10 Digits) *</Text>
              <TextInput
                style={[styles.input, errors.parentPhone ? styles.inputError : null]}
                placeholder="10-digit parent mobile number"
                keyboardType="number-pad"
                maxLength={12}
                value={parentPhone}
                onChangeText={v => {
                  setParentPhone(v.replace(/\s+/g, ''));
                  clearError('parentPhone');
                }}
              />
              {errors.parentPhone ? <Text style={styles.errorText}>{errors.parentPhone}</Text> : null}

              {/* Applicable Fee Breakdown (Bus Fee Only) */}
              <View style={styles.feeSummaryCard}>
                <Text style={styles.feeSummaryTitle}>Applicable Fee Breakdown</Text>
                <View style={styles.feeRow}>
                  <Text style={styles.feeLabel}>Bus Fee:</Text>
                  <Text style={styles.feeVal}>
                    {selectedRoute ? `₹${applicableBusFee.toLocaleString()}` : 'Select a pick-up point'}
                  </Text>
                </View>
                <View style={styles.feeDivider} />
                <View style={styles.feeRow}>
                  <Text style={styles.feeTotalLabel}>Total Applicable Fee:</Text>
                  <Text style={styles.feeTotalVal}>
                    {selectedRoute ? `₹${totalApplicableFee.toLocaleString()}` : '₹0'}
                  </Text>
                </View>
              </View>

              {/* Fee Receipt Upload (Only ONE upload field during registration, max 2 MB, single receipt) */}
              <Text style={styles.label}>
                Upload Fee Receipt * (Max {MAX_RECEIPT_SIZE_MB} MB • Single Receipt)
              </Text>
              {!studentReceipt ? (
                <TouchableOpacity
                  style={[styles.photoBtn, styles.galleryBtn]}
                  onPress={() => {
                    Alert.alert('Upload Fee Receipt', 'Select receipt image source (once only):', [
                      { text: 'Choose from Gallery', onPress: pickReceiptGallery },
                      { text: 'Take Photo with Camera', onPress: pickReceiptCamera },
                      { text: 'Cancel', style: 'cancel' }
                    ]);
                  }}
                >
                  <Text style={styles.photoBtnText}>📄 Upload Fee Receipt (Camera / Gallery)</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.previewWrap}>
                  <Image
                    source={{ uri: studentReceipt.uri }}
                    style={styles.previewImage}
                    resizeMode="cover"
                  />
                  <View style={styles.previewMeta}>
                    <Text style={styles.previewName} numberOfLines={1}>
                      📄 {studentReceipt.name}
                    </Text>
                    {studentReceipt.fileSize ? (
                      <Text style={styles.previewSize}>
                        Size: {formatFileSizeMb(studentReceipt.fileSize)} (Max {MAX_RECEIPT_SIZE_MB} MB)
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    style={styles.removePhotoBtn}
                    onPress={() => {
                      setStudentReceipt(null);
                      setReceiptError(null);
                    }}
                  >
                    <Text style={styles.removePhotoText}>✕ Remove</Text>
                  </TouchableOpacity>
                </View>
              )}
              {receiptError || errors.receipt ? (
                <Text style={styles.errorText}>{receiptError || errors.receipt}</Text>
              ) : null}

              <View style={styles.infoBanner}>
                <Text style={styles.infoText}>
                  ℹ️ Your fee receipt is submitted with your registration for Admin verification.
                </Text>
              </View>
            </View>
          </>
        )}

        {role === 'STAFF' && (
          <View style={styles.card}>
            <Text style={styles.cardHeader}>Staff Payment Policy</Text>

            {!staffFeePaymentEnabled && (
              <View style={[styles.infoBanner, { backgroundColor: '#FFEBEE', borderColor: COLORS.primary, marginBottom: 10 }]}>
                <Text style={[styles.infoText, { color: COLORS.primary, fontWeight: '700' }]}>
                  ⚠️ Staff registration is currently disabled because the Fee Payment setting is turned OFF by Admin.
                </Text>
              </View>
            )}

            {staffSalaryEnabled && (
              <View style={styles.salaryDeductionBox}>
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={styles.salaryTitle}>Monthly Salary Deduction (Required)</Text>
                  <Text style={styles.salarySub}>
                    Transport fees are deducted from monthly salary as per college policy.
                  </Text>
                </View>
                <Switch
                  value={salaryDeductionConsent}
                  onValueChange={setSalaryDeductionConsent}
                  trackColor={{ false: COLORS.border, true: COLORS.primary }}
                />
              </View>
            )}
          </View>
        )}

        {role === 'PARENT' && (
          <View style={styles.card}>
            <Text style={styles.cardHeader}>Child Details (For Bus Live Tracking)</Text>

            <Text style={styles.label}>Child Full Name *</Text>
            <TextInput
              style={[styles.input, errors.childName ? styles.inputError : null]}
              placeholder="Enter your child's full name"
              value={childName}
              onChangeText={v => {
                setChildName(v);
                clearError('childName');
              }}
            />
            {errors.childName ? <Text style={styles.errorText}>{errors.childName}</Text> : null}

            <Text style={styles.label}>Child Mobile Number (10 Digits) *</Text>
            <TextInput
              style={[styles.input, errors.childPhone ? styles.inputError : null]}
              placeholder="Enter child's registered 10-digit mobile"
              keyboardType="number-pad"
              maxLength={12}
              value={childPhone}
              onChangeText={v => {
                setChildPhone(v.replace(/\s+/g, ''));
                clearError('childPhone');
              }}
            />
            {errors.childPhone ? <Text style={styles.errorText}>{errors.childPhone}</Text> : null}
          </View>
        )}

        <TouchableOpacity
          style={[styles.submitBtn, submitting && styles.submitBtnDisabled]}
          onPress={handleRegister}
          disabled={submitting}
          activeOpacity={0.85}
        >
          <Text style={styles.submitBtnText}>
            {submitting ? 'CREATING ACCOUNT...' : 'COMPLETE REGISTRATION  →'}
          </Text>
        </TouchableOpacity>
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
    paddingBottom: 18,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 18,
    borderBottomRightRadius: 18
  },
  backBtn: {
    marginBottom: 8
  },
  backText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 12,
    fontWeight: '700'
  },
  headerTitle: {
    color: COLORS.white,
    fontSize: 20,
    fontWeight: '900'
  },
  headerSub: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 12,
    marginTop: 2
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.text,
    marginBottom: 8
  },
  roleTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14
  },
  roleTab: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  roleTabActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary
  },
  roleTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text
  },
  roleTabTextActive: {
    color: COLORS.white
  },
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14
  },
  cardHeader: {
    fontSize: 13,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    paddingBottom: 4
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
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
    fontSize: 11,
    color: COLORS.danger,
    fontWeight: '600',
    marginTop: 4
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4
  },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#F8F9FA'
  },
  chipActive: {
    backgroundColor: COLORS.dangerLight,
    borderColor: COLORS.primary
  },
  chipText: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  chipTextActive: {
    color: COLORS.primary
  },
  photoChoiceRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4
  },
  photoBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center'
  },
  cameraBtn: {
    backgroundColor: '#FFF5F5',
    borderColor: COLORS.primary
  },
  galleryBtn: {
    backgroundColor: '#F0F7FF',
    borderColor: '#0284C7'
  },
  photoBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.text
  },
  previewWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F9FAFB',
    borderRadius: 8,
    padding: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: COLORS.border
  },
  previewImage: {
    width: 54,
    height: 54,
    borderRadius: 27,
    marginRight: 10,
    borderWidth: 1,
    borderColor: COLORS.primary
  },
  previewMeta: { flex: 1 },
  previewName: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  previewSize: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  removePhotoBtn: {
    backgroundColor: COLORS.dangerLight,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6
  },
  removePhotoText: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.danger
  },
  fixedDropBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: '#F3F4F6'
  },
  fixedDropText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.text,
    marginRight: 8
  },
  fixedDropBadge: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted
  },
  feeSummaryCard: {
    backgroundColor: '#FFF8F8',
    borderWidth: 1,
    borderColor: 'rgba(198,40,40,0.25)',
    borderRadius: 10,
    padding: 12,
    marginTop: 14
  },
  feeSummaryTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.primary,
    marginBottom: 6
  },
  feeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginVertical: 2
  },
  feeLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  feeVal: { fontSize: 11, color: COLORS.text, fontWeight: '700' },
  feeDivider: {
    height: 1,
    backgroundColor: 'rgba(198,40,40,0.2)',
    marginVertical: 6
  },
  feeTotalLabel: { fontSize: 12, color: COLORS.text, fontWeight: '800' },
  feeTotalVal: { fontSize: 14, color: COLORS.primary, fontWeight: '900' },
  infoBanner: {
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    padding: 10,
    marginTop: 12
  },
  infoText: {
    fontSize: 11,
    color: '#1565C0',
    lineHeight: 16
  },
  salaryDeductionBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    padding: 12,
    borderRadius: 8,
    marginTop: 12
  },
  salaryTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.text
  },
  salarySub: {
    fontSize: 10,
    color: COLORS.textMuted,
    marginTop: 2,
    lineHeight: 14
  },
  submitBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
    elevation: 2
  },
  submitBtnDisabled: {
    opacity: 0.6
  },
  submitBtnText: {
    color: COLORS.white,
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 0.5
  }
});
