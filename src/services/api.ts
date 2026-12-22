import { Platform } from 'react-native';
import { User, UserRole } from '../types';

// Cloud (Render / Railway) URL — deploy kelyavar ithe taka, e.g. 'https://where-is-my-bus-hdk2.onrender.com'
const CLOUD_SERVER_URL = 'https://where-is-my-bus-hdk2.onrender.com';

// Real phone vapraycha asel tar laptop cha IPv4 ithe tak, jase '192.168.1.5'
// Kinva app chya Login screen varun 'Server IP' button madhun pan set karu shakto.
const REAL_PHONE_IP = '10.189.101.52';

const PORT = 5001;

const DEFAULT_HOST = REAL_PHONE_IP
  ? REAL_PHONE_IP
  : Platform.OS === 'android'
  ? '10.0.2.2'
  : 'localhost';

function normalizeServerRoot(input: string): string {
  const cleaned = input.trim().replace(/\/+$/, '').replace(/\/api$/i, '');
  if (/^https?:\/\//i.test(cleaned)) {
    return cleaned;
  }
  const hostOnly = cleaned.replace(/:\d+.*$/, '');
  return `http://${hostOnly}:${PORT}`;
}

const DEFAULT_ROOT = CLOUD_SERVER_URL
  ? normalizeServerRoot(CLOUD_SERVER_URL)
  : `http://${DEFAULT_HOST}:${PORT}`;

export const API_BASE_URL = `${DEFAULT_ROOT}/api`;

class ApiService {
  private token: string | null = null;
  private currentUser: User | null = null;
  private activeRoot: string = DEFAULT_ROOT;
  private customRoot: string | null = null;

  setToken(token: string | null) {
    this.token = token;
  }

  setCurrentUser(user: User | null) {
    this.currentUser = user;
  }

  getCurrentUser(): User | null {
    return this.currentUser;
  }

  setServerHost(hostOrUrl: string) {
    const trimmed = hostOrUrl.trim();
    if (trimmed) {
      const root = normalizeServerRoot(trimmed);
      this.customRoot = root;
      this.activeRoot = root;
    } else {
      this.customRoot = null;
      this.activeRoot = DEFAULT_ROOT;
    }
  }

  getServerUrl(): string {
    return `${this.activeRoot}/api`;
  }

