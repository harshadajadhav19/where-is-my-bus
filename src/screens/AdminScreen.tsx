import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  ActivityIndicator,
  Image,
  Share
} from 'react-native';
import { COLORS } from '../theme/colors';
import { Header } from '../components/Header';
import { StatusBadge } from '../components/StatusBadge';
import { Dropdown } from '../components/Dropdown';
import { ComplaintsSection } from '../components/ComplaintsSection';
import { AnnouncementsSection } from '../components/AnnouncementsSection';
import { LiveMap } from '../components/LiveMap';
import { api } from '../services/api';
import { STATIC_COLLEGE_FEE, getDirectionalStops } from '../constants/transport';
import { validateSingleDropPoint } from '../utils/validation';
import {
  BreakdownReport,
  Bus,
  CoordinatorPermissions,
  FeeReceipt,
  Route
} from '../types';

interface AdminScreenProps {
  onLogout: () => void;
}

type AdminTab =
  | 'APPROVALS'
  | 'LIVE_TRACKING'
  | 'BUS_ROUTE'
  | 'DIRECTORY'
  | 'REPORTS'
  | 'PERMISSIONS'
  | 'COMPLAINTS'
  | 'ANNOUNCEMENTS'
  | 'BREAKDOWNS';

type DirectorySubTab = 'STUDENTS' | 'STAFF' | 'DRIVERS' | 'COORDINATORS' | 'PARENTS';

const PERM_LABELS: Array<{ key: keyof Omit<CoordinatorPermissions, 'id' | 'coordinator_user_id' | 'updated_at'>; label: string; desc: string }> = [
  { key: 'can_control_trip', label: 'Substitute Trip Control', desc: 'Start/end trip & share GPS when driver absent' },
  { key: 'can_manage_approvals', label: 'Approvals Management', desc: 'Approve/reject student receipts & staff requests on bus' },
  { key: 'can_view_fee_receipts', label: 'View Fee Receipts', desc: 'Read student fee receipt details for assigned bus' },
  { key: 'can_manage_complaints', label: 'Complaint Management', desc: 'View & resolve complaints for assigned bus' },
  { key: 'can_create_announcements', label: 'Create Announcements', desc: 'Publish bus notices to riders' },
  { key: 'can_manage_breakdowns', label: 'Breakdown Management', desc: 'Report & update breakdown statuses' }
];

