import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';

export interface UserEntity {
  id: number;
  role: 'STUDENT' | 'PARENT' | 'ADMIN' | 'COORDINATOR' | 'DRIVER' | 'STAFF';
  full_name: string;
  email: string;
  phone: string;
  password_hash: string;
  is_active: boolean;
  created_at: string;
}

export interface BusEntity {
  id: number;
  bus_number: string;
  registration_number?: string;
  capacity: number;
  student_seats?: number;
  staff_seats?: number;
  model: string;
  is_active: boolean;
  driver_user_id?: number | null;
  coordinator_user_id?: number | null;
  route_id?: number | null;
}

export interface RouteStopEntity {
  id: number;
  route_id: number;
  stop_name: string;
  stop_order: number;
  latitude: number;
  longitude: number;
  eta_from_start_mins: number;
}

export const STATIC_COLLEGE_FEE = 45000;
export const ACADEMIC_YEARS = ['2026-2027', '2025-2026', '2024-2025', '2027-2028'];
export const CURRENT_ACADEMIC_YEAR = '2026-2027';

export interface RouteEntity {
  id: number;
  city?: string;
  route_name: string;
  start_point: string;
  end_point: string;
  primary_drop_point?: string;
  distance_km: number;
  bus_fee: number;
  staff_fee?: number;
  is_active: boolean;
  stops: RouteStopEntity[];
}

export interface StudentProfileEntity {
  id: number;
  user_id: number;
  academic_year?: string;
  city?: string;
  photo_url?: string | null;
  trip_direction?: 'TO_COLLEGE' | 'FROM_COLLEGE';
  pickup_point: string;
  pickup_lat: number;
  pickup_lng: number;
  drop_location: string;
  drop_lat: number;
  drop_lng: number;
  assigned_bus_id: number | null;
  assigned_route_id: number | null;
  parent_phone: string;
  fee_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejection_reason?: string | null;
  can_reupload_receipt?: boolean;
}

export interface StaffProfileEntity {
  id: number;
  user_id: number;
  designation?: string;
  city?: string;
  pickup_point: string;
  pickup_lat: number;
  pickup_lng: number;
  drop_location: string;
  drop_lat: number;
  drop_lng: number;
  assigned_bus_id: number | null;
  assigned_route_id: number | null;
  transport_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  salary_deduction_consent: boolean;
}

export interface DriverProfileEntity {
  id: number;
  user_id: number;
  assigned_bus_id: number | null;
  assigned_route_id: number | null;
  license_number: string;
}

export interface CoordinatorProfileEntity {
  id: number;
  user_id: number;
  assigned_bus_id: number | null;
  assigned_route_id: number | null;
  department: string;
}