  getFileUrl(relativeOrFull?: string | null): string | null {
    if (!relativeOrFull) return null;
    if (/^https?:\/\//i.test(relativeOrFull)) return relativeOrFull;
    const cleanPath = relativeOrFull.startsWith('/') ? relativeOrFull : `/${relativeOrFull}`;
    return `${this.activeRoot}${cleanPath}`;
  }

  private getCandidateBaseUrls(): string[] {
    if (this.customRoot) {
      return [`${this.customRoot}/api`];
    }
    if (CLOUD_SERVER_URL) {
      return [`${normalizeServerRoot(CLOUD_SERVER_URL)}/api`];
    }
    if (Platform.OS === 'android') {
      const hosts = Array.from(
        new Set([REAL_PHONE_IP, '10.0.2.2', '127.0.0.1'].filter(Boolean))
      );
      return hosts.map(h => `http://${h}:${PORT}/api`);
    }
    return [`http://localhost:${PORT}/api`];
  }

  private async fetchWithTimeout(url: string, options: RequestInit, timeoutMs: number): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        ...options,
        signal: controller.signal as any
      });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async request(endpoint: string, options: RequestInit = {}): Promise<any> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...((options.headers as Record<string, string>) || {})
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    const candidates = this.getCandidateBaseUrls();
    let res: Response | null = null;

    for (const baseUrl of candidates) {
      try {
        const timeoutMs = baseUrl.startsWith('https://') ? 60000 : 6000;
        res = await this.fetchWithTimeout(`${baseUrl}${endpoint}`, { ...options, headers }, timeoutMs);
        // Remember host that responded
        this.activeRoot = baseUrl.replace(/\/api$/, '');
        break;
      } catch {
        res = null;
      }
    }

    if (!res) {
      throw new Error(
        `Cannot connect to backend (${this.getServerUrl()}). Make sure "cd backend && npm start" is running. If using a physical phone on Wi-Fi, tap Server IP on Login screen.`
      );
    }

    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.message || `HTTP error ${res.status}`);
    }
    return json;
  }

  private post(endpoint: string, body: any = {}) {
    return this.request(endpoint, { method: 'POST', body: JSON.stringify(body) });
  }

  private put(endpoint: string, body: any = {}) {
    return this.request(endpoint, { method: 'PUT', body: JSON.stringify(body) });
  }

  private patch(endpoint: string, body: any = {}) {
    return this.request(endpoint, { method: 'PATCH', body: JSON.stringify(body) });
  }

  /* ---------- AUTH & PROFILE ---------- */
  async login(role: UserRole, identifier: string, password?: string) {
    return this.post('/auth/login', { role, identifier, password });
  }

  async register(
    data: any,
    photoFile?: { uri: string; name?: string; type?: string } | null,
    receiptFile?: { uri: string; name?: string; type?: string } | null
  ) {
    if ((!photoFile || !photoFile.uri) && (!receiptFile || !receiptFile.uri)) {
      return this.post('/auth/register', data);
    }

    const form = new FormData();
    Object.entries(data).forEach(([k, v]) => {
      if (v !== undefined && v !== null) {
        form.append(k, String(v));
      }
    });
    if (photoFile && photoFile.uri) {
      const cleanUri = Platform.OS === 'android' ? photoFile.uri : photoFile.uri.replace('file://', '');
      const cleanName = (photoFile.name || `student_photo_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const cleanType = photoFile.type || 'image/jpeg';
      form.append('photo', {
        uri: cleanUri,
        name: cleanName,
        type: cleanType
      } as any);
    }
    if (receiptFile && receiptFile.uri) {
      const cleanUri = Platform.OS === 'android' ? receiptFile.uri : receiptFile.uri.replace('file://', '');
      const cleanName = (receiptFile.name || `receipt_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const cleanType = receiptFile.type || 'image/jpeg';
      form.append('receipt', {
        uri: cleanUri,
        name: cleanName,
        type: cleanType
      } as any);
    }

    let res: Response | null = null;
    for (const baseUrl of this.getCandidateBaseUrls()) {
      try {
        const timeoutMs = baseUrl.startsWith('https://') ? 60000 : 10000;
        res = await this.fetchWithTimeout(
          `${baseUrl}/auth/register`,
          {
            method: 'POST',
            body: form as any
          },
          timeoutMs
        );
        this.activeRoot = baseUrl.replace(/\/api$/, '');
        break;
      } catch {
        res = null;
      }
    }

    if (!res) {
      throw new Error(`Cannot connect to server (${this.getServerUrl()}). Check backend & IP.`);
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || `HTTP error ${res.status}`);
    return json;
  }

  async getProfile() {
    return this.request('/auth/profile');
  }

  async updateProfile(data: any) {
    return this.put('/auth/profile', data);
  }

  async logout() {
    return this.post('/auth/logout', {}).catch(() => null);
  }

  async warmup() {
    return this.request('/health').catch(() => null);
  }

  async getPublicBusesAndRoutes(routeId?: number) {
    return this.request(routeId ? `/buses/public?routeId=${routeId}` : '/buses/public');
  }

  async getBuses(routeId?: number) {
    return this.request(routeId ? `/buses?routeId=${routeId}` : '/buses');
  }

  /* ---------- STUDENT ---------- */
  async getStudentDashboard() {
    return this.request('/student/dashboard');
  }

  async uploadStudentReceipt(
    amount: number,
    semester: string,
    file?: { uri: string; name?: string; type?: string }
  ) {
    const form = new FormData();
    form.append('amount', String(amount));
    form.append('term_semester', semester);
    if (file && file.uri) {
      const cleanUri = Platform.OS === 'android' ? file.uri : file.uri.replace('file://', '');
      const cleanName = (file.name || `receipt_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
      const cleanType = file.type || 'image/jpeg';
      form.append('receipt', {
        uri: cleanUri,
        name: cleanName,
        type: cleanType
      } as any);
      form.append('receipt_original_name', cleanName);
    }

    let res: Response | null = null;
    for (const baseUrl of this.getCandidateBaseUrls()) {
      try {
        res = await this.fetchWithTimeout(
          `${baseUrl}/student/receipts`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${this.token}` },
            body: form as any
          },
          10000
        );
        break;
      } catch {
        res = null;
      }
    }

    if (!res) {
      throw new Error(`Cannot connect to server (${this.getServerUrl()}). Check backend & IP.`);
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || `HTTP error ${res.status}`);
    return json;
  }

  async removeStudentReceipt(receiptId?: number) {
    const endpoint = receiptId ? `/student/receipts/${receiptId}` : '/student/receipt';
    return this.request(endpoint, { method: 'DELETE' });
  }

  async updateStudentRoute(data: {
    route_id: number;
    trip_direction: 'TO_COLLEGE' | 'FROM_COLLEGE';
    pickup_point: string;
    drop_location: string;
  }) {
    return this.put('/student/route', data);
  }

  async uploadStudentPhoto(file: { uri: string; name?: string; type?: string }) {
    const form = new FormData();
    const cleanUri = Platform.OS === 'android' ? file.uri : file.uri.replace('file://', '');
    const cleanName = (file.name || `student_photo_${Date.now()}.jpg`).replace(/[^a-zA-Z0-9._-]/g, '_');
    const cleanType = file.type || 'image/jpeg';
    form.append('photo', {
      uri: cleanUri,
      name: cleanName,
      type: cleanType
    } as any);

    let res: Response | null = null;
    for (const baseUrl of this.getCandidateBaseUrls()) {
      try {
        res = await this.fetchWithTimeout(
          `${baseUrl}/student/photo`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${this.token}` },
            body: form as any
          },
          10000
        );
        break;
      } catch {
        res = null;
      }
    }
    if (!res) {
      throw new Error(`Cannot connect to server (${this.getServerUrl()}). Check backend & IP.`);
    }
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.message || `HTTP error ${res.status}`);
    return json;
  }

  async removeStudentPhoto() {
    return this.request('/student/photo', { method: 'DELETE' });
  }

  /* ---------- STAFF / PARENT / COORDINATOR / DRIVER ---------- */
  async getStaffDashboard() {
    return this.request('/staff/dashboard');
  }

  async getParentDashboard() {
    return this.request('/parent/dashboard');
  }

  async getCoordinatorDashboard() {
    return this.request('/coordinator/dashboard');
  }

  async getCoordinatorReceipts() {
    return this.request('/coordinator/receipts');
  }

  async getCoordinatorApprovals() {
    return this.request('/coordinator/approvals');
  }

  async reviewCoordinatorReceipt(
    id: number,
    decision: 'APPROVED' | 'REJECTED',
    rejection_reason?: string
  ) {
    if (decision === 'REJECTED') {
      return this.post(`/coordinator/approvals/receipts/${id}/reject`, { reason: rejection_reason });
    }
    return this.post(`/coordinator/approvals/receipts/${id}/approve`, {});
  }

  async reviewCoordinatorStaff(id: number, decision: 'APPROVED' | 'REJECTED', reason?: string) {
    if (decision === 'REJECTED') {
      return this.post(`/coordinator/approvals/staff/${id}/reject`, { reason });
    }
    return this.post(`/coordinator/approvals/staff/${id}/approve`, {});
  }

  async getDriverDashboard() {
    return this.request('/driver/dashboard');
  }

  /* ---------- ADMIN ---------- */
  async getAdminDashboard() {
    return this.request('/admin/dashboard');
  }

  async getAdminStats() {
    const r = await this.request('/admin/dashboard');
    return { success: true, data: r.data.stats, stats: r.data.stats };
  }

  async getAdminReceipts() {
    const r = await this.request('/admin/dashboard');
    return { success: true, data: r.data.receipts || r.data.pendingReceipts };
  }

  async getAdminStaffRequests() {
    const r = await this.request('/admin/dashboard');
    return { success: true, data: r.data.staffList || r.data.pendingStaff };
  }

  async getAdminBuses() {
    return this.request('/admin/buses');
  }

  async getAdminRoutes() {
    return this.request('/admin/routes');
  }

  async getAdminUsers(role?: string) {
    return this.request(`/admin/users${role ? `?role=${role}` : ''}`);
  }

  async createUser(data: any) {
    return this.post('/admin/users/create', data);
  }

  async updateAdminSettings(settings: {
    staff_fee_payment_enabled?: boolean;
    staff_salary_deduction_enabled?: boolean;
  }) {
    return this.patch('/admin/settings', settings);
  }

  async reverseTrip(tripId?: number) {
    return this.post('/trips/reverse', { trip_id: tripId });
  }

  async createBus(data: any) {
    return this.post('/admin/buses', data);
  }

  async updateBus(id: number, data: any) {
    return this.patch(`/admin/buses/${id}`, data);
  }

  async deleteBus(id: number) {
    return this.request(`/admin/buses/${id}`, { method: 'DELETE' });
  }

  async updateUser(id: number, data: any) {
    return this.patch(`/admin/users/${id}`, data);
  }

  async createRoute(data: any) {
    return this.post('/admin/routes', data);
  }

  async updateRoute(id: number, data: any) {
    return this.patch(`/admin/routes/${id}`, data);
  }

  async deleteRoute(id: number) {
    return this.request(`/admin/routes/${id}`, { method: 'DELETE' });
  }

  async changeBusDriver(
    busId: number,
    driverUserId: number | null,
    forceEndActiveTrip: boolean = false
  ) {
    return this.post(`/admin/buses/${busId}/change-driver`, {
      driver_user_id: driverUserId,
      force_end_active_trip: forceEndActiveTrip
    });
  }

  async changeBusCoordinator(busId: number, coordinatorUserId: number | null) {
    return this.post(`/admin/buses/${busId}/change-coordinator`, { coordinator_user_id: coordinatorUserId });
  }

  async allocateBus(
    busId: number,
    data: {
      route_id: number;
      driver_user_id?: number | null;
      coordinator_user_id?: number | null;
      student_fee?: number;
      staff_fee?: number;
    }
  ) {
    return this.post(`/admin/buses/${busId}/allocate`, data);
  }

  async deallocateBus(busId: number, forceEndActiveTrip: boolean = false) {
    return this.post(`/admin/buses/${busId}/deallocate`, {
      force_end_active_trip: forceEndActiveTrip
    });
  }

  async closeOrphanedTrip(tripId: number) {
    return this.post(`/admin/trips/${tripId}/close-orphaned`, {});
  }

  async getAssignedBusesReport() {
    return this.request('/admin/reports/assigned-buses');
  }

  async exportAssignedBusesReport() {
    return this.request('/admin/reports/assigned-buses/export');
  }

  async getBusWiseReport(busId: number) {
    return this.request(`/admin/reports/bus-wise/${busId}`);
  }

  async exportBusWiseReport(busId: number) {
    return this.request(`/admin/reports/bus-wise/${busId}/export`);
  }

  async reviewStudentReceipt(
    id: number,
    decision: 'APPROVED' | 'REJECTED',
    rejection_reason?: string,
    busId?: number
  ) {
    if (decision === 'REJECTED') {
      return this.post(`/admin/receipts/${id}/reject`, { reason: rejection_reason });
    }
    let bus = busId;
    if (!bus) {
      const buses = await this.request('/admin/buses');
      const first = (buses.data || []).find((b: any) => b.is_active) || (buses.data || [])[0];
      if (!first) throw new Error('Please create a bus first.');
      bus = first.id;
    }
    return this.post(`/admin/receipts/${id}/approve`, { bus_id: bus });
  }

  async allowReceiptReupload(receiptId: number) {
    return this.post(`/admin/receipts/${receiptId}/allow-reupload`, {});
  }

  async reviewStaffRequest(id: number, decision: 'APPROVED' | 'REJECTED', busId?: number, reason?: string) {
    if (decision === 'REJECTED') {
      return this.post(`/admin/staff/${id}/reject`, { reason });
    }
    return this.post(`/admin/staff/${id}/approve`, { bus_id: busId });
  }

  async toggleTripPermission(busId: number, coordinatorId: number, isPermitted: boolean) {
    return this.post('/admin/trip-permission', {
      bus_id: busId,
      coordinator_user_id: coordinatorId,
      is_permitted: isPermitted
    });
  }

  async updateCoordinatorPermissions(coordinatorUserId: number, permissions: Record<string, boolean>) {
    return this.post('/admin/permissions/coordinator', {
      coordinator_user_id: coordinatorUserId,
      permissions
    });
  }

  async getAuditLogs() {
    return this.request('/admin/audit');
  }

  async getAdminLiveTracking() {
    return this.request('/admin/live-tracking');
  }

  /* ---------- TRIPS ---------- */
  async startTrip(
    busId: number,
    startLat?: number,
    startLng?: number,
    direction: 'TO_COLLEGE' | 'FROM_COLLEGE' = 'TO_COLLEGE'
  ) {
    const res = await this.post('/trip/start', {
      bus_id: busId,
      start_lat: startLat,
      start_lng: startLng,
      direction
    });
    const tripId = res?.trip?.id ?? res?.trip_id;
    if (startLat != null && startLng != null) {
      await this.post('/trip/location', {
        trip_id: tripId,
        latitude: startLat,
        longitude: startLng,
        speed: 0,
        traveled_km: 0
      }).catch(() => null);
    }
    return res;
  }

  async endTrip(tripId?: number) {
    return this.post('/trip/end', { trip_id: tripId });
  }

  async postLocation(
    tripId: number | undefined,
    latitude: number,
    longitude: number,
    speed: number = 35,
    traveledKm?: number
  ) {
    return this.post('/trip/location', {
      trip_id: tripId,
      latitude,
      longitude,
      speed,
      traveled_km: traveledKm
    });
  }

  /* ---------- NOTIFICATIONS ---------- */
  async getNotifications() {
    return this.request('/notifications');
  }

  async markNotificationsRead() {
    return this.post('/notifications/read', {});
  }

  async registerFcmToken(token: string) {
    return this.post('/notifications/fcm-token', { token, platform: Platform.OS });
  }

  async unregisterFcmToken(token?: string) {
    return this.request('/notifications/fcm-token', {
      method: 'DELETE',
      body: JSON.stringify({ token })
    }).catch(() => null);
  }

  /* ---------- LOST & FOUND ---------- */
  async getLostFound(filters?: { bus_id?: number; type?: string; status?: string }) {
    const params: string[] = [];
    if (filters?.bus_id) params.push(`bus_id=${filters.bus_id}`);
    if (filters?.type) params.push(`type=${filters.type}`);
    if (filters?.status) params.push(`status=${filters.status}`);
    const qs = params.length > 0 ? `?${params.join('&')}` : '';
    return this.request(`/lost-found${qs}`);
  }

  async createLostFound(item: any) {
    return this.post('/lost-found', item);
  }

  async updateLostFound(id: number, updates: any) {
    return this.put(`/lost-found/${id}`, updates);
  }

  async resolveLostFound(id: number, resolutionNote?: string) {
    return this.post(`/lost-found/${id}/resolve`, { resolution_note: resolutionNote });
  }

  /* ---------- BREAKDOWN ---------- */
  async reportBreakdown(busId: number, description: string, lat?: number, lng?: number) {
    return this.post('/driver/breakdown', { bus_id: busId, description, latitude: lat, longitude: lng });
  }

  async getBreakdowns() {
    return this.request('/breakdown');
  }

  async updateBreakdownStatus(
    id: number,
    status: 'REPORTED' | 'IN_PROGRESS' | 'RESOLVED',
    resolutionNote?: string
  ) {
    return this.patch(`/breakdown/${id}/status`, { status, resolution_note: resolutionNote });
  }

  /* ---------- COMPLAINTS ---------- */
  async getComplaints(filters?: { status?: string; role?: string; bus_id?: number }) {
    const params: string[] = [];
    if (filters?.status) params.push(`status=${filters.status}`);
    if (filters?.role) params.push(`role=${filters.role}`);
    if (filters?.bus_id) params.push(`bus_id=${filters.bus_id}`);
    const qs = params.length > 0 ? `?${params.join('&')}` : '';
    return this.request(`/complaints${qs}`);
  }

  async createComplaint(data: {
    category: string;
    subject: string;
    description: string;
    bus_id?: number | null;
  }) {
    return this.post('/complaints', data);
  }

  async reviewComplaintApproval(
    id: number,
    approval_status: 'APPROVED' | 'REJECTED',
    approval_note?: string
  ) {
    return this.patch(`/complaints/${id}/approval`, { approval_status, approval_note });
  }

  async updateComplaintStatus(
    id: number,
    status: 'PENDING' | 'IN_PROGRESS' | 'RESOLVED',
    resolutionNote?: string
  ) {
    return this.patch(`/complaints/${id}/status`, { status, resolution_note: resolutionNote });
  }

  /* ---------- ANNOUNCEMENTS ---------- */
  async getAnnouncements() {
    return this.request('/announcements');
  }

  async createAnnouncement(data: {
    title: string;
    message: string;
    audience: string;
    bus_id?: number | null;
    priority?: 'NORMAL' | 'IMPORTANT' | 'URGENT';
  }) {
    return this.post('/announcements', data);
  }

  async deleteAnnouncement(id: number) {
    return this.request(`/announcements/${id}`, { method: 'DELETE' });
  }

  /* ---------- EMERGENCY / SOS ---------- */
  async getEmergencies() {
    return this.request('/emergency');
  }

  async triggerSos(data: {
    emergency_type: 'MEDICAL' | 'ACCIDENT' | 'SAFETY' | 'SOS' | 'BREAKDOWN' | 'OTHER';
    message: string;
    bus_id?: number | null;
    latitude?: number | null;
    longitude?: number | null;
  }) {
    return this.post('/emergency/sos', data);
  }

  async updateEmergencyStatus(
    id: number,
    status: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED',
    resolutionNote?: string
  ) {
    return this.patch(`/emergency/${id}/status`, { status, resolution_note: resolutionNote });
  }
}

export const api = new ApiService();
