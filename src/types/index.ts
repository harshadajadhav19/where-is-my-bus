export type UserRole = 'STUDENT' | 'PARENT' | 'ADMIN' | 'COORDINATOR' | 'DRIVER' | 'STAFF';

export interface User {
  id: number;
  role: UserRole;
  full_name: string;
  email: string;
  phone: string;
}

export interface Bus {
  id: number;
  bus_number: string;
  registration_number?: string;
  capacity: number;
  student_seats?: number;
  staff_seats?: number;
  assigned_students_count?: number;
  assigned_staff_count?: number;
  model: string;
  is_active: boolean;
  driver_user_id?: number | null;
  coordinator_user_id?: number | null;
  route_id?: number | null;
  driver_name?: string;
  driver_phone?: string;
  coordinator_name?: string;
  coordinator_phone?: string;
  route_name?: string;
  pickup_points?: string[];
  drop_point?: string;
  student_fee?: number;
  staff_fee?: number;
  is_allocated?: boolean;
  is_trip_active?: boolean;
}

export interface RouteStop {
  id: number;
  route_id: number;
  stop_name: string;
  stop_order: number;
  latitude: number;
  longitude: number;
  eta_from_start_mins: number;
}

export interface Route {
  id: number;
  city?: string;
  route_name: string;
  start_point: string;
  end_point: string;
  primary_drop_point?: string;
  distance_km: number;
  bus_fee?: number;
  staff_fee?: number;
  is_active: boolean;
  stops: RouteStop[];
}

export interface StudentProfile {
  id: number;
  user_id: number;
  academic_year?: string;
  photo_url?: string | null;
  trip_direction?: 'TO_COLLEGE' | 'FROM_COLLEGE';
  pickup_point: string;
  pickup_lat: number;
  pickup_lng: number;
  drop_location: string;
  drop_lat: number;
  drop_lng: number;
  assigned_bus_id: number;
  assigned_route_id: number;
  parent_phone: string;
  fee_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejection_reason?: string | null;
}

export interface StaffProfile {
  id: number;
  user_id: number;
  pickup_point: string;
  pickup_lat: number;
  pickup_lng: number;
  drop_location: string;
  drop_lat: number;
  drop_lng: number;
  assigned_bus_id: number;
  assigned_route_id: number;
  transport_status: 'PENDING' | 'APPROVED' | 'REJECTED';
  salary_deduction_consent: boolean;
}

export interface ActiveTrip {
  id: number;
  bus_id: number;
  status: 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
  direction?: 'TO_COLLEGE' | 'FROM_COLLEGE';
  current_lat: number;
  current_lng: number;
  current_speed: number;
  last_updated: string;
  controller_role: 'DRIVER' | 'COORDINATOR';
}

export interface FeeReceipt {
  id: number;
  receipt_number?: string;
  student_profile_id: number;
  receipt_url: string;
  receipt_original_name: string;
  college_fee?: number;
  bus_fee?: number;
  amount: number;
  term_semester: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewed_by_admin_id?: number | null;
  reviewed_by_name?: string | null;
  rejection_reason?: string | null;
  reviewed_at?: string | null;
  created_at: string;
  student_name?: string;
  student_email?: string;
  student_phone?: string;
  academic_year?: string;
  pickup_point?: string;
  drop_location?: string;
  trip_direction?: string;
  route_name?: string;
  bus_id?: number | null;
  bus_number?: string;
}

export interface NotificationItem {
  id: number;
  user_id: number;
  bus_id?: number | null;
  trip_id?: number | null;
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

export interface LostFoundItem {
  id: number;
  user_id: number;
  bus_id?: number | null;
  type: 'LOST' | 'FOUND';
  title: string;
  description: string;
  item_date: string;
  contact_details?: string | null;
  photo_url?: string | null;
  status: 'OPEN' | 'RESOLVED';
  resolved_by_admin_id?: number | null;
  resolved_by_name?: string | null;
  resolution_note?: string | null;
  created_at: string;
  updated_at?: string | null;
  reporter_name?: string;
  reporter_role?: string | null;
  reporter_phone?: string;
  bus_number?: string;
}

export interface BreakdownReport {
  id: number;
  trip_id: number;
  bus_id: number;
  driver_user_id: number;
  description: string;
  latitude?: number | null;
  longitude?: number | null;
  status: 'REPORTED' | 'IN_PROGRESS' | 'RESOLVED';
  resolution_note?: string | null;
  resolved_by_name?: string | null;
  resolved_at?: string | null;
  reported_at: string;
  bus_number?: string;
  driver_name?: string;
  driver_phone?: string;
}

export interface CoordinatorPermissions {
  id?: number;
  coordinator_user_id: number;
  can_control_trip: boolean;
  can_manage_approvals: boolean;
  can_manage_complaints: boolean;
  can_manage_lost_found: boolean;
  can_view_fee_receipts: boolean;
  can_create_announcements: boolean;
  can_manage_breakdowns: boolean;
  can_view_emergencies: boolean;
  updated_at?: string;
}

export interface ComplaintItem {
  id: number;
  user_id: number;
  user_role: UserRole;
  bus_id?: number | null;
  category: string;
  subject: string;
  description: string;
  approval_status?: 'PENDING' | 'APPROVED' | 'REJECTED';
  approved_by_name?: string | null;
  approval_note?: string | null;
  approved_at?: string | null;
  status: 'PENDING' | 'IN_PROGRESS' | 'RESOLVED';
  resolution_note?: string | null;
  resolved_by_name?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
  user_name?: string;
  user_phone?: string;
  bus_number?: string;
}

export interface AnnouncementItem {
  id: number;
  created_by_user_id: number;
  created_by_role: 'ADMIN' | 'COORDINATOR';
  created_by_name?: string;
  title: string;
  message: string;
  audience: 'ALL' | 'STUDENTS' | 'DRIVERS' | 'STAFF' | 'PARENTS' | 'COORDINATORS' | 'BUS_SPECIFIC';
  bus_id?: number | null;
  bus_number?: string | null;
  priority: 'NORMAL' | 'IMPORTANT' | 'URGENT';
  created_at: string;
}

export interface EmergencyAlertItem {
  id: number;
  user_id: number;
  user_role: string;
  bus_id?: number | null;
  trip_id?: number | null;
  emergency_type: 'MEDICAL' | 'ACCIDENT' | 'SAFETY' | 'SOS' | 'BREAKDOWN' | 'OTHER';
  message: string;
  latitude?: number | null;
  longitude?: number | null;
  status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';
  handled_by_name?: string | null;
  resolution_note?: string | null;
  created_at: string;
  resolved_at?: string | null;
  reporter_name?: string;
  reporter_phone?: string;
  bus_number?: string;
}

export interface AuditLog {
  id: number;
  actor_user_id?: number | null;
  actor_name?: string;
  action: string;
  target_type: string;
  target_id?: number | null;
  details: string;
  ip_address?: string | null;
  created_at: string;
}