export interface StudentFeeReceiptEntity {
  id: number;
  student_profile_id: number;
  receipt_url: string;
  receipt_original_name: string;
  college_fee?: number;
  bus_fee?: number;
  amount: number;
  term_semester: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewed_by_admin_id?: number | null;
  rejection_reason?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

export interface TripEntity {
  id: number;
  bus_id: number;
  route_id: number;
  direction?: 'TO_COLLEGE' | 'FROM_COLLEGE';
  controller_user_id: number;
  controller_role: 'DRIVER' | 'COORDINATOR';
  start_time: string;
  end_time?: string | null;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  start_lat?: number | null;
  start_lng?: number | null;
  end_lat?: number | null;
  end_lng?: number | null;
  current_lat?: number | null;
  current_lng?: number | null;
  current_speed?: number | null;
  traveled_km?: number;
  last_updated?: string | null;
}

export interface TripLocationEntity {
  id: number;
  trip_id: number;
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number;
  heading: number;
  recorded_at: string;
}

export interface NotificationEntity {
  id: number;
  user_id: number;
  bus_id: number | null;
  trip_id: number | null;
  title: string;
  message: string;
  type:
    | 'TRIP_STARTED'
    | 'BUS_APPROACHING'
    | 'TRIP_COMPLETED'
    | 'DELAY'
    | 'BREAKDOWN'
    | 'FEE_STATUS'
    | 'ANNOUNCEMENT'
    | 'EMERGENCY'
    | 'COMPLAINT'
    | 'GENERAL';
  is_read: boolean;
  created_at: string;
}

export interface LostFoundEntity {
  id: number;
  user_id: number;
  bus_id: number | null;
  type: 'LOST' | 'FOUND';
  title: string;
  description: string;
  item_date: string;
  contact_details?: string | null;
  photo_url?: string | null;
  status: 'OPEN' | 'RESOLVED';
  resolved_by_admin_id?: number | null;
  resolution_note?: string | null;
  created_at: string;
  updated_at?: string | null;
}

export interface BreakdownEntity {
  id: number;
  trip_id: number;
  bus_id: number;
  driver_user_id: number;
  description: string;
  latitude: number | null;
  longitude: number | null;
  status: 'REPORTED' | 'IN_PROGRESS' | 'RESOLVED';
  resolution_note?: string | null;
  resolved_by_user_id?: number | null;
  resolved_at?: string | null;
  reported_at: string;
}

export interface CoordinatorPermissionEntity {
  id: number;
  coordinator_user_id: number;
  can_control_trip: boolean;
  can_manage_approvals: boolean;
  can_manage_complaints: boolean;
  can_manage_lost_found: boolean;
  can_view_fee_receipts: boolean;
  can_create_announcements: boolean;
  can_manage_breakdowns: boolean;
  can_view_emergencies: boolean;
  updated_by_admin_id?: number | null;
  updated_at: string;
}

export interface ComplaintEntity {
  id: number;
  user_id: number;
  user_role: 'STUDENT' | 'DRIVER' | 'STAFF' | 'PARENT' | 'COORDINATOR';
  bus_id: number | null;
  category: string;
  subject: string;
  description: string;
  approval_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  approved_by_admin_id?: number | null;
  approval_note?: string | null;
  approved_at?: string | null;
  status: 'PENDING' | 'IN_PROGRESS' | 'RESOLVED';
  resolution_note?: string | null;
  resolved_by_user_id?: number | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface AnnouncementEntity {
  id: number;
  created_by_user_id: number;
  created_by_role: 'ADMIN' | 'COORDINATOR';
  title: string;
  message: string;
  audience: 'ALL' | 'STUDENTS' | 'DRIVERS' | 'STAFF' | 'PARENTS' | 'COORDINATORS' | 'BUS_SPECIFIC';
  bus_id?: number | null;
  priority: 'NORMAL' | 'IMPORTANT' | 'URGENT';
  created_at: string;
}

export interface EmergencyAlertEntity {
  id: number;
  user_id: number;
  user_role: string;
  bus_id: number | null;
  trip_id: number | null;
  emergency_type: 'MEDICAL' | 'ACCIDENT' | 'SAFETY' | 'SOS' | 'BREAKDOWN' | 'OTHER';
  message: string;
  latitude?: number | null;
  longitude?: number | null;
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';
  handled_by_user_id?: number | null;
  resolution_note?: string | null;
  created_at: string;
  resolved_at?: string | null;
}

export interface AuditLogEntity {
  id: number;
  actor_user_id: number | null;
  action: string;
  target_type: string;
  target_id?: number | null;
  details: string;
  ip_address?: string | null;
  created_at: string;
}

export interface ParentStudentLinkEntity {
  id: number;
  parent_user_id: number;
  student_user_id: number;
}

export interface TripPermissionEntity {
  id: number;
  bus_id: number;
  coordinator_user_id: number;
  is_permitted: boolean;
}

export interface FcmTokenEntity {
  id: number;
  user_id: number;
  token: string;
  platform: string;
  updated_at: string;
}

const DEFAULT_HASH = bcrypt.hashSync('123456', 10);
const DATA_DIR = path.join(__dirname, '../../data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

export function nextId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => (item.id > max ? item.id : max), 0) + 1;
}

class DataStore {
  users: UserEntity[] = [
    {
      id: 1,
      role: 'ADMIN',
      full_name: 'Prof. Rajesh Kulkarni (Transport Head)',
      email: 'admin@sgi.edu.in',
      phone: '9822011223',
      password_hash: DEFAULT_HASH,
      is_active: true,
      created_at: new Date().toISOString()
    },
    {
      id: 2,
      role: 'DRIVER',
      full_name: 'Namdeo Patil',
      email: 'driver@sgi.edu.in',
      phone: '9890123456',
      password_hash: DEFAULT_HASH,
      is_active: true,
      created_at: new Date().toISOString()
    },
    {
      id: 3,
      role: 'COORDINATOR',
      full_name: 'Dr. Snehal Shinde (Faculty Coordinator)',
      email: 'coordinator@sgi.edu.in',
      phone: '9765432109',
      password_hash: DEFAULT_HASH,
      is_active: true,
      created_at: new Date().toISOString()
    },
    {
      id: 4,
      role: 'STUDENT',
      full_name: 'Aditya R. Jadhav',
      email: 'student@sgi.edu.in',
      phone: '9123456780',
      password_hash: DEFAULT_HASH,
      is_active: true,
      created_at: new Date().toISOString()
    },
    {
      id: 5,
      role: 'PARENT',
      full_name: 'Ramesh Jadhav',
      email: 'parent@sgi.edu.in',
      phone: '9822998877',
      password_hash: DEFAULT_HASH,
      is_active: true,
      created_at: new Date().toISOString()
    },
    {
      id: 6,
      role: 'STAFF',
      full_name: 'Prof. Anjali Deshmukh',
      email: 'staff@sgi.edu.in',
      phone: '9422334455',
      password_hash: DEFAULT_HASH,
      is_active: true,
      created_at: new Date().toISOString()
    }
  ];

