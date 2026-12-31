import { Platform, NativeModules } from 'react-native';
import { SecureSessionService, AdminSession, StudentSession } from './secureSession';
import { SyncQueueService, FlushResult } from './syncQueue';
import { getDeviceId, getDeviceModel } from './deviceId';
import { AdminRole } from '../types';

function isLocalDevHost(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?(\/|$)/i.test(
    url.trim()
  );
}

function isTunnelHost(host: string): boolean {
  return /\.(exp\.direct|ngrok\.io|ngrok-free\.app|ngrok\.app|trycloudflare\.com)$/i.test(host.trim());
}

const getDevServerHost = (): string => {
  // 1. Web browser: prefer same hostname when EXPO_PUBLIC_API_URL is just an auto-injected local IP
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location) {
    const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
    if (envUrl && envUrl.startsWith('https://')) {
      return envUrl;
    }
    const hostname = window.location.hostname || 'localhost';
    const protocol = window.location.protocol === 'https:' ? 'https:' : 'http:';
    return `${protocol}//${hostname}:5000/api`;
  }

  // 2. Explicit environment override (includes auto-configured LAN IP from scripts/start.js)
  if (process.env.EXPO_PUBLIC_API_URL) {
    const configured = process.env.EXPO_PUBLIC_API_URL.trim().replace(/\/+$/, '');
    if (configured.startsWith('https://') || isLocalDevHost(configured)) {
      return configured;
    }
    console.warn('[API Security] Refusing insecure HTTP remote API URL; falling back to local dev host.');
  }

  // 3. Real mobile device or simulator via Metro bundle script URL (ignore tunnel domains that don't forward :5000)
  try {
    const scriptURL = NativeModules.SourceCode?.scriptURL;
    if (scriptURL) {
      const address = scriptURL.split('://')[1]?.split('/')[0];
      const host = address?.split(':')[0];
      if (host && host !== '127.0.0.1' && host !== 'localhost' && !isTunnelHost(host)) {
        return `http://${host}:5000/api`;
      }
    }
  } catch {
    // ignore
  }

  // 4. Fallback: Android emulator uses 10.0.2.2, iOS simulator uses localhost
  return Platform.OS === 'android' ? 'http://10.0.2.2:5000/api' : 'http://localhost:5000/api';
};

export const API_BASE_URL = getDevServerHost();

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
  status?: number;
}

type TokenScope = 'auto' | 'admin' | 'student' | 'none';

function resolveTokenScope(endpoint: string, method: string): TokenScope {
  const path = endpoint.split('?')[0];
  const m = method.toUpperCase();

  if (path === '/health' || path === '/auth/admin/login' || path === '/auth/student/login' || path === '/auth/student/register') {
    return 'none';
  }
  if (path === '/auth/student/change-password' || path === '/auth/student/account') {
    return 'student';
  }
  if (
    path.startsWith('/admin/') ||
    path.startsWith('/health-logs') ||
    path === '/academics/update' ||
    /^\/outings\/[^/]+\/(exit|return)$/.test(path) ||
    /^\/leaves\/[^/]+\/return$/.test(path) ||
    /^\/ao\/petitions\/[^/]+\/(approve|reject)$/.test(path) ||
    (path === '/gate-logs' && m === 'POST')
  ) {
    return 'admin';
  }
  if (
    (path === '/profile' && m === 'PUT') ||
    (m === 'POST' && ['/outings', '/leaves', '/grievances', '/mess/ratings', '/ao/petitions', '/vehicle-bookings'].includes(path))
  ) {
    return 'student';
  }
  return 'auto';
}

function getTokenForScope(scope: TokenScope): { token: string | null; isAdmin: boolean } {
  if (scope === 'none') return { token: null, isAdmin: false };
  if (scope === 'admin') return { token: SecureSessionService.getCachedToken(), isAdmin: true };
  if (scope === 'student') return { token: SecureSessionService.getCachedStudentToken(), isAdmin: false };

  const studentToken = SecureSessionService.getCachedStudentToken();
  if (studentToken) return { token: studentToken, isAdmin: false };
  const adminToken = SecureSessionService.getCachedToken();
  return { token: adminToken, isAdmin: Boolean(adminToken) };
}

