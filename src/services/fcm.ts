import { Alert, PermissionsAndroid, Platform } from 'react-native';
import {
  AuthorizationStatus,
  getMessaging,
  getToken,
  onMessage,
  onTokenRefresh,
  requestPermission,
  setBackgroundMessageHandler
} from '@react-native-firebase/messaging';
import { api } from './api';

let currentFcmToken: string | null = null;

async function requestNotificationPermission(): Promise<boolean> {
  try {
    if (Platform.OS === 'android' && Platform.Version >= 33) {
      const granted = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS
      );
      if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
        return false;
      }
    }
    const msg = getMessaging();
    const authStatus = await requestPermission(msg);
    return (
      authStatus === AuthorizationStatus.AUTHORIZED ||
      authStatus === AuthorizationStatus.PROVISIONAL
    );
  } catch {
    return false;
  }
}

export async function initFcmForLoggedInUser(): Promise<() => void> {
  let unsubscribeRefresh: (() => void) | undefined;
  let unsubscribeForeground: (() => void) | undefined;

  try {
    const msg = getMessaging();
    const allowed = await requestNotificationPermission();
    if (allowed) {
      const token = await getToken(msg);
      if (token) {
        currentFcmToken = token;
        await api.registerFcmToken(token).catch(() => null);
      }
    }

    unsubscribeRefresh = onTokenRefresh(msg, (newToken: string) => {
      currentFcmToken = newToken;
      api.registerFcmToken(newToken).catch(() => null);
    });

    unsubscribeForeground = onMessage(msg, async remoteMessage => {
      const title = remoteMessage.notification?.title || 'Where Is My Bus?';
      const body = remoteMessage.notification?.body;
      if (body) {
        Alert.alert(title, body);
      }
    });
  } catch {
    // Keep app running seamlessly if Google Play Services is unavailable
  }

  return () => {
    unsubscribeRefresh?.();
    unsubscribeForeground?.();
  };
}

export async function cleanupFcmOnLogout(): Promise<void> {
  if (currentFcmToken) {
    await api.unregisterFcmToken(currentFcmToken).catch(() => null);
    currentFcmToken = null;
  }
}

export function registerFcmBackgroundHandler(): void {
  try {
    const msg = getMessaging();
    setBackgroundMessageHandler(msg, async () => {
      // Background & quit-state notifications are displayed by Android system tray
    });
  } catch {
    // ignore
  }
}