  buses: BusEntity[] = [
    {
      id: 1,
      bus_number: 'MH-09-CV-1001',
      capacity: 52,
      student_seats: 44,
      staff_seats: 8,
      model: 'Tata Starbus Ultra AC',
      is_active: true,
      driver_user_id: 2,
      coordinator_user_id: 3,
      route_id: 1
    },
    {
      id: 2,
      bus_number: 'MH-09-CV-1002',
      capacity: 45,
      student_seats: 38,
      staff_seats: 7,
      model: 'Ashok Leyland Sunshine',
      is_active: true,
      driver_user_id: null,
      coordinator_user_id: null,
      route_id: 2
    },
    {
      id: 3,
      bus_number: 'MH-09-CV-1003',
      capacity: 50,
      student_seats: 42,
      staff_seats: 8,
      model: 'Eicher Skyline Pro',
      is_active: true,
      driver_user_id: null,
      coordinator_user_id: null,
      route_id: 3
    },
    {
      id: 4,
      bus_number: 'MH-09-CV-1004',
      capacity: 48,
      student_seats: 40,
      staff_seats: 8,
      model: 'Tata Starbus City',
      is_active: true,
      driver_user_id: null,
      coordinator_user_id: null,
      route_id: 4
    }
  ];

  routes: RouteEntity[] = [
    {
      id: 1,
      city: 'Kolhapur',
      route_name: 'Route 1: Kolhapur CBS – Shiroli – SGI Campus',
      start_point: 'Kolhapur Central Bus Stand',
      end_point: 'SGI Main Campus Atigre',
      distance_km: 24.5,
      bus_fee: 14500,
      is_active: true,
      stops: [
        { id: 1, route_id: 1, stop_name: 'Kolhapur CBS (Central Bus Stand)', stop_order: 1, latitude: 16.7032, longitude: 74.2435, eta_from_start_mins: 0 },
        { id: 2, route_id: 1, stop_name: 'Rankala Lake', stop_order: 2, latitude: 16.6915, longitude: 74.2108, eta_from_start_mins: 10 },
        { id: 3, route_id: 1, stop_name: 'Tarabai Park', stop_order: 3, latitude: 16.7066, longitude: 74.2422, eta_from_start_mins: 18 },
        { id: 4, route_id: 1, stop_name: 'Shiroli Naka', stop_order: 4, latitude: 16.7320, longitude: 74.2890, eta_from_start_mins: 28 },
        { id: 5, route_id: 1, stop_name: 'Ujalaiwadi', stop_order: 5, latitude: 16.6780, longitude: 74.2870, eta_from_start_mins: 36 },
        { id: 21, route_id: 1, stop_name: 'SGI Main Campus Gate (Atigre)', stop_order: 6, latitude: 16.7431, longitude: 74.3704, eta_from_start_mins: 45 }
      ]
    },
    {
      id: 2,
      city: 'Sangli',
      route_name: 'Route 2: Sangli Stand – Ankali – SGI Campus',
      start_point: 'Sangli ST Stand',
      end_point: 'SGI Main Campus Atigre',
      distance_km: 28.0,
      bus_fee: 16000,
      is_active: true,
      stops: [
        { id: 6, route_id: 2, stop_name: 'Sangli ST Stand', stop_order: 1, latitude: 16.8524, longitude: 74.5815, eta_from_start_mins: 0 },
        { id: 7, route_id: 2, stop_name: 'Vishrambag Chowk', stop_order: 2, latitude: 16.8402, longitude: 74.6012, eta_from_start_mins: 12 },
        { id: 8, route_id: 2, stop_name: 'Ankali Village Phata', stop_order: 3, latitude: 16.8095, longitude: 74.5680, eta_from_start_mins: 24 },
        { id: 9, route_id: 2, stop_name: 'Jaysingpur Bypass', stop_order: 4, latitude: 16.7810, longitude: 74.5501, eta_from_start_mins: 35 },
        { id: 10, route_id: 2, stop_name: 'SGI Main Campus Gate (Atigre)', stop_order: 5, latitude: 16.7431, longitude: 74.3704, eta_from_start_mins: 55 }
      ]
    },
    {
      id: 3,
      city: 'Ichalkaranji',
      route_name: 'Route 3: Ichalkaranji – Tardal – SGI Campus',
      start_point: 'Ichalkaranji ST Stand',
      end_point: 'SGI Main Campus Atigre',
      distance_km: 18.5,
      bus_fee: 12500,
      is_active: true,
      stops: [
        { id: 11, route_id: 3, stop_name: 'Ichalkaranji ST Stand', stop_order: 1, latitude: 16.6912, longitude: 74.4605, eta_from_start_mins: 0 },
        { id: 12, route_id: 3, stop_name: 'Kabnur Village Chowk', stop_order: 2, latitude: 16.7055, longitude: 74.4420, eta_from_start_mins: 10 },
        { id: 13, route_id: 3, stop_name: 'Tardal Village Gate', stop_order: 3, latitude: 16.7210, longitude: 74.4260, eta_from_start_mins: 18 },
        { id: 14, route_id: 3, stop_name: 'Hatkanangale Bus Stand', stop_order: 4, latitude: 16.7445, longitude: 74.4388, eta_from_start_mins: 28 },
        { id: 15, route_id: 3, stop_name: 'SGI Academic Block / Main Gate (Atigre)', stop_order: 5, latitude: 16.7431, longitude: 74.3704, eta_from_start_mins: 40 }
      ]
    },
    {
      id: 4,
      city: 'Kagal',
      route_name: 'Route 4: Kagal – Gokul Shirgaon – SGI Campus',
      start_point: 'Kagal Bus Stand',
      end_point: 'SGI Main Campus Atigre',
      distance_km: 22.0,
      bus_fee: 13500,
      is_active: true,
      stops: [
        { id: 16, route_id: 4, stop_name: 'Kagal Bus Stand', stop_order: 1, latitude: 16.5782, longitude: 74.3168, eta_from_start_mins: 0 },
        { id: 17, route_id: 4, stop_name: 'Kaneriwadi Village Phata', stop_order: 2, latitude: 16.6250, longitude: 74.2980, eta_from_start_mins: 12 },
        { id: 18, route_id: 4, stop_name: 'Gokul Shirgaon Village', stop_order: 3, latitude: 16.6525, longitude: 74.2740, eta_from_start_mins: 22 },
        { id: 19, route_id: 4, stop_name: 'Ujalaiwadi / Rukadi Phata', stop_order: 4, latitude: 16.6880, longitude: 74.3120, eta_from_start_mins: 34 },
        { id: 20, route_id: 4, stop_name: 'SGI Hostel & Main Campus (Atigre)', stop_order: 5, latitude: 16.7431, longitude: 74.3704, eta_from_start_mins: 48 }
      ]
    }
  ];