export const AdminScreen: React.FC<AdminScreenProps> = ({ onLogout }) => {
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<AdminTab>('APPROVALS');
  const [dash, setDash] = useState<any>(null);

  // Approvals filtering & reject modal
  const [approvalFilter, setApprovalFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [selectedBusByReceiptId, setSelectedBusByReceiptId] = useState<Record<number, number>>({});
  const [selectedBusByStaffId, setSelectedBusByStaffId] = useState<Record<number, number>>({});
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<{ kind: 'RECEIPT' | 'STAFF'; id: number } | null>(null);
  const [rejectReason, setRejectReason] = useState('Amount mismatch or unclear receipt image.');
  const [viewingReceiptUrl, setViewingReceiptUrl] = useState<string | null>(null);

  // Live Bus Tracking & ETA state
  const [liveTrackingList, setLiveTrackingList] = useState<any[]>([]);
  const [selectedTrackBusId, setSelectedTrackBusId] = useState<number | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);

  // Directory filtering & sorting
  const [dirTab, setDirTab] = useState<DirectorySubTab>('STUDENTS');
  const [dirSearch, setDirSearch] = useState('');
  const [dirSortAsc, setDirSortAsc] = useState(true);
  const [dirBusFilter, setDirBusFilter] = useState<string>('ALL');
  const [dirRouteFilter, setDirRouteFilter] = useState<string>('ALL');
  const [assignUserModal, setAssignUserModal] = useState<{
    userId: number;
    name: string;
    role: 'DRIVER' | 'COORDINATOR';
    currentBusId: number | null;
  } | null>(null);
  const [assignUserBusId, setAssignUserBusId] = useState<string>('');

  // Add Bus with Route modal
  const [addBusOpen, setAddBusOpen] = useState(false);
  const [newBusNumber, setNewBusNumber] = useState('');
  const [newBusRegNumber, setNewBusRegNumber] = useState('');
  const [newBusModel, setNewBusModel] = useState('Tata Starbus');
  const [newBusCapacity, setNewBusCapacity] = useState('50');
  const [newStudentSeats, setNewStudentSeats] = useState('42');
  const [newStaffSeats, setNewStaffSeats] = useState('8');
  const [newBusRouteId, setNewBusRouteId] = useState<string>('');
  const [newBusCreateRoute, setNewBusCreateRoute] = useState(false);
  const [newBusRouteName, setNewBusRouteName] = useState('');
  const [newBusRouteCity, setNewBusRouteCity] = useState('');
  const [newBusPickupPreview, setNewBusPickupPreview] = useState('');
  const [newBusPickupStops, setNewBusPickupStops] = useState('');
  const [newBusDropPoint, setNewBusDropPoint] = useState('SGI Main Campus Gate (Atigre)');
  const [newBusStudentFee, setNewBusStudentFee] = useState('14500');
  const [newBusDriverId, setNewBusDriverId] = useState<string>('');
  const [newBusCoordId, setNewBusCoordId] = useState<string>('');

  // Allocate Bus modal
  const [allocBusModal, setAllocBusModal] = useState<Bus | null>(null);
  const [allocRouteId, setAllocRouteId] = useState<string>('');
  const [allocDriverId, setAllocDriverId] = useState<string>('');
  const [allocCoordId, setAllocCoordId] = useState<string>('');
  const [allocStudentFee, setAllocStudentFee] = useState('14500');

  // Change Driver / Coordinator modal
  const [driverModalBus, setDriverModalBus] = useState<Bus | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState<number | null>(null);
  const [coordModalBus, setCoordModalBus] = useState<Bus | null>(null);
  const [selectedCoordId, setSelectedCoordId] = useState<number | null>(null);

  // Edit Bus modal
  const [editingBus, setEditingBus] = useState<Bus | null>(null);
  const [editBusRegNumber, setEditBusRegNumber] = useState('');
  const [editBusModel, setEditBusModel] = useState('');
  const [editBusCapacity, setEditBusCapacity] = useState('50');
  const [editBusStudentSeats, setEditBusStudentSeats] = useState('42');
  const [editBusStaffSeats, setEditBusStaffSeats] = useState('8');
  const [editBusRouteId, setEditBusRouteId] = useState<string>('1');
  const [editBusActive, setEditBusActive] = useState(true);

  // Reports state
  const [assignedBusesReport, setAssignedBusesReport] = useState<any[]>([]);
  const [busWiseOpen, setBusWiseOpen] = useState(false);
  const [reportBusId, setReportBusId] = useState<number | null>(null);
  const [busWiseReport, setBusWiseReport] = useState<any>(null);
  const [reportLoading, setReportLoading] = useState(false);

  // Route Management modal
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [editingRouteId, setEditingRouteId] = useState<number | null>(null);
  const [routeNameInput, setRouteNameInput] = useState('');
  const [routeDistanceInput, setRouteDistanceInput] = useState('20');
  const [routeBusFeeInput, setRouteBusFeeInput] = useState('14500');
  const [routePrimaryDropInput, setRoutePrimaryDropInput] = useState('SGI Main Campus Gate (Atigre)');
  const [routeStopsInput, setRouteStopsInput] = useState('');
  const [expandedRouteRiders, setExpandedRouteRiders] = useState<Record<number, boolean>>({});

  // Create User modal (Driver / Coordinator / Admin)
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUserRole, setNewUserRole] = useState<'DRIVER' | 'COORDINATOR' | 'ADMIN'>('DRIVER');
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserBusId, setNewUserBusId] = useState('');
  const [newUserLicense, setNewUserLicense] = useState('');
  const [newUserDept, setNewUserDept] = useState('Transport Operations');
  const [creatingUser, setCreatingUser] = useState(false);

  const loadLiveTracking = useCallback(async (silent = false) => {
    if (!silent) setLiveLoading(true);
    try {
      const res = await api.getAdminLiveTracking();
      if (Array.isArray(res?.data)) {
        setLiveTrackingList(res.data);
        setSelectedTrackBusId(prev => prev ?? res.data[0]?.bus?.id ?? null);
      }
    } catch (err: any) {
      if (!silent) Alert.alert('Tracking Error', err?.message || 'Could not load live bus tracking.');
    } finally {
      if (!silent) setLiveLoading(false);
    }
  }, []);

  const loadDashboard = useCallback(async (silent = false) => {
    try {
      const res = await api.getAdminDashboard();
      if (res?.data) setDash(res.data);
    } catch (err: any) {
      if (!silent) Alert.alert('Error', err?.message || 'Could not load admin dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
    loadLiveTracking(true);
    const poll = setInterval(() => {
      loadDashboard(true);
      if (tab === 'LIVE_TRACKING') {
        loadLiveTracking(true);
      }
    }, 5000);
    return () => clearInterval(poll);
  }, [loadDashboard, loadLiveTracking, tab]);

  const stats = dash?.stats || {};
  const receipts: FeeReceipt[] = dash?.receipts || [];
  const staffList: any[] = dash?.staffList || [];
  const studentsList: any[] = dash?.studentsList || [];
  const driversList: any[] = dash?.driversList || [];
  const coordinatorsList: any[] = dash?.coordinatorsList || [];
  const parentsList: any[] = dash?.parentsList || [];
  const buses: Bus[] = dash?.buses || [];
  const routes: Route[] = dash?.routes || [];
  const staticCollegeFee: number = dash?.staticCollegeFee ?? STATIC_COLLEGE_FEE;
  const coordPermsList: any[] = dash?.coordinatorPermissions || [];
  const breakdowns: BreakdownReport[] = dash?.breakdowns || [];

  const filteredReceipts = receipts.filter(r =>
    approvalFilter === 'ALL' ? true : r.status === approvalFilter
  );
  const filteredStaffApprovals = staffList.filter(s =>
    approvalFilter === 'ALL' ? true : s.transport_status === approvalFilter
  );

  const filteredDirectory = useMemo(() => {
    let source: any[] = [];
    if (dirTab === 'STUDENTS') source = studentsList;
    else if (dirTab === 'STAFF') source = staffList;
    else if (dirTab === 'DRIVERS') source = driversList;
    else if (dirTab === 'COORDINATORS') source = coordinatorsList;
    else source = parentsList;

    const q = dirSearch.trim().toLowerCase();
    let list = source.filter(item => {
      if (dirBusFilter !== 'ALL') {
        if (dirTab === 'PARENTS') {
          const busesArr: string[] = item.assigned_bus_numbers || [];
          if (!busesArr.includes(dirBusFilter)) return false;
        } else if ((item.bus_number || 'Unassigned') !== dirBusFilter) {
          return false;
        }
      }
      if (dirRouteFilter !== 'ALL') {
        if (dirTab === 'PARENTS') {
          const routesArr: string[] = item.assigned_routes || [];
          if (!routesArr.includes(dirRouteFilter)) return false;
        } else if ((item.route_name || 'Unassigned') !== dirRouteFilter) {
          return false;
        }
      }
      if (!q) return true;
      const childrenText = Array.isArray(item.linked_children) ? item.linked_children.join(' ') : '';
      return (
        String(item.full_name || '').toLowerCase().includes(q) ||
        String(item.email || '').toLowerCase().includes(q) ||
        String(item.phone || '').toLowerCase().includes(q) ||
        String(item.parent_name || '').toLowerCase().includes(q) ||
        String(item.parent_phone || '').toLowerCase().includes(q) ||
        String(item.designation || '').toLowerCase().includes(q) ||
        String(item.route_name || '').toLowerCase().includes(q) ||
        String(item.bus_number || '').toLowerCase().includes(q) ||
        childrenText.toLowerCase().includes(q)
      );
    });

    list = [...list].sort((a, b) =>
      dirSortAsc
        ? String(a.full_name || '').localeCompare(String(b.full_name || ''))
        : String(b.full_name || '').localeCompare(String(a.full_name || ''))
    );
    return list;
  }, [dirTab, studentsList, staffList, driversList, coordinatorsList, parentsList, dirSearch, dirSortAsc, dirBusFilter, dirRouteFilter]);

  const handleApproveReceipt = async (id: number, busId?: number | null) => {
    try {
      await api.reviewStudentReceipt(id, 'APPROVED', undefined, busId || buses[0]?.id);
      await loadDashboard(true);
      Alert.alert('Receipt Approved', 'Student transport access is now verified and active.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not approve receipt.');
    }
  };

  const handleApproveStaff = async (id: number, busId?: number | null) => {
    try {
      await api.reviewStaffRequest(id, 'APPROVED', busId || buses[0]?.id);
      await loadDashboard(true);
      Alert.alert('Approved', 'Staff transport request approved.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not approve staff request.');
    }
  };

  const openRejectModal = (kind: 'RECEIPT' | 'STAFF', id: number) => {
    setRejectTarget({ kind, id });
    setRejectModalOpen(true);
  };

  const confirmReject = async () => {
    if (!rejectTarget) return;
    try {
      if (rejectTarget.kind === 'RECEIPT') {
        await api.reviewStudentReceipt(rejectTarget.id, 'REJECTED', rejectReason);
      } else {
        await api.reviewStaffRequest(rejectTarget.id, 'REJECTED', undefined, rejectReason);
      }
      setRejectModalOpen(false);
      setRejectTarget(null);
      await loadDashboard(true);
      Alert.alert('Rejected', 'Rejection notification sent to user.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not reject request.');
    }
  };

  const handleToggleCoordPerm = async (
    coordinatorUserId: number,
    key: keyof Omit<CoordinatorPermissions, 'id' | 'coordinator_user_id' | 'updated_at'>,
    val: boolean
  ) => {
    try {
      await api.updateCoordinatorPermissions(coordinatorUserId, { [key]: val });
      await loadDashboard(true);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update permission.');
    }
  };

  const openAddBusModal = () => {
    const defaultRt = routes[0] || null;
    setNewBusNumber('');
    setNewBusRegNumber('');
    setNewBusModel('Tata Starbus');
    setNewBusCapacity('50');
    setNewStudentSeats('42');
    setNewStaffSeats('8');
    setNewBusCreateRoute(false);
    setNewBusRouteId(defaultRt ? String(defaultRt.id) : '');
    setNewBusRouteName('');
    setNewBusRouteCity('');
    setNewBusPickupStops('Stop 1\nStop 2');
    setNewBusDropPoint(
      defaultRt?.primary_drop_point || defaultRt?.end_point || 'SGI Main Campus Gate (Atigre)'
    );
    const defaultPickups = defaultRt ? getDirectionalStops(defaultRt, 'TO_COLLEGE') : [];
    setNewBusPickupPreview(defaultPickups[0]?.stop_name || '');
    setNewBusStudentFee(String(defaultRt?.bus_fee ?? 14500));
    setNewBusDriverId('');
    setNewBusCoordId('');
    setAddBusOpen(true);
  };

  const handleCreateBus = async () => {
    if (!newBusNumber.trim()) {
      Alert.alert('Required', 'Please enter a bus number.');
      return;
    }
    const parsedStudentFee = Number(newBusStudentFee);
    if (isNaN(parsedStudentFee) || parsedStudentFee <= 0) {
      Alert.alert('Invalid Fee', 'Please enter a valid positive Student Fee.');
      return;
    }

    try {
      let resolvedRouteId: number | null = newBusRouteId ? Number(newBusRouteId) : null;

      if (newBusCreateRoute) {
        if (!newBusRouteName.trim()) {
          Alert.alert('Required', 'Please enter a route name.');
          return;
        }
        const dropCheck = validateSingleDropPoint(newBusDropPoint);
        if (!dropCheck.valid) {
          Alert.alert('Invalid Drop Point', dropCheck.error || 'Only one drop point is allowed.');
          return;
        }
        const stopLines = newBusPickupStops
          .split(/\n|,/)
          .map(s => s.trim())
          .filter(Boolean);
        if (stopLines.length < 1) {
          Alert.alert('Required', 'Please enter at least 1 pickup point for the new route.');
          return;
        }
        const stopsPayload = stopLines.map((name, idx) => ({
          stop_name: name,
          latitude: 16.7032 + idx * 0.01,
          longitude: 74.2435 + idx * 0.03,
          eta_from_start_mins: idx * 12
        }));
        const createdRt = await api.createRoute({
          route_name: newBusRouteName.trim(),
          city: newBusRouteCity.trim() || undefined,
          distance_km: 20,
          bus_fee: parsedStudentFee,
          primary_drop_point: dropCheck.value,
          end_point: dropCheck.value,
          stops: stopsPayload
        });
        resolvedRouteId = createdRt?.data?.id ?? null;
      } else if (resolvedRouteId) {
        // Update existing route fees if modified
        await api.updateRoute(resolvedRouteId, {
          bus_fee: parsedStudentFee
        });
      }

      await api.createBus({
        bus_number: newBusNumber.trim(),
        registration_number: newBusRegNumber.trim() || newBusNumber.trim(),
        model: newBusModel.trim() || 'Tata Starbus',
        capacity: Number(newBusCapacity) || 50,
        student_seats: Number(newStudentSeats) || 42,
        staff_seats: Number(newStaffSeats) || 8,
        route_id: resolvedRouteId,
        driver_user_id: newBusDriverId ? Number(newBusDriverId) : null,
        coordinator_user_id: newBusCoordId ? Number(newBusCoordId) : null
      });

      setAddBusOpen(false);
      setNewBusNumber('');
      await loadDashboard(true);
      Alert.alert('Bus Added', 'New bus created with route, fees, and assignments.');
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not create bus.');
    }
  };

  const openAllocateBusModal = (bus: Bus) => {
    if (bus.is_allocated || bus.route_id) {
      Alert.alert(
        'Already Allocated',
        `Bus ${bus.bus_number} is already allocated. Deallocate it first before reassigning.`
      );
      return;
    }
    const defaultRt = routes[0] || null;
    setAllocBusModal(bus);
    setAllocRouteId(defaultRt ? String(defaultRt.id) : '');
    setAllocDriverId(bus.driver_user_id ? String(bus.driver_user_id) : '');
    setAllocCoordId(bus.coordinator_user_id ? String(bus.coordinator_user_id) : '');
    setAllocStudentFee(String(defaultRt?.bus_fee ?? 14500));
  };

  const handleConfirmAllocateBus = async () => {
    if (!allocBusModal) return;
    if (!allocRouteId) {
      Alert.alert('Required', 'Please select a route to allocate.');
      return;
    }
    try {
      const res = await api.allocateBus(allocBusModal.id, {
        route_id: Number(allocRouteId),
        driver_user_id: allocDriverId ? Number(allocDriverId) : null,
        coordinator_user_id: allocCoordId ? Number(allocCoordId) : null,
        student_fee: Number(allocStudentFee) || undefined
      });
      setAllocBusModal(null);
      await loadDashboard(true);
      Alert.alert('Bus Allocated', res?.message || 'Bus allocated successfully.');
    } catch (err: any) {
      Alert.alert('Allocation Conflict', err?.message || 'Could not allocate bus.');
    }
  };

  const handleDeallocateBus = (bus: Bus) => {
    Alert.alert(
      'Deallocate Bus',
      `Deallocate Bus ${bus.bus_number} from its route, driver, and coordinator?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Deallocate',
          style: 'destructive',
          onPress: async () => {
            try {
              const res = await api.deallocateBus(bus.id);
              await loadDashboard(true);
              Alert.alert('Deallocated', res?.message || 'Bus is now unallocated and available.');
            } catch (err: any) {
              Alert.alert('Error', err?.message || 'Could not deallocate bus.');
            }
          }
        }
      ]
    );
  };

  const handleDeleteBus = (bus: Bus) => {
    Alert.alert('Delete Bus', `Remove ${bus.bus_number} from fleet?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteBus(bus.id);
            await loadDashboard(true);
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not delete bus.');
          }
        }
      }
    ]);
  };

  const openAddRouteModal = () => {
    setEditingRouteId(null);
    setRouteNameInput('');
    setRouteDistanceInput('20');
    setRouteBusFeeInput('14500');
    setRoutePrimaryDropInput('SGI Main Campus Gate (Atigre)');
    setRouteStopsInput('Village Stop 1\nMain Chowk');
    setRouteModalOpen(true);
  };

  const openEditRouteModal = (rt: Route) => {
    setEditingRouteId(rt.id);
    setRouteNameInput(rt.route_name);
    setRouteDistanceInput(String(rt.distance_km || 0));
    setRouteBusFeeInput(String(rt.bus_fee ?? 14500));
    const orderedStops = [...(rt.stops || [])].sort((a, b) => a.stop_order - b.stop_order);
    const primaryDrop =
      rt.primary_drop_point || rt.end_point || orderedStops[orderedStops.length - 1]?.stop_name || '';
    setRoutePrimaryDropInput(primaryDrop);
    const pickupOnly = orderedStops.filter(
      (s, idx) => !(idx === orderedStops.length - 1 && s.stop_name.toLowerCase() === primaryDrop.toLowerCase())
    );
    setRouteStopsInput((pickupOnly.length > 0 ? pickupOnly : orderedStops).map(s => s.stop_name).join('\n'));
    setRouteModalOpen(true);
  };

  const handleSaveRoute = async () => {
    const cleanName = routeNameInput.trim();
    const dropCheck = validateSingleDropPoint(routePrimaryDropInput);
    const stopLines = routeStopsInput
      .split(/\n|,/)
      .map(s => s.trim())
      .filter(Boolean);
    const busFee = Number(routeBusFeeInput);

    if (!cleanName) {
      Alert.alert('Required', 'Please enter a route name.');
      return;
    }
    if (!dropCheck.valid) {
      Alert.alert('Invalid Primary Drop Point', dropCheck.error || 'Only one primary drop point is allowed.');
      return;
    }
    if (stopLines.length < 1) {
      Alert.alert('Required', 'Please enter at least 1 pickup stop.');
      return;
    }
    if (isNaN(busFee) || busFee <= 0) {
      Alert.alert('Invalid Fee', 'Please enter a valid positive student bus fee for this route.');
      return;
    }

    const existingRoute = editingRouteId ? routes.find(r => r.id === editingRouteId) : null;
    const stopsPayload = stopLines.map((name, idx) => {
      const prevStop = existingRoute?.stops?.find(s => s.stop_name === name);
      return {
        id: prevStop?.id,
        stop_name: name,
        latitude: prevStop?.latitude ?? 16.7032 + idx * 0.01,
        longitude: prevStop?.longitude ?? 74.2435 + idx * 0.03,
        eta_from_start_mins: prevStop?.eta_from_start_mins ?? idx * 12
      };
    });

    try {
      if (editingRouteId) {
        await api.updateRoute(editingRouteId, {
          route_name: cleanName,
          distance_km: Number(routeDistanceInput) || 0,
          bus_fee: busFee,
          primary_drop_point: dropCheck.value,
          end_point: dropCheck.value,
          stops: stopsPayload
        });
        Alert.alert('Route Updated', 'Route, drop point, and student bus fee updated.');
      } else {
        await api.createRoute({
          route_name: cleanName,
          distance_km: Number(routeDistanceInput) || 0,
          bus_fee: busFee,
          primary_drop_point: dropCheck.value,
          end_point: dropCheck.value,
          stops: stopsPayload
        });
        Alert.alert('Route Created', 'New route added with student bus fee.');
      }
      setRouteModalOpen(false);
      await loadDashboard(true);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not save route.');
    }
  };

  const openChangeDriverModal = (bus: Bus) => {
    setDriverModalBus(bus);
    setSelectedDriverId(bus.driver_user_id ?? null);
  };

  const handleSaveDriverAssignment = async () => {
    if (!driverModalBus) return;
    try {
      const res = await api.changeBusDriver(driverModalBus.id, selectedDriverId);
      setDriverModalBus(null);
      await loadDashboard(true);
      Alert.alert('Driver Updated', res?.message || 'Driver assignment saved.');
    } catch (err: any) {
      Alert.alert('Assignment Conflict', err?.message || 'Could not assign driver.');
    }
  };

  const openChangeCoordModal = (bus: Bus) => {
    setCoordModalBus(bus);
    setSelectedCoordId(bus.coordinator_user_id ?? null);
  };

  const openEditBusModal = (bus: Bus) => {
    setEditingBus(bus);
    setEditBusRegNumber(bus.registration_number || bus.bus_number || '');
    setEditBusModel(bus.model || '');
    setEditBusCapacity(String(bus.capacity || 50));
    setEditBusStudentSeats(String(bus.student_seats ?? 42));
    setEditBusStaffSeats(String(bus.staff_seats ?? 8));
    setEditBusRouteId(String(bus.route_id ?? routes[0]?.id ?? 1));
    setEditBusActive(Boolean(bus.is_active));
  };

  const handleSaveEditBus = async () => {
    if (!editingBus) return;
    try {
      await api.updateBus(editingBus.id, {
        registration_number: editBusRegNumber.trim() || editingBus.registration_number || editingBus.bus_number,
        model: editBusModel.trim() || editingBus.model,
        capacity: Number(editBusCapacity) || 50,
        student_seats: Number(editBusStudentSeats) || 42,
        staff_seats: Number(editBusStaffSeats) || 8,
        route_id: Number(editBusRouteId) || null,
        is_active: editBusActive
      });
      setEditingBus(null);
      await loadDashboard(true);
      Alert.alert('Bus Updated', 'Bus details, route, and active status updated.');
    } catch (err: any) {
      Alert.alert('Update Failed', err?.message || 'Could not update bus.');
    }
  };

  const openAssignUserModal = (item: any, role: 'DRIVER' | 'COORDINATOR') => {
    setAssignUserModal({
      userId: item.user_id || item.id,
      name: item.full_name,
      role,
      currentBusId: item.assigned_bus_id ?? null
    });
    setAssignUserBusId(item.assigned_bus_id ? String(item.assigned_bus_id) : '');
  };

  const handleSaveUserBusAssignment = async () => {
    if (!assignUserModal) return;
    try {
      await api.updateUser(assignUserModal.userId, {
        assigned_bus_id: assignUserBusId ? Number(assignUserBusId) : null
      });
      setAssignUserModal(null);
      await loadDashboard(true);
      Alert.alert(
        'Assignment Updated',
        assignUserBusId
          ? `${assignUserModal.name} assigned to selected bus.`
          : `${assignUserModal.name} unassigned from bus.`
      );
    } catch (err: any) {
      Alert.alert('Assignment Conflict', err?.message || 'Could not update bus assignment.');
    }
  };

  const handleSaveCoordAssignment = async () => {
    if (!coordModalBus) return;
    try {
      const res = await api.changeBusCoordinator(coordModalBus.id, selectedCoordId);
      setCoordModalBus(null);
      await loadDashboard(true);
      Alert.alert('Coordinator Updated', res?.message || 'Coordinator assignment saved.');
    } catch (err: any) {
      Alert.alert('Assignment Conflict', err?.message || 'Could not assign coordinator.');
    }
  };

  const loadAssignedBusesReport = useCallback(async () => {
    setReportLoading(true);
    try {
      const res = await api.getAssignedBusesReport();
      if (res?.data) setAssignedBusesReport(res.data);
    } catch (err: any) {
      Alert.alert('Report Error', err?.message || 'Could not load assigned buses report.');
    } finally {
      setReportLoading(false);
    }
  }, []);

  const handleGenerateBusWiseReport = async (targetBusId?: number | null) => {
    const idToFetch = targetBusId ?? reportBusId ?? buses[0]?.id;
    if (!idToFetch) {
      Alert.alert('Select Bus', 'Please select a bus number first.');
      return;
    }
    setReportBusId(idToFetch);
    setReportLoading(true);
    try {
      const res = await api.getBusWiseReport(idToFetch);
      if (res?.data) setBusWiseReport(res.data);
    } catch (err: any) {
      Alert.alert('Report Error', err?.message || 'Could not generate bus-wise report.');
    } finally {
      setReportLoading(false);
    }
  };

  const handleExportReport = async (kind: 'ASSIGNED_BUSES' | 'BUS_WISE') => {
    try {
      const res =
        kind === 'ASSIGNED_BUSES'
          ? await api.exportAssignedBusesReport()
          : await api.exportBusWiseReport(reportBusId || buses[0]?.id || 1);
      if (res?.csv) {
        await Share.share({
          title: res.filename || 'Report.csv',
          message: res.csv
        });
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err?.message || 'Could not export report.');
    }
  };

  const handleDeleteRoute = (rt: Route) => {
    Alert.alert('Delete Route', `Delete "${rt.route_name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteRoute(rt.id);
            await loadDashboard(true);
          } catch (err: any) {
            Alert.alert('Error', err?.message || 'Could not delete route.');
          }
        }
      }
    ]);
  };

  const handleToggleUserActive = async (userId: number, currentActive: boolean) => {
    try {
      await api.updateUser(userId, { is_active: !currentActive });
      await loadDashboard(true);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update user status.');
    }
  };

  const handleUpdateBreakdownStatus = async (id: number, status: 'IN_PROGRESS' | 'RESOLVED') => {
    try {
      await api.updateBreakdownStatus(id, status);
      await loadDashboard(true);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Could not update breakdown.');
    }
  };

  const pendingApprovalsCount = stats.pendingApprovals ?? 0;

  if (loading && !dash) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Header
        title="Transport Administration"
        subtitle="Admin Control Center • Live Database Metrics"
        role="ADMIN"
        onLogoutPress={onLogout}
      />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Live Calculated Database Statistics (8 Cards) */}
        <View style={styles.metricsGrid}>
          <View style={styles.metricCard}>
            <Text style={styles.metricIcon}>🎓</Text>
            <Text style={styles.metricVal}>{stats.students ?? 0}</Text>
            <Text style={styles.metricLabel}>Total Students</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricIcon}>👔</Text>
            <Text style={styles.metricVal}>{stats.staff ?? 0}</Text>
            <Text style={styles.metricLabel}>Total Staff</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricIcon}>👨‍👩‍👧</Text>
            <Text style={styles.metricVal}>{stats.parents ?? 0}</Text>
            <Text style={styles.metricLabel}>Total Parents</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricIcon}>💺</Text>
            <Text style={styles.metricVal}>
              {stats.totalCapacity ?? (stats.totalStudentSeats ?? 0) + (stats.totalStaffSeats ?? 0)}
            </Text>
            <Text style={styles.metricLabel}>Total Seats</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricIcon}>🚌</Text>
            <Text style={styles.metricVal}>{stats.buses ?? 0}</Text>
            <Text style={styles.metricLabel}>Total Buses</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricIcon}>🧑‍✈️</Text>
            <Text style={styles.metricVal}>{stats.drivers ?? 0}</Text>
            <Text style={styles.metricLabel}>Total Drivers</Text>
          </View>
          <View style={styles.metricCard}>
            <Text style={styles.metricIcon}>📋</Text>
            <Text style={styles.metricVal}>{stats.coordinators ?? 0}</Text>
            <Text style={styles.metricLabel}>Total Coordinators</Text>
          </View>
          <View style={[styles.metricCard, { backgroundColor: '#E8F5E9', borderColor: '#A5D6A7' }]}>
            <Text style={styles.metricIcon}>🟢</Text>
            <Text style={[styles.metricVal, { color: '#2E7D32' }]}>{stats.activeTrips ?? 0}</Text>
            <Text style={styles.metricLabel}>Active Trips</Text>
          </View>
        </View>

        {/* Admin Navigation Tabs */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabScroll}>
          {(
            [
              { key: 'APPROVALS', label: `✅ Approvals (${pendingApprovalsCount})` },
              { key: 'LIVE_TRACKING', label: `🗺️ Live Tracking (${stats.activeTrips ?? 0})` },
              { key: 'BUS_ROUTE', label: `🚌 Bus & Route (${buses.length})` },
              { key: 'DIRECTORY', label: '📋 Users & Assignments' },
              { key: 'REPORTS', label: '📊 Reports' },
              { key: 'PERMISSIONS', label: '🛡️ Permissions' },
              { key: 'COMPLAINTS', label: `📝 Complaints (${stats.pendingComplaints ?? stats.openComplaints ?? 0})` },
              { key: 'ANNOUNCEMENTS', label: '📣 Notices' },
              { key: 'BREAKDOWNS', label: `🚨 Breakdowns (${stats.activeBreakdowns ?? 0})` }
            ] as const
          ).map(t => (
            <TouchableOpacity
              key={t.key}
              style={[styles.adminTab, tab === t.key && styles.adminTabActive]}
              onPress={() => {
                setTab(t.key);
                if (t.key === 'REPORTS') {
                  loadAssignedBusesReport();
                } else if (t.key === 'LIVE_TRACKING') {
                  loadLiveTracking();
                }
              }}
            >
              <Text style={[styles.adminTabText, tab === t.key && styles.adminTabTextActive]}>
                {t.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* TAB 1: APPROVALS (Student Receipts + Staff Transport) */}
        {tab === 'APPROVALS' && (
          <View>
            <Text style={styles.sectionHeader}>Approvals Management</Text>
            <Text style={styles.sectionSub}>
              Review student fee receipts, staff transport requests, and Staff payment settings.
            </Text>

            {/* Staff Fee Payment & Salary Settings */}
            <View style={styles.card}>
              <Text style={styles.subSectionTitle}>Staff Registration Payment Settings</Text>
              <View style={[styles.rowBetween, { marginTop: 6 }]}>
                <Text style={styles.detailLine}>Fee Payment Setting (Required for Staff Reg)</Text>
                <Switch
                  value={dash?.systemSettings?.staff_fee_payment_enabled !== false}
                  onValueChange={async val => {
                    try {
                      await api.updateAdminSettings({ staff_fee_payment_enabled: val });
                      await loadDashboard(true);
                    } catch (err: any) {
                      Alert.alert('Error', err?.message || 'Could not update setting.');
                    }
                  }}
                />
              </View>
              <View style={[styles.rowBetween, { marginTop: 6 }]}>
                <Text style={styles.detailLine}>Salary Deduction Form (Show/Require on Reg)</Text>
                <Switch
                  value={dash?.systemSettings?.staff_salary_deduction_enabled !== false}
                  onValueChange={async val => {
                    try {
                      await api.updateAdminSettings({ staff_salary_deduction_enabled: val });
                      await loadDashboard(true);
                    } catch (err: any) {
                      Alert.alert('Error', err?.message || 'Could not update setting.');
                    }
                  }}
                />
              </View>
            </View>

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

            <Text style={styles.subSectionTitle}>Student Fee Receipts ({filteredReceipts.length})</Text>
            {filteredReceipts.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No student fee receipts in this status.</Text>
              </View>
            ) : (
              filteredReceipts.map(r => (
                <View key={r.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{r.student_name}</Text>
                      <Text style={styles.cardMeta}>
                        {r.receipt_number || `RCPT-${r.id}`} • {r.student_email} • {r.student_phone}
                      </Text>
                    </View>
                    <StatusBadge status={r.status} />
                  </View>

                  <View style={styles.detailBox}>
                    <Text style={styles.detailLine}>
                      • College Fee: ₹{Number(r.college_fee ?? staticCollegeFee).toLocaleString()} + Bus Fee: ₹
                      {Number(r.bus_fee ?? 0).toLocaleString()}
                    </Text>
                    <Text style={styles.detailLine}>
                      • Total Fee: ₹{Number(r.amount).toLocaleString()} ({r.term_semester || r.academic_year})
                    </Text>
                    <Text style={styles.detailLine}>
                      • Bus: {r.bus_number} • Route: {r.route_name || 'Unassigned'}
                    </Text>
                    <Text style={styles.detailLine}>
                      • Direction: {r.trip_direction === 'FROM_COLLEGE' ? 'Reverse (College → Village)' : 'Forward (Village → College)'}
                    </Text>
                    <Text style={styles.detailLine}>
                      • Pickup: {r.pickup_point} → Drop: {r.drop_location || '-'}
                    </Text>
                    <Text style={styles.docLine}>📄 Document: {r.receipt_original_name}</Text>
                    {r.receipt_url && /\.(jpg|jpeg|png|webp)$/i.test(r.receipt_original_name || '') ? (
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => setViewingReceiptUrl(api.getFileUrl(r.receipt_url))}
                      >
                        <Image
                          source={{ uri: api.getFileUrl(r.receipt_url) || undefined }}
                          style={styles.receiptThumb}
                          resizeMode="contain"
                        />
                        <Text style={[styles.docLine, { textAlign: 'center', marginTop: 4 }]}>
                          🔍 Tap to view full receipt image
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  {r.rejection_reason ? (
                    <View style={styles.rejectedBox}>
                      <Text style={styles.rejectedText}>Rejection Reason: {r.rejection_reason}</Text>
                    </View>
                  ) : null}

                  {r.status === 'PENDING' ? (
                    <View>
                      {buses.length > 0 && (
                        <Dropdown
                          label="Assign Bus Before Approval"
                          value={String(
                            selectedBusByReceiptId[r.id] ??
                              r.bus_id ??
                              buses.find(b => b.is_active)?.id ??
                              buses[0]?.id ??
                              ''
                          )}
                          options={buses.map(b => ({
                            label: `${b.bus_number}${b.is_active ? ' (Active)' : ''} • ${b.route_name || 'Route'}`,
                            value: String(b.id)
                          }))}
                          onSelect={val =>
                            setSelectedBusByReceiptId(prev => ({ ...prev, [r.id]: Number(val) }))
                          }
                        />
                      )}
                      <View style={styles.btnRow}>
                        <TouchableOpacity
                          style={styles.approveBtn}
                          onPress={() =>
                            handleApproveReceipt(
                              r.id,
                              selectedBusByReceiptId[r.id] ??
                                r.bus_id ??
                                buses.find(b => b.is_active)?.id ??
                                buses[0]?.id
                            )
                          }
                        >
                          <Text style={styles.btnText}>✓ APPROVE & ASSIGN</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.rejectBtn}
                          onPress={() => openRejectModal('RECEIPT', r.id)}
                        >
                          <Text style={styles.btnText}>✕ REJECT</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : (
                    <View style={styles.rowBetween}>
                      <Text style={styles.reviewedMeta}>
                        Reviewed {r.reviewed_at ? new Date(r.reviewed_at).toLocaleString() : ''}{' '}
                        {r.reviewed_by_name ? `by ${r.reviewed_by_name}` : ''}
                      </Text>
                      {r.status === 'REJECTED' && (
                        <TouchableOpacity
                          style={styles.toggleUserBtn}
                          onPress={async () => {
                            try {
                              await api.allowReceiptReupload(r.id);
                              await loadDashboard(true);
                              Alert.alert('Enabled', 'Student can now upload a corrected receipt once.');
                            } catch (err: any) {
                              Alert.alert('Error', err?.message || 'Could not enable re-upload.');
                            }
                          }}
                        >
                          <Text style={styles.toggleUserText}>Allow Re-upload</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              ))
            )}

            <Text style={[styles.subSectionTitle, { marginTop: 12 }]}>
              Staff Transport Approvals ({filteredStaffApprovals.length})
            </Text>
            {filteredStaffApprovals.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No staff requests in this status.</Text>
              </View>
            ) : (
              filteredStaffApprovals.map(s => (
                <View key={s.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cardTitle}>{s.full_name}</Text>
                      <Text style={styles.cardMeta}>{s.email} • {s.phone}</Text>
                    </View>
                    <StatusBadge status={s.transport_status} />
                  </View>
                  <View style={styles.detailBox}>
                    <Text style={styles.detailLine}>• Bus: {s.bus_number} • Pickup: {s.pickup_point}</Text>
                    <Text style={styles.detailLine}>
                      • Salary Deduction Consent: {s.salary_deduction_consent ? 'Yes' : 'No'}
                    </Text>
                  </View>
                  {s.transport_status === 'PENDING' && (
                    <View>
                      {buses.length > 0 && (
                        <Dropdown
                          label="Assign Bus Before Approval"
                          value={String(
                            selectedBusByStaffId[s.id] ??
                              s.assigned_bus_id ??
                              buses.find(b => b.is_active)?.id ??
                              buses[0]?.id ??
                              ''
                          )}
                          options={buses.map(b => ({
                            label: `${b.bus_number}${b.is_active ? ' (Active)' : ''} • ${b.route_name || 'Route'}`,
                            value: String(b.id)
                          }))}
                          onSelect={val =>
                            setSelectedBusByStaffId(prev => ({ ...prev, [s.id]: Number(val) }))
                          }
                        />
                      )}
                      <View style={styles.btnRow}>
                        <TouchableOpacity
                          style={styles.approveBtn}
                          onPress={() =>
                            handleApproveStaff(
                              s.id,
                              selectedBusByStaffId[s.id] ??
                                s.assigned_bus_id ??
                                buses.find(b => b.is_active)?.id ??
                                buses[0]?.id
                            )
                          }
                        >
                          <Text style={styles.btnText}>✓ APPROVE STAFF</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.rejectBtn}
                          onPress={() => openRejectModal('STAFF', s.id)}
                        >
                          <Text style={styles.btnText}>✕ REJECT</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        )}

        {/* TAB 2: LIVE BUS TRACKING & ETA MONITOR */}
        {tab === 'LIVE_TRACKING' && (
          <View>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.sectionHeader}>Live Bus Tracking & ETA Monitor</Text>
                <Text style={styles.sectionSub}>
                  Real-time GPS coordinates, bus speed, remaining distance, and stop-wise ETAs.
                </Text>
              </View>
              <TouchableOpacity style={styles.sortBtn} onPress={() => loadLiveTracking()}>
                <Text style={styles.sortBtnText}>🔄 Refresh</Text>
              </TouchableOpacity>
            </View>

            {liveLoading && liveTrackingList.length === 0 ? (
              <View style={styles.emptyBox}>
                <ActivityIndicator size="small" color={COLORS.primary} />
              </View>
            ) : liveTrackingList.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No buses available to track.</Text>
              </View>
            ) : (
              <>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 8 }}>
                  {liveTrackingList.map(item => {
                    const isSelected = (selectedTrackBusId ?? liveTrackingList[0]?.bus?.id) === item.bus.id;
                    return (
                      <TouchableOpacity
                        key={`track-bus-${item.bus.id}`}
                        style={[
                          styles.chip,
                          isSelected && styles.chipActive,
                          { marginRight: 6, flexDirection: 'row', alignItems: 'center' }
                        ]}
                        onPress={() => setSelectedTrackBusId(item.bus.id)}
                      >
                        <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>
                          {item.isLive ? '🟢 ' : '⏸️ '}
                          {item.bus.bus_number}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {(() => {
                  const selected =
                    liveTrackingList.find(item => item.bus.id === selectedTrackBusId) ||
                    liveTrackingList[0];
                  if (!selected) return null;
                  const refTrip = selected.activeTrip || selected.lastKnownTrip || null;

                  return (
                    <>
                      <LiveMap
                        busNumber={selected.bus.bus_number}
                        routeName={selected.bus.route_name || 'Unassigned Route'}
                        stops={selected.route?.stops || []}
                        activeTrip={refTrip}
                        userDropPoint={selected.bus.drop_point}
                        etaMinutes={selected.etaToDestinationMins}
                        distanceKm={selected.remainingDistanceKm}
                        traveledKm={selected.traveledKm}
                        trailPoints={selected.trailPoints || []}
                        showMapWhenInactive={true}
                        onRefresh={() => loadLiveTracking()}
                      />

                      <View style={styles.card}>
                        <View style={styles.cardTop}>
                          <Text style={styles.busNumText}>
                            {selected.isLive ? '🟢 Live GPS Active' : '⏸️ Last Known Location'}
                          </Text>
                          <StatusBadge
                            status={selected.isLive ? 'ACTIVE' : 'PENDING'}
                            label={selected.isLive ? 'LIVE' : refTrip ? 'LAST KNOWN' : 'NO GPS YET'}
                          />
                        </View>
                        <View style={styles.detailBox}>
                          <Text style={styles.detailLine}>
                            • Driver: {selected.bus.driver_name} {selected.bus.driver_phone ? `(${selected.bus.driver_phone})` : ''}
                          </Text>
                          <Text style={styles.detailLine}>
                            • Coordinator: {selected.bus.coordinator_name} {selected.bus.coordinator_phone ? `(${selected.bus.coordinator_phone})` : ''}
                          </Text>
                          <Text style={styles.detailLine}>
                            • Seats Used: {(selected.bus.assigned_students_count ?? 0) + (selected.bus.assigned_staff_count ?? 0)} / {selected.bus.capacity} ({selected.bus.assigned_students_count ?? 0} students, {selected.bus.assigned_staff_count ?? 0} staff)
                          </Text>
                          {refTrip ? (
                            <>
                              <Text style={styles.detailLine}>
                                • GPS: {Number(refTrip.current_lat).toFixed(5)}°N, {Number(refTrip.current_lng).toFixed(5)}°E • Speed: {Math.round(refTrip.current_speed || 0)} km/h
                              </Text>
                              <Text style={styles.detailLine}>
                                • Last Updated: {refTrip.last_updated ? new Date(refTrip.last_updated).toLocaleString() : 'N/A'}
                              </Text>
                              <Text style={styles.detailLine}>
                                • Next Stop: {selected.nextStopName || 'N/A'}{' '}
                                {selected.etaToNextStopMins != null ? `(~${selected.etaToNextStopMins} mins)` : ''}
                              </Text>
                              <Text style={styles.detailLine}>
                                • Remaining Distance: {selected.remainingDistanceKm != null ? `${selected.remainingDistanceKm} km` : 'N/A'} • ETA to Drop: {selected.etaToDestinationMins != null ? `~${selected.etaToDestinationMins} mins` : 'N/A'}
                              </Text>
                            </>
                          ) : (
                            <Text style={styles.cardMeta}>
                              No GPS coordinates recorded yet for this bus. Tracking begins automatically when the Driver starts a trip.
                            </Text>
                          )}
                        </View>

                        {Array.isArray(selected.stopEtas) && selected.stopEtas.length > 0 && (
                          <View style={{ marginTop: 8 }}>
                            <Text style={styles.subSectionTitle}>Stop-wise Distance & ETA</Text>
                            {selected.stopEtas.map((se: any) => (
                              <View key={`se-${se.stop_order}-${se.stop_name}`} style={styles.rowBetween}>
                                <Text style={styles.routeStopLine}>
                                  {se.stop_order}. {se.stop_name}
                                </Text>
                                <Text style={styles.cardMeta}>
                                  {se.distance_km} km • ~{se.eta_mins} min
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </View>
                    </>
                  );
                })()}
              </>
            )}
          </View>
        )}

        {/* TAB 3: COMBINED BUS & ROUTE MANAGEMENT */}
        {tab === 'BUS_ROUTE' && (
          <View>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.sectionHeader}>Bus & Route Management</Text>
                <Text style={styles.sectionSub}>
                  Unified fleet, route, fee, driver & coordinator allocation center.
                </Text>
              </View>
              <TouchableOpacity style={styles.addBtn} onPress={openAddBusModal}>
                <Text style={styles.addBtnText}>+ Add New Bus</Text>
              </TouchableOpacity>
            </View>

            {/* Combined Bus and Route Table */}
            <View style={styles.card}>
              <Text style={styles.subSectionTitle}>Combined Bus & Route Table</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={true} style={{ marginTop: 8 }}>
                <View style={[styles.tableWrap, { minWidth: 1120 }]}>
                  <View style={styles.tableHeaderRow}>
                    <Text style={[styles.tableHeaderCell, { width: 115 }]}>Bus Number</Text>
                    <Text style={[styles.tableHeaderCell, { width: 170 }]}>Route Name</Text>
                    <Text style={[styles.tableHeaderCell, { width: 170 }]}>Pickup Points</Text>
                    <Text style={[styles.tableHeaderCell, { width: 135 }]}>Drop Point</Text>
                    <Text style={[styles.tableHeaderCell, { width: 85 }]}>Student Fee</Text>
                    <Text style={[styles.tableHeaderCell, { width: 115 }]}>Driver Name</Text>
                    <Text style={[styles.tableHeaderCell, { width: 120 }]}>Coordinator</Text>
                    <Text style={[styles.tableHeaderCell, { width: 95 }]}>Status</Text>
                    <Text style={[styles.tableHeaderCell, { width: 210 }]}>Actions</Text>
                  </View>
                  {buses.length === 0 ? (
                    <View style={styles.tableEmptyRow}>
                      <Text style={styles.emptyText}>No buses registered yet.</Text>
                    </View>
                  ) : (
                    buses.map((b, idx) => {
                      const isAllocated = Boolean(b.is_allocated || b.route_id);
                      const pickupText =
                        Array.isArray(b.pickup_points) && b.pickup_points.length > 0
                          ? b.pickup_points.join(', ')
                          : '-';
                      const studentFeeVal = b.student_fee ?? 0;

                      return (
                        <View
                          key={`br-row-${b.id}`}
                          style={[
                            styles.tableRow,
                            { alignItems: 'center' },
                            idx % 2 === 1 && styles.tableRowAlt
                          ]}
                        >
                          <Text style={[styles.tableCellName, { width: 115 }]} numberOfLines={2}>
                            🚌 {b.bus_number}
                            {b.registration_number && b.registration_number !== b.bus_number
                              ? `\n${b.registration_number}`
                              : ''}
                          </Text>
                          <Text style={[styles.tableCellSmall, { width: 170 }]} numberOfLines={2}>
                            {b.route_name || 'Unassigned'}
                          </Text>
                          <Text style={[styles.tableCellSmall, { width: 170 }]} numberOfLines={2}>
                            {pickupText}
                          </Text>
                          <Text style={[styles.tableCellSmall, { width: 135 }]} numberOfLines={2}>
                            {b.drop_point || '-'}
                          </Text>
                          <Text style={[styles.tableCellPhone, { width: 85 }]}>
                            {isAllocated ? `₹${Number(studentFeeVal).toLocaleString()}` : '-'}
                          </Text>
                          <Text style={[styles.tableCellSmall, { width: 115 }]} numberOfLines={1}>
                            {b.driver_name || 'Unassigned'}
                          </Text>
                          <Text style={[styles.tableCellSmall, { width: 120 }]} numberOfLines={1}>
                            {b.coordinator_name || 'Unassigned'}
                          </Text>
                          <View style={{ width: 95, paddingRight: 4 }}>
                            <StatusBadge
                              status={isAllocated ? 'APPROVED' : 'PENDING'}
                              label={isAllocated ? 'Allocated' : 'Unallocated'}
                            />
                          </View>
                          <View style={{ width: 210, flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                            {isAllocated ? (
                              <TouchableOpacity
                                style={styles.tableActionWarn}
                                onPress={() => handleDeallocateBus(b)}
                              >
                                <Text style={styles.tableActionWarnText}>Deallocate</Text>
                              </TouchableOpacity>
                            ) : (
                              <TouchableOpacity
                                style={styles.tableActionPrimary}
                                onPress={() => openAllocateBusModal(b)}
                              >
                                <Text style={styles.tableActionPrimaryText}>Allocate</Text>
                              </TouchableOpacity>
                            )}
                            <TouchableOpacity
                              style={styles.tableActionBtn}
                              onPress={() => openChangeDriverModal(b)}
                            >
                              <Text style={styles.tableActionText}>Driver</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.tableActionBtn}
                              onPress={() => openChangeCoordModal(b)}
                            >
                              <Text style={styles.tableActionText}>Coord</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.tableActionBtn}
                              onPress={() => openEditBusModal(b)}
                            >
                              <Text style={styles.tableActionText}>Edit</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.tableActionDel}
                              onPress={() => handleDeleteBus(b)}
                            >
                              <Text style={styles.tableActionDelText}>Del</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      );
                    })
                  )}
                </View>
              </ScrollView>
            </View>

            {/* 3. Route Management inside Combined Section */}
            <View style={[styles.rowBetween, { marginTop: 8, marginBottom: 8 }]}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.subSectionTitle}>🛣️ Route Management ({routes.length})</Text>
                <Text style={styles.cardMeta}>
                  Manage routes, pickup/drop points, and student bus fees.
                </Text>
              </View>
              <TouchableOpacity style={styles.addBtn} onPress={openAddRouteModal}>
                <Text style={styles.addBtnText}>+ Add New Route</Text>
              </TouchableOpacity>
            </View>

            {routes.map(rt => {
              const dirStops = getDirectionalStops(rt, 'TO_COLLEGE');
              const studentFee = Number(rt.bus_fee ?? 14500);
              const routeBuses = buses.filter(b => b.route_id === rt.id);
              const routeStudents = studentsList.filter(s => s.assigned_route_id === rt.id);
              const routeStaff = staffList.filter(st => st.assigned_route_id === rt.id);
              const ridersExpanded = Boolean(expandedRouteRiders[rt.id]);

              return (
                <View key={rt.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.busNumText}>🛣️ {rt.route_name}</Text>
                      <Text style={styles.cardMeta}>
                        {rt.city ? `${rt.city} • ` : ''}{rt.distance_km} km • {dirStops.length} stops
                      </Text>
                    </View>
                    <StatusBadge
                      status={routeBuses.length > 0 ? 'APPROVED' : 'PENDING'}
                      label={routeBuses.length > 0 ? 'ASSIGNED' : 'UNASSIGNED'}
                    />
                  </View>

                  <View style={styles.detailBox}>
                    <Text style={styles.detailLine}>
                      • Assigned Bus:{' '}
                      {routeBuses.length > 0
                        ? routeBuses.map(b => b.bus_number).join(', ')
                        : 'No bus assigned'}
                    </Text>
                    <Text style={styles.detailLine}>
                      • Fixed Drop Point: {rt.primary_drop_point || rt.end_point}
                    </Text>
                    <Text style={styles.detailLine}>
                      • Student Bus Fee: ₹{studentFee.toLocaleString()}
                    </Text>
                    <Text style={styles.detailLine}>
                      • Assigned Riders: {routeStudents.length} Students • {routeStaff.length} Staff
                    </Text>
                  </View>

                  {dirStops.map(st => (
                    <Text key={`${rt.id}-${st.stop_order}-${st.stop_name}`} style={styles.routeStopLine}>
                      {st.stop_order}. {st.stop_name} (+{st.eta_from_start_mins}m)
                    </Text>
                  ))}

                  {(routeStudents.length > 0 || routeStaff.length > 0) && (
                    <View style={{ marginTop: 8 }}>
                      <TouchableOpacity
                        style={styles.sortBtn}
                        onPress={() =>
                          setExpandedRouteRiders(prev => ({ ...prev, [rt.id]: !prev[rt.id] }))
                        }
                      >
                        <Text style={styles.sortBtnText}>
                          {ridersExpanded
                            ? '▲ Hide Assigned Students & Staff'
                            : `▼ View Assigned Students (${routeStudents.length}) & Staff (${routeStaff.length})`}
                        </Text>
                      </TouchableOpacity>
                      {ridersExpanded && (
                        <View style={[styles.detailBox, { marginTop: 6 }]}>
                          {routeStudents.map(s => (
                            <Text key={`rs-${s.id}`} style={styles.detailLine}>
                              🎓 {s.full_name} ({s.fee_status}) • {s.pickup_point} • Bus: {s.bus_number}
                            </Text>
                          ))}
                          {routeStaff.map(st => (
                            <Text key={`rst-${st.id}`} style={styles.detailLine}>
                              👔 {st.full_name} ({st.transport_status}) • {st.pickup_point} • Bus: {st.bus_number}
                            </Text>
                          ))}
                        </View>
                      )}
                    </View>
                  )}

                  <View style={styles.btnRow}>
                    <TouchableOpacity
                      style={styles.toggleUserBtn}
                      onPress={() => openEditRouteModal(rt)}
                    >
                      <Text style={styles.toggleUserText}>✏️ Edit Route & Fees</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.deleteSmallBtn,
                        routeBuses.length > 0 && { opacity: 0.5 }
                      ]}
                      onPress={() => handleDeleteRoute(rt)}
                    >
                      <Text style={styles.deleteSmallText}>Delete Route</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* TAB 4: USERS & ASSIGNMENT MANAGEMENT */}
        {tab === 'DIRECTORY' && (
          <View>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionHeader}>Users & Bus Assignments</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  style={styles.tableActionPrimary}
                  onPress={() => {
                    setNewUserRole('DRIVER');
                    setNewUserName('');
                    setNewUserEmail('');
                    setNewUserPhone('');
                    setNewUserPassword('');
                    setNewUserBusId('');
                    setNewUserLicense('');
                    setNewUserDept('Transport Operations');
                    setCreateUserOpen(true);
                  }}
                >
                  <Text style={styles.tableActionPrimaryText}>+ Create User</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.sortBtn} onPress={() => setDirSortAsc(v => !v)}>
                  <Text style={styles.sortBtnText}>{dirSortAsc ? 'Sort: A → Z' : 'Sort: Z → A'}</Text>
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 8 }}>
              {(
                [
                  { key: 'STUDENTS', label: `Students (${studentsList.length})` },
                  { key: 'STAFF', label: `Staff (${staffList.length})` },
                  { key: 'DRIVERS', label: `Drivers (${driversList.length})` },
                  { key: 'COORDINATORS', label: `Coordinators (${coordinatorsList.length})` },
                  { key: 'PARENTS', label: `Parents (${parentsList.length})` }
                ] as const
              ).map(d => (
                <TouchableOpacity
                  key={d.key}
                  style={[styles.chip, dirTab === d.key && styles.chipActive, { marginRight: 6 }]}
                  onPress={() => setDirTab(d.key)}
                >
                  <Text style={[styles.chipText, dirTab === d.key && styles.chipTextActive]}>
                    {d.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TextInput
              style={styles.searchInput}
              placeholder="Search name, phone, route, parent, or bus number..."
              value={dirSearch}
              onChangeText={setDirSearch}
            />

            {buses.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
                {['ALL', ...buses.map(b => b.bus_number)].map(bn => (
                  <TouchableOpacity
                    key={bn}
                    style={[styles.chip, dirBusFilter === bn && styles.chipActive, { marginRight: 6 }]}
                    onPress={() => setDirBusFilter(bn)}
                  >
                    <Text style={[styles.chipText, dirBusFilter === bn && styles.chipTextActive]}>
                      {bn === 'ALL' ? 'All Buses' : bn}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            {routes.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {['ALL', ...routes.map(r => r.route_name)].map(rn => (
                  <TouchableOpacity
                    key={rn}
                    style={[styles.chip, dirRouteFilter === rn && styles.chipActive, { marginRight: 6 }]}
                    onPress={() => setDirRouteFilter(rn)}
                  >
                    <Text style={[styles.chipText, dirRouteFilter === rn && styles.chipTextActive]}>
                      {rn === 'ALL' ? 'All Routes' : rn.split(':')[0]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}

            {filteredDirectory.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No matching records found.</Text>
              </View>
            ) : (
              filteredDirectory.map(item => {
                const uid = item.user_id || item.id;
                const statusLabel =
                  dirTab === 'STUDENTS'
                    ? item.fee_status
                    : dirTab === 'STAFF'
                    ? item.transport_status
                    : item.is_active
                    ? 'ACTIVE'
                    : 'REJECTED';

                return (
                  <View key={`${dirTab}-${item.id}`} style={styles.card}>
                    <View style={styles.cardTop}>
                      {dirTab === 'STUDENTS' && item.photo_url ? (
                        <Image
                          source={{ uri: api.getFileUrl(item.photo_url) || undefined }}
                          style={styles.dirStudentPhoto}
                        />
                      ) : null}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle}>{item.full_name}</Text>
                        <Text style={styles.cardMeta}>{item.email} • {item.phone}</Text>
                      </View>
                      <StatusBadge
                        status={statusLabel}
                        label={dirTab === 'DRIVERS' || dirTab === 'COORDINATORS' || dirTab === 'PARENTS'
                          ? item.is_active ? 'ACTIVE' : 'INACTIVE'
                          : statusLabel}
                      />
                    </View>
                    <View style={styles.detailBox}>
                      {dirTab !== 'PARENTS' && (
                        <Text style={styles.detailLine}>
                          • Bus: {item.bus_number || 'Unassigned'} • Route: {item.route_name || 'Unassigned'}
                        </Text>
                      )}
                      {dirTab === 'STUDENTS' && (
                        <>
                          <Text style={styles.detailLine}>
                            • Academic Year: {item.academic_year || '2026-2027'} • Direction:{' '}
                            {item.trip_direction === 'FROM_COLLEGE' ? 'Reverse (College → Village)' : 'Forward (Village → College)'}
                          </Text>
                          <Text style={styles.detailLine}>
                            • Pickup: {item.pickup_point} → Drop: {item.drop_location || '-'}
                          </Text>
                          <Text style={styles.detailLine}>
                            • Fees: College ₹{Number(item.college_fee ?? staticCollegeFee).toLocaleString()} + Bus ₹
                            {Number(item.bus_fee ?? 0).toLocaleString()} = Total ₹
                            {Number(item.total_fee ?? 0).toLocaleString()}
                          </Text>
                          <Text style={styles.detailLine}>
                            • Parent: {item.parent_name || 'Not Linked'} ({item.parent_phone || '-'})
                          </Text>
                          <Text style={styles.detailLine}>
                            • Receipt Status: {item.receipt_status || (item.has_receipt ? item.fee_status : 'NOT_UPLOADED')}
                          </Text>
                        </>
                      )}
                      {dirTab === 'STAFF' && (
                        <>
                          <Text style={styles.detailLine}>
                            • Role / Designation: {item.designation || 'Staff'}
                          </Text>
                          <Text style={styles.detailLine}>
                            • Pickup: {item.pickup_point} • Salary Deduction: {item.salary_deduction_consent ? 'Yes' : 'No'}
                          </Text>
                        </>
                      )}
                      {dirTab === 'DRIVERS' && (
                        <Text style={styles.detailLine}>• License: {item.license_number}</Text>
                      )}
                      {dirTab === 'COORDINATORS' && (
                        <Text style={styles.detailLine}>• Department: {item.department}</Text>
                      )}
                      {dirTab === 'PARENTS' && (
                        <>
                          <Text style={styles.detailLine}>
                            • Linked Student(s):{' '}
                            {item.linked_children?.length ? item.linked_children.join(', ') : 'None linked'}
                          </Text>
                          {(item.linked_children_details || []).map((ch: any) => (
                            <Text key={`ch-${ch.student_user_id}`} style={styles.detailLine}>
                              • {ch.student_name}: Bus {ch.bus_number} • {ch.route_name}
                            </Text>
                          ))}
                        </>
                      )}
                    </View>

                    <View style={styles.rowBetween}>
                      <Text style={styles.reviewedMeta}>
                        Account: {item.is_active ? 'Enabled' : 'Disabled'}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {(dirTab === 'DRIVERS' || dirTab === 'COORDINATORS') && (
                          <TouchableOpacity
                            style={styles.tableActionPrimary}
                            onPress={() =>
                              openAssignUserModal(
                                item,
                                dirTab === 'DRIVERS' ? 'DRIVER' : 'COORDINATOR'
                              )
                            }
                          >
                            <Text style={styles.tableActionPrimaryText}>
                              {item.assigned_bus_id ? 'Change Bus' : 'Assign Bus'}
                            </Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={styles.toggleUserBtn}
                          onPress={() => handleToggleUserActive(uid, Boolean(item.is_active))}
                        >
                          <Text style={styles.toggleUserText}>
                            {item.is_active ? 'Deactivate' : 'Activate'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        )}

        {/* TAB 3B: REPORT GENERATION (Assigned Buses & Bus-Wise Reports) */}
        {tab === 'REPORTS' && (
          <View>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text style={styles.sectionHeader}>Admin Report Generation</Text>
                <Text style={styles.sectionSub}>
                  Complete assigned buses report & bus-wise student/parent/staff reports.
                </Text>
              </View>
              <TouchableOpacity
                style={styles.addBtn}
                onPress={() => {
                  const nextOpen = !busWiseOpen;
                  setBusWiseOpen(nextOpen);
                  if (nextOpen && buses.length > 0 && !busWiseReport) {
                    handleGenerateBusWiseReport(reportBusId || buses[0].id);
                  }
                }}
              >
                <Text style={styles.addBtnText}>
                  {busWiseOpen ? 'Hide Bus-Wise' : '📊 Bus-Wise Report'}
                </Text>
              </TouchableOpacity>
            </View>

            {busWiseOpen && (
              <View style={[styles.card, { borderColor: COLORS.primary, borderWidth: 1.5 }]}>
                <Text style={styles.cardTitle}>Bus-Wise Detailed Report</Text>
                <Dropdown
                  label="Select Bus Number"
                  value={String(reportBusId ?? buses[0]?.id ?? '')}
                  options={buses.map(b => ({
                    label: `${b.bus_number} (${b.route_name || 'Unassigned'})`,
                    value: String(b.id)
                  }))}
                  onSelect={val => {
                    const id = Number(val);
                    setReportBusId(id);
                    handleGenerateBusWiseReport(id);
                  }}
                />
                <View style={[styles.btnRow, { marginBottom: 10 }]}>
                  <TouchableOpacity
                    style={[styles.toggleUserBtn, { flex: 1, alignItems: 'center' }]}
                    onPress={() => handleGenerateBusWiseReport(reportBusId || buses[0]?.id)}
                  >
                    <Text style={styles.toggleUserText}>Generate Report</Text>
                  </TouchableOpacity>
                  {busWiseReport && (
                    <TouchableOpacity
                      style={[styles.addBtn, { flex: 1, alignItems: 'center' }]}
                      onPress={() => handleExportReport('BUS_WISE')}
                    >
                      <Text style={styles.addBtnText}>Export CSV</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {reportLoading && <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 10 }} />}

                {busWiseReport && (
                  <View>
                    <View style={styles.detailBox}>
                      <Text style={styles.subSectionTitle}>🚌 Bus Information</Text>
                      <Text style={styles.detailLine}>
                        • Bus: {busWiseReport.busInfo.bus_number} (Reg: {busWiseReport.busInfo.registration_number})
                      </Text>
                      <Text style={styles.detailLine}>
                        • Route: {busWiseReport.busInfo.route_name} (Drop: {busWiseReport.busInfo.primary_drop_point})
                      </Text>
                      <Text style={styles.detailLine}>
                        • Driver: {busWiseReport.busInfo.driver_name} ({busWiseReport.busInfo.driver_phone})
                      </Text>
                      <Text style={styles.detailLine}>
                        • Coordinator: {busWiseReport.busInfo.coordinator_name} ({busWiseReport.busInfo.coordinator_phone})
                      </Text>
                    </View>

                    <Text style={[styles.subSectionTitle, { marginTop: 8 }]}>
                      🎓 Assigned Students ({busWiseReport.students.length})
                    </Text>
                    {busWiseReport.students.length === 0 ? (
                      <View style={styles.emptyBox}>
                        <Text style={styles.emptyText}>No students assigned to this bus.</Text>
                      </View>
                    ) : (
                      busWiseReport.students.map((s: any) => (
                        <View key={`rep-stu-${s.student_user_id}`} style={styles.detailBox}>
                          <Text style={styles.cardTitle}>{s.student_name} ({s.student_phone})</Text>
                          <Text style={styles.detailLine}>
                            • Parent: {s.parent_name} ({s.parent_phone})
                          </Text>
                          <Text style={styles.detailLine}>
                            • Bus: {s.assigned_bus_number} • Route: {s.assigned_route}
                          </Text>
                        </View>
                      ))
                    )}

                    <Text style={[styles.subSectionTitle, { marginTop: 8 }]}>
                      💼 Assigned Staff ({busWiseReport.staff.length})
                    </Text>
                    {busWiseReport.staff.length === 0 ? (
                      <View style={styles.emptyBox}>
                        <Text style={styles.emptyText}>No staff assigned to this bus.</Text>
                      </View>
                    ) : (
                      busWiseReport.staff.map((st: any) => (
                        <View key={`rep-st-${st.staff_user_id}`} style={styles.detailBox}>
                          <Text style={styles.cardTitle}>{st.staff_name} ({st.staff_phone})</Text>
                          <Text style={styles.detailLine}>
                            • Role: {st.designation} • Bus: {st.assigned_bus_number}
                          </Text>
                          <Text style={styles.detailLine}>• Route: {st.assigned_route}</Text>
                        </View>
                      ))
                    )}
                  </View>
                )}
              </View>
            )}

            <View style={[styles.rowBetween, { marginTop: 6 }]}>
              <Text style={styles.subSectionTitle}>Complete Assigned Buses Report ({assignedBusesReport.length})</Text>
              <TouchableOpacity
                style={styles.sortBtn}
                onPress={() => handleExportReport('ASSIGNED_BUSES')}
              >
                <Text style={styles.sortBtnText}>Export CSV</Text>
              </TouchableOpacity>
            </View>

            {assignedBusesReport.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No buses found in the system.</Text>
              </View>
            ) : (
              assignedBusesReport.map(row => (
                <View key={`ab-${row.bus_id}`} style={styles.card}>
                  <Text style={styles.busNumText}>🚌 {row.bus_number}</Text>
                  <Text style={styles.cardMeta}>
                    Reg: {row.registration_number} • {row.model}
                  </Text>
                  <View style={[styles.detailBox, { marginTop: 6 }]}>
                    <Text style={styles.detailLine}>• Route: {row.route_name}</Text>
                    <Text style={styles.detailLine}>
                      • Driver: {row.driver_name} ({row.driver_phone})
                    </Text>
                    <Text style={styles.detailLine}>
                      • Coordinator: {row.coordinator_name} ({row.coordinator_phone})
                    </Text>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* TAB 5: ROLE-BASED COORDINATOR PERMISSIONS */}
        {tab === 'PERMISSIONS' && (
          <View>
            <Text style={styles.sectionHeader}>Coordinator Role Permissions</Text>
            <Text style={styles.sectionSub}>
              Assign granular server-enforced permissions per Bus Coordinator. Coordinators never receive unrestricted Admin access.
            </Text>

            {coordPermsList.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No coordinators registered yet.</Text>
              </View>
            ) : (
              coordPermsList.map(cp => (
                <View key={cp.coordinator_user_id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.busNumText}>{cp.coordinator_name}</Text>
                      <Text style={styles.cardMeta}>
                        Bus: {cp.bus_number} • {cp.department}
                      </Text>
                    </View>
                    <StatusBadge status="ACTIVE" label="COORDINATOR" />
                  </View>

                  {PERM_LABELS.map(pl => {
                    const enabled = Boolean(cp.permissions?.[pl.key]);
                    return (
                      <View key={pl.key} style={styles.permSwitchRow}>
                        <View style={{ flex: 1, marginRight: 10 }}>
                          <Text style={styles.permLabel}>{pl.label}</Text>
                          <Text style={styles.permDesc}>{pl.desc}</Text>
                        </View>
                        <Switch
                          value={enabled}
                          onValueChange={val =>
                            handleToggleCoordPerm(cp.coordinator_user_id, pl.key, val)
                          }
                          trackColor={{ false: COLORS.border, true: COLORS.primary }}
                        />
                      </View>
                    );
                  })}
                </View>
              ))
            )}
          </View>
        )}

        {/* TAB 5: COMPLAINTS */}
        {tab === 'COMPLAINTS' && (
          <ComplaintsSection allowSubmit={false} title="All Transport Complaints" />
        )}

        {/* TAB 6: ANNOUNCEMENTS */}
        {tab === 'ANNOUNCEMENTS' && (
          <AnnouncementsSection buses={buses} title="Campus-Wide Announcements" />
        )}

        {/* TAB 8: BREAKDOWNS */}
        {tab === 'BREAKDOWNS' && (
          <View>
            <Text style={styles.sectionHeader}>Bus Breakdown Reports</Text>
            <Text style={styles.sectionSub}>All breakdown alerts from Drivers & Coordinators.</Text>
            {breakdowns.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>No breakdown reports recorded.</Text>
              </View>
            ) : (
              breakdowns.map(b => (
                <View key={b.id} style={styles.card}>
                  <View style={styles.cardTop}>
                    <Text style={styles.busNumText}>🚨 {b.bus_number}</Text>
                    <StatusBadge status={b.status} />
                  </View>
                  <Text style={styles.detailLine}>{b.description}</Text>
                  <Text style={styles.cardMeta}>
                    Reported by {b.driver_name} • {new Date(b.reported_at).toLocaleString()}
                  </Text>
                  {b.latitude != null && b.longitude != null && (
                    <Text style={styles.docLine}>
                      📍 GPS: {Number(b.latitude).toFixed(4)}°N, {Number(b.longitude).toFixed(4)}°E
                    </Text>
                  )}
                  {b.status !== 'RESOLVED' && (
                    <View style={styles.btnRow}>
                      {b.status === 'REPORTED' && (
                        <TouchableOpacity
                          style={styles.progressBtn}
                          onPress={() => handleUpdateBreakdownStatus(b.id, 'IN_PROGRESS')}
                        >
                          <Text style={styles.progressBtnText}>IN PROGRESS</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={styles.approveBtn}
                        onPress={() => handleUpdateBreakdownStatus(b.id, 'RESOLVED')}
                      >
                        <Text style={styles.btnText}>✓ RESOLVE</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>

      {/* Reject Modal */}
      {rejectModalOpen && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Reject {rejectTarget?.kind === 'STAFF' ? 'Staff Request' : 'Fee Receipt'}
            </Text>
            <Text style={styles.modalSub}>
              Specify a clear reason so the user receives feedback.
            </Text>
            <TextInput
              style={styles.modalInput}
              value={rejectReason}
              onChangeText={setRejectReason}
              multiline
              numberOfLines={3}
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                onPress={() => setRejectModalOpen(false)}
                style={styles.modalCancel}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={confirmReject} style={styles.modalConfirm}>
                <Text style={styles.modalConfirmText}>Confirm Rejection</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Add New Bus with Route Modal */}
      {addBusOpen && (
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Add New Bus with Route</Text>
              <TextInput
                style={styles.searchInput}
                placeholder="Bus Number (e.g. BUS-05)"
                value={newBusNumber}
                onChangeText={setNewBusNumber}
              />
              <TextInput
                style={styles.searchInput}
                placeholder="Bus Registration Number (e.g. MH-09-CV-1005)"
                value={newBusRegNumber}
                onChangeText={setNewBusRegNumber}
              />
              <TextInput
                style={styles.searchInput}
                placeholder="Model (e.g. Tata Starbus)"
                value={newBusModel}
                onChangeText={setNewBusModel}
              />

              <View style={styles.chipRow}>
                <TouchableOpacity
                  style={[styles.chip, !newBusCreateRoute && styles.chipActive]}
                  onPress={() => setNewBusCreateRoute(false)}
                >
                  <Text style={[styles.chipText, !newBusCreateRoute && styles.chipTextActive]}>
                    Existing Route
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.chip, newBusCreateRoute && styles.chipActive]}
                  onPress={() => setNewBusCreateRoute(true)}
                >
                  <Text style={[styles.chipText, newBusCreateRoute && styles.chipTextActive]}>
                    + New Route
                  </Text>
                </TouchableOpacity>
              </View>

              {!newBusCreateRoute ? (
                <>
                  <Dropdown
                    label="Route Name"
                    placeholder="Select a route"
                    value={newBusRouteId}
                    options={routes.map(rt => ({
                      label: rt.route_name,
                      value: String(rt.id),
                      subtitle: `Student Bus Fee: ₹${Number(rt.bus_fee ?? 14500).toLocaleString()}`
                    }))}
                    onSelect={val => {
                      setNewBusRouteId(val);
                      const rt = routes.find(r => r.id === Number(val));
                      if (rt) {
                        const stops = getDirectionalStops(rt, 'TO_COLLEGE');
                        setNewBusPickupPreview(stops[0]?.stop_name || '');
                        setNewBusDropPoint(rt.primary_drop_point || rt.end_point || '');
                        setNewBusStudentFee(String(rt.bus_fee ?? 14500));
                      }
                    }}
                  />
                  {(() => {
                    const rt = routes.find(r => r.id === Number(newBusRouteId));
                    const stops = rt ? getDirectionalStops(rt, 'TO_COLLEGE') : [];
                    const dropOpts = Array.from(
                      new Set(
                        routes
                          .map(r => r.primary_drop_point || r.end_point)
                          .filter(Boolean)
                      )
                    );
                    return (
                      <>
                        <Dropdown
                          label="Pickup Points (Route-wise)"
                          placeholder="No pickup stops"
                          value={newBusPickupPreview}
                          options={stops.map(st => ({
                            label: st.stop_name,
                            value: st.stop_name,
                            subtitle: `Stop #${st.stop_order} • +${st.eta_from_start_mins} mins`
                          }))}
                          onSelect={setNewBusPickupPreview}
                        />
                        <Dropdown
                          label="Drop Point"
                          value={newBusDropPoint}
                          options={dropOpts.map(dp => ({ label: dp, value: dp }))}
                          disabled={true}
                          onSelect={setNewBusDropPoint}
                        />
                      </>
                    );
                  })()}
                </>
              ) : (
                <>
                  <TextInput
                    style={styles.searchInput}
                    placeholder="New Route Name (e.g. Route 5: Warananagar)"
                    value={newBusRouteName}
                    onChangeText={setNewBusRouteName}
                  />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="City (e.g. Kolhapur)"
                    value={newBusRouteCity}
                    onChangeText={setNewBusRouteCity}
                  />
                  <TextInput
                    style={[styles.modalInput, { height: 70 }]}
                    multiline
                    placeholder={'Pickup Points (one per line)'}
                    value={newBusPickupStops}
                    onChangeText={setNewBusPickupStops}
                  />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Drop Point (e.g. SGI Main Campus Gate (Atigre))"
                    value={newBusDropPoint}
                    onChangeText={setNewBusDropPoint}
                  />
                </>
              )}

              <View style={{ marginTop: 6 }}>
                <Text style={styles.modalSub}>Student Bus Fee (₹)</Text>
                <TextInput
                  style={styles.searchInput}
                  placeholder="Student Bus Fee"
                  keyboardType="numeric"
                  value={newBusStudentFee}
                  onChangeText={setNewBusStudentFee}
                />
              </View>

              <Dropdown
                label="Driver Name"
                placeholder="Select Driver (Optional)"
                value={newBusDriverId}
                options={[
                  { label: '-- Unassigned --', value: '' },
                  ...driversList.map((d: any) => ({
                    label: `${d.full_name} (${d.phone})${d.assigned_bus_id ? ` [Busy: ${d.bus_number}]` : ' [Available]'}`,
                    value: String(d.user_id)
                  }))
                ]}
                onSelect={setNewBusDriverId}
              />

              <Dropdown
                label="Coordinator Name"
                placeholder="Select Coordinator (Optional)"
                value={newBusCoordId}
                options={[
                  { label: '-- Unassigned --', value: '' },
                  ...coordinatorsList.map((c: any) => ({
                    label: `${c.full_name} (${c.phone})${c.assigned_bus_id ? ` [Busy: ${c.bus_number}]` : ' [Available]'}`,
                    value: String(c.user_id)
                  }))
                ]}
                onSelect={setNewBusCoordId}
              />

              <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                <TextInput
                  style={[styles.searchInput, { flex: 1 }]}
                  placeholder="Total Cap"
                  keyboardType="numeric"
                  value={newBusCapacity}
                  onChangeText={setNewBusCapacity}
                />
                <TextInput
                  style={[styles.searchInput, { flex: 1 }]}
                  placeholder="Student Seats"
                  keyboardType="numeric"
                  value={newStudentSeats}
                  onChangeText={setNewStudentSeats}
                />
                <TextInput
                  style={[styles.searchInput, { flex: 1 }]}
                  placeholder="Staff Seats"
                  keyboardType="numeric"
                  value={newStaffSeats}
                  onChangeText={setNewStaffSeats}
                />
              </View>

              <View style={styles.modalBtnRow}>
                <TouchableOpacity onPress={() => setAddBusOpen(false)} style={styles.modalCancel}>
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleCreateBus} style={styles.modalConfirm}>
                  <Text style={styles.modalConfirmText}>Save</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      )}

      {/* Allocate Bus Modal */}
      {allocBusModal && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Allocate Bus — {allocBusModal.bus_number}</Text>
            <Dropdown
              label="Select Route *"
              value={allocRouteId}
              options={routes.map(rt => ({
                label: rt.route_name,
                value: String(rt.id),
                subtitle: `Student Bus Fee: ₹${Number(rt.bus_fee ?? 14500).toLocaleString()}`
              }))}
              onSelect={val => {
                setAllocRouteId(val);
                const rt = routes.find(r => r.id === Number(val));
                if (rt) {
                  setAllocStudentFee(String(rt.bus_fee ?? 14500));
                }
              }}
            />
            <TextInput
              style={[styles.searchInput, { marginTop: 6 }]}
              placeholder="Student Bus Fee (₹)"
              keyboardType="numeric"
              value={allocStudentFee}
              onChangeText={setAllocStudentFee}
            />
            <Dropdown
              label="Assign Driver"
              value={allocDriverId}
              options={[
                { label: '-- Unassigned --', value: '' },
                ...driversList.map((d: any) => ({
                  label: `${d.full_name} (${d.phone})${d.assigned_bus_id && d.assigned_bus_id !== allocBusModal.id ? ` [Busy: ${d.bus_number}]` : ' [Available]'}`,
                  value: String(d.user_id)
                }))
              ]}
              onSelect={setAllocDriverId}
            />
            <Dropdown
              label="Assign Coordinator"
              value={allocCoordId}
              options={[
                { label: '-- Unassigned --', value: '' },
                ...coordinatorsList.map((c: any) => ({
                  label: `${c.full_name} (${c.phone})${c.assigned_bus_id && c.assigned_bus_id !== allocBusModal.id ? ` [Busy: ${c.bus_number}]` : ' [Available]'}`,
                  value: String(c.user_id)
                }))
              ]}
              onSelect={setAllocCoordId}
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity onPress={() => setAllocBusModal(null)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleConfirmAllocateBus} style={styles.modalConfirm}>
                <Text style={styles.modalConfirmText}>Allocate</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Route Editor Modal */}
      {routeModalOpen && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editingRouteId ? 'Edit Predefined Route' : 'Add Predefined Route'}
            </Text>
            <TextInput
              style={styles.searchInput}
              placeholder="Route Name (e.g. Route 5: Warananagar to SGI Campus)"
              value={routeNameInput}
              onChangeText={setRouteNameInput}
            />
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TextInput
                style={[styles.searchInput, { flex: 1 }]}
                placeholder="Distance (km)"
                keyboardType="numeric"
                value={routeDistanceInput}
                onChangeText={setRouteDistanceInput}
              />
              <TextInput
                style={[styles.searchInput, { flex: 1 }]}
                placeholder="Student Bus Fee (₹)"
                keyboardType="numeric"
                value={routeBusFeeInput}
                onChangeText={setRouteBusFeeInput}
              />
            </View>
            <Text style={styles.modalSub}>
              Primary Drop Point (Exactly one drop point per route):
            </Text>
            <TextInput
              style={styles.searchInput}
              placeholder="e.g. SGI Main Campus Gate (Atigre)"
              value={routePrimaryDropInput}
              onChangeText={setRoutePrimaryDropInput}
            />
            <Text style={styles.modalSub}>
              Enter Pickup Stops in Forward Order (one per line):
            </Text>
            <TextInput
              style={[styles.modalInput, { height: 90 }]}
              multiline
              value={routeStopsInput}
              onChangeText={setRouteStopsInput}
              placeholder={'Village Stop 1\nMidway Stop'}
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity onPress={() => setRouteModalOpen(false)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveRoute} style={styles.modalConfirm}>
                <Text style={styles.modalConfirmText}>Save Route</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Change Driver Modal */}
      {driverModalBus && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Change Driver — {driverModalBus.bus_number}</Text>
            <Text style={styles.modalSub}>
              Current Driver: {driverModalBus.driver_name || 'Unassigned'}
              {driverModalBus.driver_phone ? ` (${driverModalBus.driver_phone})` : ''}
            </Text>
            <Dropdown
              label="Select Available Driver"
              value={selectedDriverId ? String(selectedDriverId) : ''}
              options={[
                { label: '-- Unassign Driver --', value: '' },
                ...driversList.map((d: any) => {
                  const assignedOther =
                    d.assigned_bus_id && d.assigned_bus_id !== driverModalBus.id;
                  return {
                    label: `${d.full_name} (${d.phone})${
                      assignedOther ? ` [Assigned: ${d.bus_number}]` : ' [Available]'
                    }`,
                    value: String(d.user_id)
                  };
                })
              ]}
              onSelect={val => setSelectedDriverId(val ? Number(val) : null)}
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity onPress={() => setDriverModalBus(null)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveDriverAssignment} style={styles.modalConfirm}>
                <Text style={styles.modalConfirmText}>Save Driver</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Full-Screen Receipt Image Viewer Modal */}
      {viewingReceiptUrl && (
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '88%', padding: 12 }]}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Student Fee Receipt</Text>
              <TouchableOpacity
                onPress={() => setViewingReceiptUrl(null)}
                style={styles.sortBtn}
              >
                <Text style={styles.sortBtnText}>✕ Close</Text>
              </TouchableOpacity>
            </View>
            <Image
              source={{ uri: viewingReceiptUrl }}
              style={{ width: '100%', height: 420, marginTop: 10, borderRadius: 8, backgroundColor: '#F5F5F5' }}
              resizeMode="contain"
            />
          </View>
        </View>
      )}

      {/* Change Coordinator Modal */}
      {coordModalBus && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Assign Coordinator — {coordModalBus.bus_number}</Text>
            <Text style={styles.modalSub}>
              Current Coordinator: {coordModalBus.coordinator_name || 'Unassigned'}
              {coordModalBus.coordinator_phone ? ` (${coordModalBus.coordinator_phone})` : ''}
            </Text>
            <Dropdown
              label="Select Available Coordinator"
              value={selectedCoordId ? String(selectedCoordId) : ''}
              options={[
                { label: '-- Unassign Coordinator --', value: '' },
                ...coordinatorsList.map((c: any) => {
                  const assignedOther =
                    c.assigned_bus_id && c.assigned_bus_id !== coordModalBus.id;
                  return {
                    label: `${c.full_name} (${c.phone})${
                      assignedOther ? ` [Assigned: ${c.bus_number}]` : ' [Available]'
                    }`,
                    value: String(c.user_id)
                  };
                })
              ]}
              onSelect={val => setSelectedCoordId(val ? Number(val) : null)}
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity onPress={() => setCoordModalBus(null)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveCoordAssignment} style={styles.modalConfirm}>
                <Text style={styles.modalConfirmText}>Save Coordinator</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
      {/* Edit Bus Modal */}
      {editingBus && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit Bus — {editingBus.bus_number}</Text>
            <TextInput
              style={styles.searchInput}
              placeholder="Bus Registration Number (e.g. MH-09-CV-1001)"
              value={editBusRegNumber}
              onChangeText={setEditBusRegNumber}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Bus Model"
              value={editBusModel}
              onChangeText={setEditBusModel}
            />
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TextInput
                style={[styles.searchInput, { flex: 1 }]}
                placeholder="Capacity"
                keyboardType="numeric"
                value={editBusCapacity}
                onChangeText={setEditBusCapacity}
              />
              <TextInput
                style={[styles.searchInput, { flex: 1 }]}
                placeholder="Student Seats"
                keyboardType="numeric"
                value={editBusStudentSeats}
                onChangeText={setEditBusStudentSeats}
              />
              <TextInput
                style={[styles.searchInput, { flex: 1 }]}
                placeholder="Staff Seats"
                keyboardType="numeric"
                value={editBusStaffSeats}
                onChangeText={setEditBusStaffSeats}
              />
            </View>
            <Dropdown
              label="Assigned Route"
              value={editBusRouteId}
              options={routes.map(r => ({
                label: r.route_name,
                value: String(r.id)
              }))}
              onSelect={setEditBusRouteId}
            />
            <View style={[styles.rowBetween, { marginBottom: 10 }]}>
              <Text style={styles.modalSub}>Active Bus (visible on its assigned route):</Text>
              <Switch value={editBusActive} onValueChange={setEditBusActive} />
            </View>
            <View style={styles.modalBtnRow}>
              <TouchableOpacity onPress={() => setEditingBus(null)} style={styles.modalCancel}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveEditBus} style={styles.modalConfirm}>
                <Text style={styles.modalConfirmText}>Save Bus</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
      {/* Assign / Change Bus for Driver or Coordinator Modal */}
      {assignUserModal && (
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {assignUserModal.role === 'DRIVER' ? 'Assign Bus to Driver' : 'Assign Bus to Coordinator'}
            </Text>
            <Text style={styles.modalSub}>{assignUserModal.name}</Text>
            <Dropdown
              label="Select Bus"
              value={assignUserBusId}
              options={[
                { label: '-- Unassign from Bus --', value: '' },
                ...buses.map(b => ({
                  label: `${b.bus_number} (${b.route_name || 'No Route'})`,
                  value: String(b.id),
                  subtitle:
                    assignUserModal.role === 'DRIVER'
                      ? `Driver: ${b.driver_name || 'Unassigned'}`
                      : `Coordinator: ${b.coordinator_name || 'Unassigned'}`
                }))
              ]}
              onSelect={setAssignUserBusId}
            />
            <View style={styles.modalBtnRow}>
              <TouchableOpacity
                onPress={() => setAssignUserModal(null)}
                style={styles.modalCancel}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleSaveUserBusAssignment}
                style={styles.modalConfirm}
              >
                <Text style={styles.modalConfirmText}>Save Assignment</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {/* Create Driver / Coordinator / Admin Modal */}
      {createUserOpen && (
        <View style={styles.modalOverlay}>
          <ScrollView
            style={{ width: '100%' }}
            contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.modalCard}>
              <Text style={styles.modalTitle}>Create Official Account</Text>
              <Text style={styles.modalSub}>
                Only Admin can create Driver, Coordinator, or Admin accounts.
              </Text>
              <Text style={styles.modalFieldLabel}>Select Role *</Text>
              <View style={styles.chipRow}>
                {(['DRIVER', 'COORDINATOR', 'ADMIN'] as const).map(r => (
                  <TouchableOpacity
                    key={r}
                    style={[styles.chip, newUserRole === r && styles.chipActive]}
                    onPress={() => setNewUserRole(r)}
                  >
                    <Text style={[styles.chipText, newUserRole === r && styles.chipTextActive]}>
                      {r}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.modalFieldLabel}>Full Name *</Text>
              <TextInput
                style={[styles.searchInput, { color: '#1A1A1A', backgroundColor: '#FFFFFF' }]}
                placeholder="Enter full name"
                placeholderTextColor="#888888"
                value={newUserName}
                onChangeText={setNewUserName}
              />

              <Text style={styles.modalFieldLabel}>Email Address *</Text>
              <TextInput
                style={[styles.searchInput, { color: '#1A1A1A', backgroundColor: '#FFFFFF' }]}
                placeholder="e.g. driver@sgi.edu.in"
                placeholderTextColor="#888888"
                keyboardType="email-address"
                autoCapitalize="none"
                value={newUserEmail}
                onChangeText={setNewUserEmail}
              />

              <Text style={styles.modalFieldLabel}>Mobile Number (10 Digits) *</Text>
              <TextInput
                style={[styles.searchInput, { color: '#1A1A1A', backgroundColor: '#FFFFFF' }]}
                placeholder="Enter 10-digit mobile number"
                placeholderTextColor="#888888"
                keyboardType="numeric"
                maxLength={10}
                value={newUserPhone}
                onChangeText={setNewUserPhone}
              />

              <Text style={styles.modalFieldLabel}>Password (Max 6 Characters) *</Text>
              <TextInput
                style={[styles.searchInput, { color: '#1A1A1A', backgroundColor: '#FFFFFF' }]}
                placeholder="Enter password (max 6 chars)"
                placeholderTextColor="#888888"
                secureTextEntry
                maxLength={6}
                value={newUserPassword}
                onChangeText={setNewUserPassword}
              />

              {newUserRole === 'DRIVER' && (
                <>
                  <Text style={styles.modalFieldLabel}>Driving License Number (Optional)</Text>
                  <TextInput
                    style={[styles.searchInput, { color: '#1A1A1A', backgroundColor: '#FFFFFF' }]}
                    placeholder="e.g. MH-09-2020-001234"
                    placeholderTextColor="#888888"
                    value={newUserLicense}
                    onChangeText={setNewUserLicense}
                  />
                </>
              )}
              {newUserRole === 'COORDINATOR' && (
                <>
                  <Text style={styles.modalFieldLabel}>Department (Optional)</Text>
                  <TextInput
                    style={[styles.searchInput, { color: '#1A1A1A', backgroundColor: '#FFFFFF' }]}
                    placeholder="e.g. Transport Operations"
                    placeholderTextColor="#888888"
                    value={newUserDept}
                    onChangeText={setNewUserDept}
                  />
                </>
              )}
              {newUserRole !== 'ADMIN' && (
                <Dropdown
                  label="Assign Bus (Optional)"
                  value={newUserBusId}
                  options={[
                    { label: '-- Leave Unassigned --', value: '' },
                    ...buses.map(b => ({
                      label: `${b.bus_number} (${b.route_name || 'No Route'})`,
                      value: String(b.id)
                    }))
                  ]}
                  onSelect={setNewUserBusId}
                />
              )}
              <View style={styles.modalBtnRow}>
                <TouchableOpacity
                  onPress={() => setCreateUserOpen(false)}
                  style={styles.modalCancel}
                  disabled={creatingUser}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.modalConfirm}
                  disabled={creatingUser}
                  onPress={async () => {
                    if (newUserName.trim().length < 2) {
                      Alert.alert('Validation', 'Please enter full name (at least 2 characters).');
                      return;
                    }
                    if (!newUserEmail.trim().includes('@')) {
                      Alert.alert('Validation', 'Please enter a valid email address.');
                      return;
                    }
                    if (!/^\d{10}$/.test(newUserPhone.trim())) {
                      Alert.alert('Validation', 'Mobile number must be exactly 10 digits.');
                      return;
                    }
                    if (!newUserPassword.trim() || newUserPassword.trim().length > 6) {
                      Alert.alert('Validation', 'Password is required (max 6 characters).');
                      return;
                    }
                    setCreatingUser(true);
                    try {
                      await api.createUser({
                        role: newUserRole,
                        full_name: newUserName.trim(),
                        email: newUserEmail.trim().toLowerCase(),
                        phone: newUserPhone.trim(),
                        password: newUserPassword.trim(),
                        assigned_bus_id: newUserBusId ? Number(newUserBusId) : undefined,
                        license_number:
                          newUserRole === 'DRIVER' ? newUserLicense.trim() || undefined : undefined,
                        department:
                          newUserRole === 'COORDINATOR' ? newUserDept.trim() || undefined : undefined
                      });
                      await loadDashboard(true);
                      setCreateUserOpen(false);
                      Alert.alert(
                        'Account Created',
                        `${newUserRole} account created for ${newUserName.trim()}. They can now login with ${newUserEmail.trim().toLowerCase()}.`
                      );
                    } catch (err: any) {
                      Alert.alert('Error', err?.message || 'Could not create account.');
                    } finally {
                      setCreatingUser(false);
                    }
                  }}
                >
                  <Text style={styles.modalConfirmText}>
                    {creatingUser ? 'Creating...' : 'Create User'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  scrollContent: { padding: 14, paddingBottom: 40 },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  metricCard: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: '30%',
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    elevation: 1
  },
  metricIcon: { fontSize: 18, marginBottom: 2 },
  metricVal: { fontSize: 17, fontWeight: '900', color: COLORS.primary },
  metricLabel: { fontSize: 10, color: COLORS.textMuted, fontWeight: '700', marginTop: 2, textAlign: 'center' },
  tabScroll: { flexDirection: 'row', marginBottom: 14 },
  adminTab: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: COLORS.white,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 6
  },
  adminTabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  adminTabText: { fontSize: 11, color: COLORS.text, fontWeight: '700' },
  adminTabTextActive: { color: COLORS.white },
  sectionHeader: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  subSectionTitle: { fontSize: 13, fontWeight: '800', color: COLORS.primary, marginBottom: 8 },
  sectionSub: { fontSize: 11, color: COLORS.textMuted, marginBottom: 10 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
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
  card: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, gap: 8 },
  cardTitle: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  busNumText: { fontSize: 14, fontWeight: '800', color: COLORS.primary },
  cardMeta: { fontSize: 11, color: COLORS.textMuted },
  detailBox: { backgroundColor: '#FAFAFA', padding: 10, borderRadius: 8, marginVertical: 6 },
  detailLine: { fontSize: 11, color: COLORS.text, marginVertical: 1 },
  docLine: { fontSize: 11, color: COLORS.primary, fontWeight: '700', marginTop: 4 },
  rejectedBox: { backgroundColor: COLORS.dangerLight, padding: 8, borderRadius: 6, marginVertical: 4 },
  rejectedText: { fontSize: 11, color: COLORS.primary, fontWeight: '700' },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  approveBtn: { flex: 1, backgroundColor: '#2E7D32', paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  rejectBtn: { flex: 1, backgroundColor: '#D32F2F', paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  btnText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  progressBtn: { flex: 1, backgroundColor: COLORS.warningLight, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  progressBtnText: { color: COLORS.warning, fontSize: 11, fontWeight: '800' },
  reviewedMeta: { fontSize: 10, color: COLORS.textMuted, marginTop: 4 },
  addBtn: { backgroundColor: COLORS.primary, paddingVertical: 7, paddingHorizontal: 12, borderRadius: 8 },
  addBtnText: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  deleteSmallBtn: { marginTop: 6, alignSelf: 'flex-end', paddingVertical: 4, paddingHorizontal: 8 },
  deleteSmallText: { fontSize: 11, color: COLORS.danger, fontWeight: '700' },
  sortBtn: { backgroundColor: COLORS.dangerLight, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8 },
  sortBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  searchInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 9,
    fontSize: 12,
    backgroundColor: COLORS.white,
    marginBottom: 8
  },
  toggleUserBtn: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6
  },
  toggleUserText: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  permSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight
  },
  permLabel: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  permDesc: { fontSize: 10, color: COLORS.textMuted, marginTop: 1 },
  emptyBox: {
    backgroundColor: COLORS.white,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    marginBottom: 10
  },
  emptyText: { fontSize: 12, color: COLORS.textMuted },
  auditCard: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  auditAction: { fontSize: 11, fontWeight: '800', color: COLORS.primary },
  auditDetails: { fontSize: 11, color: COLORS.text, marginVertical: 4, lineHeight: 16 },
  modalOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20
  },
  modalCard: {
    backgroundColor: COLORS.white,
    borderRadius: 14,
    padding: 16,
    width: '100%',
    maxWidth: 380
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: COLORS.primary, marginBottom: 6 },
  modalSub: { fontSize: 11, color: COLORS.textMuted, marginBottom: 10 },
  modalFieldLabel: { fontSize: 11, fontWeight: '700', color: COLORS.text, marginBottom: 4, marginTop: 4 },
  modalInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 12,
    backgroundColor: COLORS.card,
    height: 70,
    textAlignVertical: 'top'
  },
  modalBtnRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  modalCancel: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center'
  },
  modalCancelText: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  modalConfirm: {
    flex: 1.5,
    backgroundColor: COLORS.primary,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center'
  },
  modalConfirmText: { fontSize: 12, fontWeight: '800', color: COLORS.white },
  receiptThumb: {
    width: '100%',
    height: 110,
    borderRadius: 8,
    marginTop: 6,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.borderLight
  },
  dirStudentPhoto: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: COLORS.primary
  },
  routeStopLine: {
    fontSize: 11,
    color: COLORS.text,
    marginVertical: 2,
    paddingLeft: 4
  },
  tableWrap: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    overflow: 'hidden',
    marginTop: 8
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.primary,
    paddingVertical: 8,
    paddingHorizontal: 10
  },
  tableHeaderCell: {
    color: COLORS.white,
    fontSize: 11,
    fontWeight: '800'
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: COLORS.white,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight
  },
  tableRowAlt: {
    backgroundColor: '#FFF8F8'
  },
  tableCellName: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text
  },
  tableCellPhone: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.primary
  },
  tableEmptyRow: {
    padding: 14,
    alignItems: 'center'
  },
  limitBanner: {
    backgroundColor: '#FFF3E0',
    borderWidth: 1,
    borderColor: '#FFB74D',
    borderRadius: 8,
    padding: 10,
    marginBottom: 10
  },
  limitBannerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#E65100'
  },
  busRoutesWrap: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight
  },
  nestedRouteBox: {
    backgroundColor: '#FFF8F8',
    borderWidth: 1,
    borderColor: 'rgba(198,40,40,0.2)',
    borderRadius: 8,
    padding: 10,
    marginTop: 6
  },
  nestedRouteTitle: {
    flex: 1,
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.text,
    marginRight: 8
  },
  nestedRouteFee: {
    fontSize: 13,
    fontWeight: '900',
    color: COLORS.primary
  },
  allocRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight
  },
  allocName: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textMuted,
    marginBottom: 4
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6
  },
  clearSearchBtn: {
    backgroundColor: COLORS.dangerLight,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10
  },
  clearSearchText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.danger
  },
  tableCellSmall: {
    fontSize: 11,
    color: COLORS.text,
    paddingRight: 6
  },
  tableActionPrimary: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 5
  },
  tableActionPrimaryText: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800'
  },
  tableActionWarn: {
    backgroundColor: '#FFF3E0',
    borderWidth: 1,
    borderColor: '#FFB74D',
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 5
  },
  tableActionWarnText: {
    color: '#E65100',
    fontSize: 10,
    fontWeight: '800'
  },
  tableActionBtn: {
    backgroundColor: '#F5F5F5',
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 5
  },
  tableActionText: {
    color: COLORS.text,
    fontSize: 10,
    fontWeight: '700'
  },
  tableActionDel: {
    backgroundColor: COLORS.dangerLight,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 5
  },
  tableActionDelText: {
    color: COLORS.danger,
    fontSize: 10,
    fontWeight: '800'
  }
});
