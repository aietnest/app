import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { AdminRole } from '../types';
import { safeJsonParse } from '../utils/security';

const ADMIN_SESSION_KEY = 'aietnest_admin_session_v1';
const STUDENT_SESSION_KEY = 'aietnest_student_session_v1';

export interface AdminSession {
  token: string;
  expiresAt: string;
  user: {
    role: AdminRole;
    roleName: string;
    adminName: string;
    department: string;
    email: string;
  };
}

export interface StudentSession {
  token: string;
  expiresAt: string;
  user: {
    role: 'Student';
    usn: string;
    name: string;
    email: string;
  };
  profile?: any;
}

// Memory-only cache (and sole storage on web so tokens are never exposed in localStorage)
let memoryAdminSession: AdminSession | null = null;
let memoryStudentSession: StudentSession | null = null;

const adminUnauthorizedListeners = new Set<() => void>();
const studentUnauthorizedListeners = new Set<() => void>();

function isExpired(session: { token?: string; expiresAt?: string } | null): boolean {
  if (!session || !session.token || !session.expiresAt) return true;
  const expMs = new Date(session.expiresAt).getTime();
  return Number.isNaN(expMs) || expMs <= Date.now();
}

async function persistValue(key: string, value: unknown): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const available = await SecureStore.isAvailableAsync();
    if (available) {
      await SecureStore.setItemAsync(key, JSON.stringify(value), {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    }
  } catch (err) {
    console.warn(`[SecureSession] Unable to persist "${key}" to SecureStore:`, err);
  }
}

async function readValue<T extends { token?: string; expiresAt?: string }>(key: string): Promise<T | null> {
  if (Platform.OS === 'web') return null;
  try {
    const available = await SecureStore.isAvailableAsync();
    if (available) {
      const raw = await SecureStore.getItemAsync(key, {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
      if (raw) {
        const parsed = safeJsonParse<T>(raw);
        if (parsed && !isExpired(parsed)) {
          return parsed;
        }
        await SecureStore.deleteItemAsync(key);
      }
    }
  } catch (err) {
    console.warn(`[SecureSession] Unable to read "${key}" from SecureStore:`, err);
  }
  return null;
}

async function removeValue(key: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const available = await SecureStore.isAvailableAsync();
    if (available) {
      await SecureStore.deleteItemAsync(key);
    }
  } catch {
    // Ignore deletion failure
  }
}

export const SecureSessionService = {
  // ===== Admin Session (backward-compatible API) =====
  async saveSession(session: AdminSession): Promise<void> {
    if (!session?.token || isExpired(session)) {
      await this.clearSession();
      return;
    }
    memoryAdminSession = session;
    await persistValue(ADMIN_SESSION_KEY, session);
  },

  async getSession(): Promise<AdminSession | null> {
    if (memoryAdminSession) {
      if (isExpired(memoryAdminSession)) {
        await this.clearSession();
        return null;
      }
      return memoryAdminSession;
    }
    const stored = await readValue<AdminSession>(ADMIN_SESSION_KEY);
    if (stored) {
      memoryAdminSession = stored;
      return stored;
    }
    return null;
  },

  getCachedToken(): string | null {
    if (!memoryAdminSession || isExpired(memoryAdminSession)) return null;
    return memoryAdminSession.token;
  },

  async clearSession(): Promise<void> {
    memoryAdminSession = null;
    await removeValue(ADMIN_SESSION_KEY);
  },

  onUnauthorized(listener: () => void): () => void {
    adminUnauthorizedListeners.add(listener);
    return () => {
      adminUnauthorizedListeners.delete(listener);
    };
  },

  onAdminUnauthorized(listener: () => void): () => void {
    return this.onUnauthorized(listener);
  },

  notifyUnauthorized(): void {
    void this.clearSession();
    adminUnauthorizedListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore listener failure
      }
    });
  },

  // ===== Student Session =====
  async saveStudentSession(session: StudentSession): Promise<void> {
    if (!session?.token || isExpired(session)) {
      await this.clearStudentSession();
      return;
    }
    memoryStudentSession = session;
    await persistValue(STUDENT_SESSION_KEY, session);
  },

  async getStudentSession(): Promise<StudentSession | null> {
    if (memoryStudentSession) {
      if (isExpired(memoryStudentSession)) {
        await this.clearStudentSession();
        return null;
      }
      return memoryStudentSession;
    }
    const stored = await readValue<StudentSession>(STUDENT_SESSION_KEY);
    if (stored) {
      memoryStudentSession = stored;
      return stored;
    }
    return null;
  },

  getCachedStudentToken(): string | null {
    if (!memoryStudentSession || isExpired(memoryStudentSession)) return null;
    return memoryStudentSession.token;
  },

  getCachedStudentUsn(): string | null {
    if (!memoryStudentSession || isExpired(memoryStudentSession)) return null;
    return memoryStudentSession.user?.usn || null;
  },

  getCachedStudentProfile(): any | null {
    if (!memoryStudentSession || isExpired(memoryStudentSession)) return null;
    return memoryStudentSession.profile || null;
  },

  async clearStudentSession(): Promise<void> {
    memoryStudentSession = null;
    await removeValue(STUDENT_SESSION_KEY);
  },

  onStudentUnauthorized(listener: () => void): () => void {
    studentUnauthorizedListeners.add(listener);
    return () => {
      studentUnauthorizedListeners.delete(listener);
    };
  },

  notifyStudentUnauthorized(): void {
    void this.clearStudentSession();
    studentUnauthorizedListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore listener failure
      }
    });
  },
};