  studentProfiles: StudentProfileEntity[] = [
    {
      id: 1,
      user_id: 4,
      academic_year: CURRENT_ACADEMIC_YEAR,
      photo_url: null,
      trip_direction: 'TO_COLLEGE',
      pickup_point: 'Kawala Naka Chowk',
      pickup_lat: 16.7088,
      pickup_lng: 74.2541,
      drop_location: 'SGI Main Campus Gate (Atigre)',
      drop_lat: 16.7431,
      drop_lng: 74.3704,
      assigned_bus_id: 1,
      assigned_route_id: 1,
      parent_phone: '9822998877',
      fee_status: 'APPROVED',
      rejection_reason: null
    }
  ];

  staffProfiles: StaffProfileEntity[] = [
    {
      id: 1,
      user_id: 6,
      pickup_point: 'Shiroli Naka / MIDC Gate',
      pickup_lat: 16.7320,
      pickup_lng: 74.2890,
      drop_location: 'SGI Main Campus Gate (Atigre)',
      drop_lat: 16.7431,
      drop_lng: 74.3704,
      assigned_bus_id: 1,
      assigned_route_id: 1,
      transport_status: 'APPROVED',
      salary_deduction_consent: true
    }
  ];

  driverProfiles: DriverProfileEntity[] = [
    {
      id: 1,
      user_id: 2,
      assigned_bus_id: 1,
      assigned_route_id: 1,
      license_number: 'MH-09-2015-004381'
    }
  ];