class ApiClient {
  private baseUrl: string = API_BASE_URL;

  setBaseUrl(url: string) {
    const clean = url.trim().replace(/\/+$/, '');
    if (!clean.startsWith('https://') && !isLocalDevHost(clean)) {
      throw new Error('Production API URLs must use HTTPS.');
    }
    this.baseUrl = clean;
  }

  getBaseUrl() {
    return this.baseUrl;
  }

  private buildHeaders(extra?: HeadersInit, tokenOverride?: string | null): HeadersInit {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (tokenOverride) {
      headers.Authorization = `Bearer ${tokenOverride}`;
    }
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      Object.assign(headers, extra);
    }
    return headers;
  }

  async checkHealth(): Promise<{ online: boolean; url: string; timestamp?: string; integrity?: any }> {
    try {
      const res = await this.request<{ status: string; timestamp: string; integrity?: any }>('/health');
      if (res && (res.status === 'online' || res.status === 'degraded')) {
        return {
          online: res.status === 'online',
          url: this.baseUrl,
          timestamp: res.timestamp,
          integrity: res.integrity,
        };
      }
      return { online: false, url: this.baseUrl };
    } catch {
      return { online: false, url: this.baseUrl };
    }
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    scopeOverride?: TokenScope,
    queueIfOffline: boolean = false
  ): Promise<T | null> {
    const method = (options.method || 'GET').toUpperCase();
    const scope = scopeOverride || resolveTokenScope(endpoint, method);
    const { token, isAdmin } = getTokenForScope(scope);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        ...options,
        signal: controller.signal,
        headers: this.buildHeaders(options.headers, token),
      });

      if (response.status === 401 && token && !endpoint.startsWith('/auth/admin/login') && !endpoint.startsWith('/auth/student/login')) {
        if (isAdmin) {
          SecureSessionService.notifyUnauthorized();
        } else {
          SecureSessionService.notifyStudentUnauthorized();
        }
        return null;
      }

      if (!response.ok) {
        return null;
      }

      return (await response.json()) as T;
    } catch {
      // Optionally enqueue offline student mutations so they replay automatically when back online
      if (queueIfOffline && (method === 'POST' || method === 'PUT' || method === 'DELETE')) {
        let parsedBody: unknown;
        if (typeof options.body === 'string') {
          try {
            parsedBody = JSON.parse(options.body);
          } catch {
            parsedBody = undefined;
          }
        }
        await SyncQueueService.enqueue({
          endpoint,
          method: method as 'POST' | 'PUT' | 'DELETE',
          body: parsedBody,
        }).catch(() => {});
      }
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async requestStrict<T>(
    endpoint: string,
    options: RequestInit = {},
    scopeOverride?: TokenScope
  ): Promise<ApiResult<T>> {
    const method = (options.method || 'GET').toUpperCase();
    const scope = scopeOverride || resolveTokenScope(endpoint, method);
    const { token, isAdmin } = getTokenForScope(scope);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);

    try {
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        ...options,
        signal: controller.signal,
        headers: this.buildHeaders(options.headers, token),
      });

      let payload: any = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (
        response.status === 401 &&
        token &&
        !endpoint.startsWith('/auth/admin/login') &&
        !endpoint.startsWith('/auth/student/login') &&
        !endpoint.startsWith('/auth/student/change-password') &&
        !endpoint.startsWith('/auth/student/account')
      ) {
        if (isAdmin) {
          SecureSessionService.notifyUnauthorized();
        } else {
          SecureSessionService.notifyStudentUnauthorized();
        }
      }

      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          code: payload?.code,
          error: payload?.error || `Request failed (${response.status}).`,
        };
      }

      return { ok: true, status: response.status, data: payload as T };
    } catch (err: any) {
      const isAbort = err?.name === 'AbortError';
      return {
        ok: false,
        status: 0,
        error: isAbort
          ? `Connection timed out reaching ${this.baseUrl}. Verify the backend server is running and both devices are on the same Wi-Fi (port 5000 allowed in firewall).`
          : `Backend server is offline (could not reach ${this.baseUrl}). Ensure backend is running, phone & PC are on the same Wi-Fi, and port 5000 is allowed in Windows Firewall.`,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async flushSyncQueue(): Promise<FlushResult> {
    if (!SecureSessionService.getCachedStudentToken()) {
      const remaining = await SyncQueueService.getPendingCount();
      return { flushed: 0, remaining, dropped: 0 };
    }
    return SyncQueueService.flush(async (item) => {
      return this.requestStrict(
        item.endpoint,
        {
          method: item.method,
          body: item.body !== undefined ? JSON.stringify(item.body) : undefined,
        },
        'student'
      );
    });
  }

  // =========================================================
  // ADMIN AUTHENTICATION & SECURITY AUDIT
  // =========================================================
  async adminLogin(email: string, password: string, role?: AdminRole): Promise<ApiResult<AdminSession>> {
    const result = await this.requestStrict<AdminSession>(
      '/auth/admin/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password, role }),
      },
      'none'
    );
    if (result.ok && result.data?.token) {
      await SecureSessionService.saveSession(result.data);
    }
    return result;
  }

  async verifySession(): Promise<ApiResult<AdminSession['user'] & { expiresAt: string }>> {
    return this.requestStrict('/auth/me', {}, 'admin');
  }

  async logout(): Promise<void> {
    try {
      await this.request('/auth/logout', { method: 'POST' }, 'admin');
    } finally {
      await SecureSessionService.clearSession();
    }
  }

  // =========================================================
  // STUDENT AUTHENTICATION & ACCOUNT LIFECYCLE
  // =========================================================
  async studentLogin(usn: string, password: string): Promise<ApiResult<StudentSession>> {
    const [deviceId, deviceModel] = await Promise.all([getDeviceId(), Promise.resolve(getDeviceModel())]);
    const result = await this.requestStrict<StudentSession>(
      '/auth/student/login',
      {
        method: 'POST',
        body: JSON.stringify({ usn, password, deviceId, deviceModel }),
      },
      'none'
    );
    if (result.ok && result.data?.token) {
      await SecureSessionService.saveStudentSession(result.data);
    }
    return result;
  }

  async studentRegister(payload: {
    usn: string;
    name: string;
    email: string;
    password: string;
    branch?: string;
    hostelBlock?: string;
    roomNumber?: string;
    contactNumber?: string;
    guardianContact?: string;
  }): Promise<ApiResult<StudentSession>> {
    const [deviceId, deviceModel] = await Promise.all([getDeviceId(), Promise.resolve(getDeviceModel())]);
    const result = await this.requestStrict<StudentSession>(
      '/auth/student/register',
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, deviceId, deviceModel }),
      },
      'none'
    );
    if (result.ok && result.data?.token) {
      await SecureSessionService.saveStudentSession(result.data);
    }
    return result;
  }

  async requestDeviceReset(params: {
    identifier?: string;
    password?: string;
    reason?: string;
  }): Promise<ApiResult<{ success: boolean; message: string; request?: any }>> {
    const [deviceId, deviceModel] = await Promise.all([getDeviceId(), Promise.resolve(getDeviceModel())]);
    const useToken = Boolean(SecureSessionService.getCachedStudentToken()) && !params.password;
    return this.requestStrict(
      '/auth/student/request-device-reset',
      {
        method: 'POST',
        body: JSON.stringify({
          usn: params.identifier,
          password: params.password,
          reason: params.reason || 'Student requested device change',
          deviceId,
          deviceModel,
        }),
      },
      useToken ? 'student' : 'none'
    );
  }

  async getDeviceResetRequests() {
    return this.request<any[]>('/admin/device-resets', {}, 'admin');
  }

  async approveDeviceReset(id: string, remarks?: string) {
    return this.requestStrict<{ success: boolean; request: any }>(
      `/admin/device-resets/${encodeURIComponent(id)}/approve`,
      {
        method: 'PUT',
        body: JSON.stringify({ remarks }),
      },
      'admin'
    );
  }

  async rejectDeviceReset(id: string, remarks?: string) {
    return this.requestStrict<{ success: boolean; request: any }>(
      `/admin/device-resets/${encodeURIComponent(id)}/reject`,
      {
        method: 'PUT',
        body: JSON.stringify({ remarks }),
      },
      'admin'
    );
  }

  async adminResetStudentDevice(usn: string) {
    return this.requestStrict<{ success: boolean; message: string }>(
      `/admin/students/${encodeURIComponent(usn)}/reset-device`,
      { method: 'POST' },
      'admin'
    );
  }

  async verifyStudentSession(): Promise<ApiResult<StudentSession['user'] & { expiresAt: string }>> {
    return this.requestStrict('/auth/me', {}, 'student');
  }

  async studentChangePassword(currentPassword: string, newPassword: string): Promise<ApiResult<{ success: boolean; message: string }>> {
    return this.requestStrict(
      '/auth/student/change-password',
      {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      },
      'student'
    );
  }

  async adminDeleteStudentAccount(usn: string): Promise<ApiResult<{ success: boolean; message: string }>> {
    return this.requestStrict<{ success: boolean; message: string }>(
      `/admin/students/${encodeURIComponent(usn)}`,
      { method: 'DELETE' },
      'admin'
    );
  }

  async studentLogout(): Promise<void> {
    try {
      await this.request('/auth/logout', { method: 'POST' }, 'student');
    } finally {
      await SecureSessionService.clearStudentSession();
    }
  }

  async getAuditLogs(limit: number = 100) {
    return this.request<any[]>(`/admin/audit-logs?limit=${encodeURIComponent(String(limit))}`, {}, 'admin');
  }

  async getIntegrityStatus() {
    return this.request<any>('/admin/integrity', {}, 'admin');
  }

  // Profile
  async getProfile() {
    return this.request<any>('/profile');
  }

  async updateProfile(profile: any) {
    return this.request<any>(
      '/profile',
      {
        method: 'PUT',
        body: JSON.stringify(profile),
      },
      'student',
      true
    );
  }

  // Outings
  async getOutings(usn?: string) {
    return this.request<any[]>(`/outings${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async getActiveOuting(usn?: string) {
    return this.request<any>(`/outings/active${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async applyOuting(outingData: any) {
    return this.request<any>(
      '/outings',
      {
        method: 'POST',
        body: JSON.stringify(outingData),
      },
      'student',
      true
    );
  }

  async markOutingExit(id: string, gate?: string, guard?: string) {
    return this.request<any>(
      `/outings/${encodeURIComponent(id)}/exit`,
      {
        method: 'PUT',
        body: JSON.stringify({ gate, guard }),
      },
      'admin'
    );
  }

  async markOutingReturn(id: string, gate?: string, guard?: string) {
    return this.request<any>(
      `/outings/${encodeURIComponent(id)}/return`,
      {
        method: 'PUT',
        body: JSON.stringify({ gate, guard }),
      },
      'admin'
    );
  }

  // Leaves
  async getLeaves(usn?: string) {
    return this.request<any[]>(`/leaves${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async applyLeave(leaveData: any) {
    return this.request<any>(
      '/leaves',
      {
        method: 'POST',
        body: JSON.stringify(leaveData),
      },
      'student',
      true
    );
  }

  async markLeaveReturn(id: string, gate?: string, guard?: string) {
    return this.request<any>(
      `/leaves/${encodeURIComponent(id)}/return`,
      {
        method: 'PUT',
        body: JSON.stringify({ gate, guard }),
      },
      'admin'
    );
  }

  // Notifications
  async getNotifications() {
    return this.request<any[]>('/notifications');
  }

  async markNotificationsRead() {
    return this.request<any>('/notifications/mark-read', { method: 'PUT' });
  }

  // Grievances
  async getGrievances() {
    return this.request<any[]>('/grievances');
  }

  async submitGrievance(ticket: any) {
    return this.request<any>(
      '/grievances',
      {
        method: 'POST',
        body: JSON.stringify(ticket),
      },
      'student',
      true
    );
  }

  // Mess Ratings & Food Inspection Photos
  async getMessRatings() {
    return this.request<any[]>('/mess/ratings');
  }

  async submitMessRating(rating: any) {
    return this.request<any>(
      '/mess/ratings',
      {
        method: 'POST',
        body: JSON.stringify(rating),
      },
      'student',
      true
    );
  }

  // Gate Check-In & Check-Out Movement Logs
  async getGateLogs(usn?: string) {
    return this.request<any[]>(`/gate-logs${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async recordGateLog(entry: any) {
    return this.request<any>(
      '/gate-logs',
      {
        method: 'POST',
        body: JSON.stringify(entry),
      },
      'admin'
    );
  }

  // AO Petitions (Fees Delay, Mess Bill Reduction, Study Certificate, Marks Card)
  async getAoPetitions(usn?: string) {
    return this.request<any[]>(`/ao/petitions${usn ? `?usn=${encodeURIComponent(usn)}` : ''}`);
  }

  async submitAoPetition(data: any) {
    return this.request<any>(
      '/ao/petitions',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      'student',
      true
    );
  }

  async approveAoPetition(id: string, body?: any) {
    return this.request<any>(
      `/ao/petitions/${encodeURIComponent(id)}/approve`,
      {
        method: 'PUT',
        body: JSON.stringify(body || {}),
      },
      'admin'
    );
  }

  async rejectAoPetition(id: string, body?: any) {
    return this.request<any>(
      `/ao/petitions/${encodeURIComponent(id)}/reject`,
      {
        method: 'PUT',
        body: JSON.stringify(body || {}),
      },
      'admin'
    );
  }

  // Admin Leaves Management (Warden, SWO, HOD, AO)
  async getAdminLeaves() {
    return this.request<any[]>('/admin/leaves', {}, 'admin');
  }

  async approveLeaveAdmin(id: string, approverData: any) {
    return this.request<any>(
      `/admin/leaves/${encodeURIComponent(id)}/approve`,
      {
        method: 'PUT',
        body: JSON.stringify(approverData),
      },
      'admin'
    );
  }

  async rejectLeaveAdmin(id: string, approverData: any) {
    return this.request<any>(
      `/admin/leaves/${encodeURIComponent(id)}/reject`,
      {
        method: 'PUT',
        body: JSON.stringify(approverData),
      },
      'admin'
    );
  }

  async grantEmergencyLeaveByAO(data: any) {
    return this.request<any>(
      '/admin/leaves/emergency',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      'admin'
    );
  }

  async issueDuplicateCouponByAO(data: any) {
    return this.request<any>(
      '/admin/leaves/duplicate-coupon',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      'admin'
    );
  }

  // SWO Outpass Privilege Controls
  async getBlockedStudents() {
    return this.request<any[]>('/admin/swo/blocked-students', {}, 'admin');
  }

  async swoLockOuting(data: any) {
    return this.request<any>(
      '/admin/swo/lock-outing',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      'admin'
    );
  }

  async swoPermitOuting(usn: string) {
    return this.request<any>(
      `/admin/swo/permit-outing/${encodeURIComponent(usn)}`,
      { method: 'PUT' },
      'admin'
    );
  }

  // Academics & Attendance Management
  async getAcademics() {
    return this.request<any[]>('/academics');
  }

  async updateAcademics(data: any) {
    return this.request<any>(
      '/academics/update',
      {
        method: 'PUT',
        body: JSON.stringify(data),
      },
      'admin'
    );
  }

  // Warden Health Room / Sick Bay
  async getHealthLogs() {
    return this.request<any[]>('/health-logs', {}, 'admin');
  }

  async addHealthLog(data: any) {
    return this.request<any>(
      '/health-logs',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      'admin'
    );
  }

  async dischargeHealthLog(id: string, data: any) {
    return this.request<any>(
      `/health-logs/${encodeURIComponent(id)}/discharge`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      },
      'admin'
    );
  }

  // Registered Students Directory
  async getStudents() {
    return this.request<any[]>('/admin/students', {}, 'admin');
  }

  // Vehicle Bookings
  async getVehicleBookings() {
    return this.request<any[]>('/vehicle-bookings');
  }

  async bookVehicle(data: any) {
    return this.request<any>(
      '/vehicle-bookings',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
      'student',
      true
    );
  }
}

export const api = new ApiClient();
