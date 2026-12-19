import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

export async function getSecret(key: string): Promise<string | null> {
  try {
    if (Platform.OS === 'web') return await AsyncStorage.getItem(`lifepilot.secure.${key}`);
    return await SecureStore.getItemAsync(key);
  } catch { return null; }
}
export async function setSecret(key: string, value: string | null): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      if (value === null) await AsyncStorage.removeItem(`lifepilot.secure.${key}`);
      else await AsyncStorage.setItem(`lifepilot.secure.${key}`, value);
      return;
    }
    if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
  } catch { /* best-effort */ }
}