  coordinatorProfiles: CoordinatorProfileEntity[] = [
    {
      id: 1,
      user_id: 3,
      assigned_bus_id: 1,
      assigned_route_id: 1,
      department: 'Computer Science & Engineering'
    }
  ];

  parentProfiles: { id: number; user_id: number; created_at: string }[] = [
    { id: 1, user_id: 5, created_at: new Date().toISOString() }
  ];

  parentStudentLinks: ParentStudentLinkEntity[] = [
    { id: 1, parent_user_id: 5, student_user_id: 4 }
  ];

  tripPermissions: TripPermissionEntity[] = [
    { id: 1, bus_id: 1, coordinator_user_id: 3, is_permitted: true }
  ];

  coordinatorPermissions: CoordinatorPermissionEntity[] = [
    {
      id: 1,
      coordinator_user_id: 3,
      can_control_trip: true,
      can_manage_approvals: false,
      can_manage_complaints: true,
      can_manage_lost_found: true,
      can_view_fee_receipts: true,
      can_create_announcements: true,
      can_manage_breakdowns: true,
      can_view_emergencies: true,
      updated_by_admin_id: 1,
      updated_at: new Date().toISOString()
    }
  ];

  studentReceipts: StudentFeeReceiptEntity[] = [
    {
      id: 1,
      student_profile_id: 1,
      receipt_url: '/uploads/sample_receipt_aditya.pdf',
      receipt_original_name: 'SGI_Bus_Fee_Aditya_2026.pdf',
      college_fee: STATIC_COLLEGE_FEE,
      bus_fee: 14500,
      amount: STATIC_COLLEGE_FEE + 14500,
      term_semester: 'Annual 2026-2027',
      status: 'APPROVED',
      reviewed_by_admin_id: 1,
      rejection_reason: null,
      reviewed_at: new Date().toISOString(),
      created_at: new Date(Date.now() - 86400000).toISOString()
    }
  ];

