import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { generateUUID } from '../utils/security';

const DEVICE_ID_KEY = 'aietnest_device_id_v1';

let cachedDeviceId: string | null = null;

/**
 * Returns a stable, persistent per-device installation ID.
 * - Native (Android/iOS): stored in hardware-backed SecureStore (never wiped on logout).
 * - Web: stored in localStorage (falls back to memory if blocked).
 */
export async function getDeviceId(): Promise<string> {
  if (cachedDeviceId) return cachedDeviceId;

  if (Platform.OS !== 'web') {
    try {
      const available = await SecureStore.isAvailableAsync();
      if (available) {
        const existing = await SecureStore.getItemAsync(DEVICE_ID_KEY, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
        if (existing && existing.length >= 6) {
          cachedDeviceId = existing;
          return existing;
        }
        const created = `DEV-${generateUUID().toUpperCase()}`;
        await SecureStore.setItemAsync(DEVICE_ID_KEY, created, {
          keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
        cachedDeviceId = created;
        return created;
      }
    } catch {
      // fall through to memory ID
    }
  } else if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const existing = window.localStorage.getItem(DEVICE_ID_KEY);
      if (existing && existing.length >= 6) {
        cachedDeviceId = existing;
        return existing;
      }
      const created = `WEB-${generateUUID().toUpperCase()}`;
      window.localStorage.setItem(DEVICE_ID_KEY, created);
      cachedDeviceId = created;
      return created;
    } catch {
      // fall through to memory ID
    }
  }

  cachedDeviceId = `${Platform.OS.toUpperCase()}-${generateUUID().toUpperCase()}`;
  return cachedDeviceId;
}

export function getDeviceModel(): string {
  if (Platform.OS === 'web') {
    if (typeof navigator !== 'undefined' && navigator.userAgent) {
      const ua = navigator.userAgent;
      if (/Edg\//i.test(ua)) return 'Web Browser (Edge)';
      if (/Chrome\//i.test(ua)) return 'Web Browser (Chrome)';
      if (/Firefox\//i.test(ua)) return 'Web Browser (Firefox)';
      if (/Safari\//i.test(ua)) return 'Web Browser (Safari)';
    }
    return 'Web Browser';
  }
  if (Platform.OS === 'android') {
    const version = Platform.Version ? ` (API ${Platform.Version})` : '';
    return `Android Device${version}`;
  }
  if (Platform.OS === 'ios') {
    const version = Platform.Version ? ` (iOS ${Platform.Version})` : '';
    return `iPhone / iPad${version}`;
  }
  return `${Platform.OS} Device`;
}
