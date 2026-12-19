import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { getSecret, setSecret } from './storage';
import { api } from './api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function makeDeviceId(): string {
  const random = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `android-${random}`;
}

export async function getOrCreateDeviceId(): Promise<string> {
  const existing = await getSecret('push-device-id');
  if (existing) return existing;
  const created = makeDeviceId();
  await setSecret('push-device-id', created);
  return created;
}

export async function registerPushNotifications(): Promise<{ registered: boolean; token: string | null }> {
  if (Platform.OS === 'web') return { registered: false, token: null };

  const existing = await Notifications.getPermissionsAsync();
  let granted = existing.granted;
  if (!granted) {
    const requested = await Notifications.requestPermissionsAsync();
    granted = requested.granted;
  }
  if (!granted) return { registered: false, token: null };

  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  const tokenResult = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  const deviceId = await getOrCreateDeviceId();
  await api.post('/push-tokens', {
    token: tokenResult.data,
    deviceId,
    platform: Platform.OS === 'android' ? 'android' : 'ios',
  });
  return { registered: true, token: tokenResult.data };
}

export function addNotificationResponseListener(listener: (notification: Notifications.NotificationResponse) => void) {
  return Notifications.addNotificationResponseReceivedListener(listener);
}