  trips: TripEntity[] = [];
  tripLocationHistory: TripLocationEntity[] = [];
  notifications: NotificationEntity[] = [];
  lostFound: LostFoundEntity[] = [];
  breakdowns: BreakdownEntity[] = [];
  complaints: ComplaintEntity[] = [];
  announcements: AnnouncementEntity[] = [];
  emergencyAlerts: EmergencyAlertEntity[] = [];
  fcmTokens: FcmTokenEntity[] = [];
  auditLogs: AuditLogEntity[] = [];
  systemSettings: {
    staff_fee_payment_enabled: boolean;
    staff_salary_deduction_enabled: boolean;
  } = {
    staff_fee_payment_enabled: true,
    staff_salary_deduction_enabled: true
  };

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(DB_FILE)) {
        this.saveToDisk();
        return;
      }
      const raw = fs.readFileSync(DB_FILE, 'utf8');
      if (!raw.trim()) return;
      const parsed = JSON.parse(raw);
      const keys: Array<keyof DataStore> = [
        'users',
        'buses',
        'routes',
        'studentProfiles',
        'staffProfiles',
        'driverProfiles',
        'coordinatorProfiles',
        'parentProfiles',
        'parentStudentLinks',
        'tripPermissions',
        'coordinatorPermissions',
        'studentReceipts',
        'trips',
        'tripLocationHistory',
        'notifications',
        'lostFound',
        'breakdowns',
        'complaints',
        'announcements',
        'emergencyAlerts',
        'fcmTokens',
        'auditLogs'
      ];
      const defaultRoutes = [...this.routes];
      const defaultBuses = [...this.buses];
      for (const k of keys) {
        if (Array.isArray(parsed[k])) {
          (this as any)[k] = parsed[k];
        }
      }
      if (parsed.systemSettings && typeof parsed.systemSettings === 'object') {
        this.systemSettings = {
          staff_fee_payment_enabled: parsed.systemSettings.staff_fee_payment_enabled !== false,
          staff_salary_deduction_enabled: parsed.systemSettings.staff_salary_deduction_enabled !== false
        };
      }
      this.migrateLoadedData(defaultRoutes, defaultBuses);
      console.log(`💾 [DataStore] Loaded persisted data from ${DB_FILE} (${this.users.length} users, ${this.buses.length} buses, ${this.routes.length} routes).`);
    } catch (err: any) {
      console.warn('⚠️ [DataStore] Could not load persisted store:', err?.message);
    }
  }

  private migrateLoadedData(defaultRoutes: RouteEntity[], defaultBuses: BusEntity[]): void {
    let changed = false;

    // Ensure all 4 predefined routes exist and every route has a valid bus_fee
    for (const defRoute of defaultRoutes) {
      const existing = this.routes.find(r => r.id === defRoute.id);
      if (!existing) {
        this.routes.push(defRoute);
        changed = true;
      } else {
        if (typeof existing.bus_fee !== 'number' || existing.bus_fee <= 0) {
          existing.bus_fee = defRoute.bus_fee;
          changed = true;
        }
        if (!existing.city && defRoute.city) {
          existing.city = defRoute.city;
          changed = true;
        }
        if (
          (existing.stops.length < defRoute.stops.length && existing.id <= 2) ||
          (existing.id === 1 && !existing.stops.some(s => s.stop_name === 'Rankala Lake'))
        ) {
          existing.route_name = defRoute.route_name;
          existing.stops = defRoute.stops;
          changed = true;
        }
      }
    }
    for (const r of this.routes) {
      if (!r.city || !String(r.city).trim()) {
        const inferred = String(r.start_point || '').trim().split(/\s+/)[0];
        r.city = inferred || 'Other';
        changed = true;
      }
      if (typeof r.bus_fee !== 'number' || r.bus_fee < 0) {
        r.bus_fee = 14500;
        changed = true;
      }
      if (typeof r.staff_fee !== 'number' || r.staff_fee < 0) {
        r.staff_fee = 8000;
        changed = true;
      }
      if (!r.primary_drop_point) {
        const sorted = [...(r.stops || [])].sort((a, b) => a.stop_order - b.stop_order);
        r.primary_drop_point =
          r.end_point ||
          sorted[sorted.length - 1]?.stop_name ||
          'SGI Main Campus Gate (Atigre)';
        changed = true;
      }
      if (!r.end_point && r.primary_drop_point) {
        r.end_point = r.primary_drop_point;
        changed = true;
      }
    }

    for (const b of this.buses) {
      if (!b.registration_number) {
        b.registration_number = b.bus_number;
        changed = true;
      }
    }
    // Ensure at least one bus is active if none are active (multiple routes can each have active buses)
    if (!this.buses.some(b => b.is_active) && this.buses.length > 0) {
      this.buses[0].is_active = true;
      changed = true;
    }

    for (const st of this.staffProfiles) {
      if (!st.designation) {
        st.designation = 'Teaching / Admin Staff';
        changed = true;
      }
      if (!st.city && st.assigned_route_id) {
        const rt = this.routes.find(r => r.id === st.assigned_route_id);
        if (rt?.city) {
          st.city = rt.city;
          changed = true;
        }
      }
    }

    // Ensure buses cover default routes if no bus exists for that route
    for (const defBus of defaultBuses) {
      if (!this.buses.some(b => b.id === defBus.id || b.route_id === defBus.route_id)) {
        this.buses.push(defBus);
        changed = true;
      }
    }
    const bus3 = this.buses.find(b => b.id === 3);
    if (bus3 && bus3.route_id === 1 && !this.buses.some(b => b.route_id === 3)) {
      bus3.route_id = 3;
      changed = true;
    }

    // Backfill new student profile fields
    for (const sp of this.studentProfiles) {
      if (!sp.city && sp.assigned_route_id) {
        const rt = this.routes.find(r => r.id === sp.assigned_route_id);
        if (rt?.city) {
          sp.city = rt.city;
          changed = true;
        }
      }
      if (!sp.academic_year) {
        sp.academic_year = CURRENT_ACADEMIC_YEAR;
        changed = true;
      }
      if (!sp.trip_direction) {
        sp.trip_direction = 'TO_COLLEGE';
        changed = true;
      }
      if (sp.photo_url === undefined) {
        sp.photo_url = null;
        changed = true;
      }
    }

    // Backfill receipt fee breakdown
    for (const r of this.studentReceipts) {
      if (typeof r.college_fee !== 'number' || typeof r.bus_fee !== 'number') {
        const sp = this.studentProfiles.find(s => s.id === r.student_profile_id);
        const rt = sp?.assigned_route_id
          ? this.routes.find(route => route.id === sp.assigned_route_id)
          : this.routes[0];
        r.college_fee = STATIC_COLLEGE_FEE;
        r.bus_fee = rt?.bus_fee ?? 14500;
        r.amount = r.college_fee + r.bus_fee;
        changed = true;
      }
    }

    // Backfill complaint approval_status
    for (const c of this.complaints) {
      if (!c.approval_status) {
        c.approval_status = 'PENDING';
        changed = true;
      }
    }

    // Ensure seeded demo accounts (ids 1..6) match the max-6-char password ('123456')
    for (const u of this.users) {
      if (u.id >= 1 && u.id <= 6 && bcrypt.compareSync('Password@123', u.password_hash)) {
        u.password_hash = DEFAULT_HASH;
        changed = true;
      }
    }

    if (changed) {
      this.saveToDisk();
    }
  }

  saveToDisk(): void {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const snapshot = {
        users: this.users,
        buses: this.buses,
        routes: this.routes,
        studentProfiles: this.studentProfiles,
        staffProfiles: this.staffProfiles,
        driverProfiles: this.driverProfiles,
        coordinatorProfiles: this.coordinatorProfiles,
        parentProfiles: this.parentProfiles,
        parentStudentLinks: this.parentStudentLinks,
        tripPermissions: this.tripPermissions,
        coordinatorPermissions: this.coordinatorPermissions,
        studentReceipts: this.studentReceipts,
        trips: this.trips,
        tripLocationHistory: this.tripLocationHistory,
        notifications: this.notifications,
        lostFound: this.lostFound,
        breakdowns: this.breakdowns,
        complaints: this.complaints,
        announcements: this.announcements,
        emergencyAlerts: this.emergencyAlerts,
        fcmTokens: this.fcmTokens,
        auditLogs: this.auditLogs,
        systemSettings: this.systemSettings
      };
      fs.writeFileSync(DB_FILE, JSON.stringify(snapshot, null, 2), 'utf8');
    } catch (err: any) {
      console.warn('⚠️ [DataStore] Failed saving to disk:', err?.message);
    }
  }
}

export const dataStore = new DataStore();
