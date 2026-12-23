/**
 * SupplySync AI — Firebase JavaScript SDK Initialization (Expo Compatible)
 *
 * Firebase Spark (Free) Plan Architecture:
 *   - Uses Firebase Authentication (`firebase/auth`) with AsyncStorage persistence
 *   - Uses Cloud Firestore (`firebase/firestore`) for all 14 primary collections
 *   - Firebase Cloud Storage is intentionally NOT initialized or required.
 *     Invoice, handover, and dispute records store metadata, descriptions, and
 *     optional external URLs directly in Firestore.
 *
 * Note on `google-services.json`:
 *   - `google-services.json` (project `supplysyncai-fb81d`, package
 *     `com.krishnatanna.supplysyncai`) configures Android native/prebuild via
 *     `app.json -> expo.android.googleServicesFile`.
 *   - The Firebase JS SDK requires Web App configuration supplied via
 *     `EXPO_PUBLIC_FIREBASE_*` environment variables (see `.env.example`).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { initializeApp, getApps, getApp, type FirebaseApp, type FirebaseOptions } from 'firebase/app';
import * as FirebaseAuthModule from 'firebase/auth';
import {
  getAuth,
  initializeAuth,
  type Auth,
  type Persistence,
} from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';

const ENV_CONFIG: FirebaseOptions = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  return !trimmed || trimmed.startsWith('REPLACE_WITH_');
}

export const FORCE_DEMO_MODE = process.env.EXPO_PUBLIC_FORCE_DEMO_MODE === 'true';

/**
 * True only when real Firebase Web SDK keys are present in `.env` and demo mode
 * is not forced. When false, the existing app continues working seamlessly in
 * local demo mode until the user populates `.env`.
 */
export const isFirebaseConfigured: boolean =
  !FORCE_DEMO_MODE &&
  !isPlaceholder(ENV_CONFIG.apiKey) &&
  !isPlaceholder(ENV_CONFIG.projectId) &&
  !isPlaceholder(ENV_CONFIG.appId);

export const AI_API_BASE_URL: string =
  process.env.EXPO_PUBLIC_AI_API_URL?.replace(/\/+$/, '') ||
  'https://supplysync-ai-backend-1k4y.onrender.com';

export const RENDER_DEFAULT_AI_API_URL = 'https://supplysync-ai-backend-1k4y.onrender.com';

const AI_API_URL_STORAGE_KEY = '@supplysync_ai_api_url';
let activeAiApiBaseUrl: string = AI_API_BASE_URL;
let aiApiUrlLoaded = false;

export function normalizeAIApiUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return AI_API_BASE_URL;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const isLocalHost =
    /^localhost(?::\d+)?/i.test(trimmed) ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(trimmed);
  return `${isLocalHost ? 'http' : 'https'}://${trimmed}`;
}

export function getAIApiBaseUrl(): string {
  return activeAiApiBaseUrl;
}

export async function loadPersistedAIApiBaseUrl(): Promise<string> {
  if (aiApiUrlLoaded) return activeAiApiBaseUrl;
  aiApiUrlLoaded = true;
  try {
    const saved = await AsyncStorage.getItem(AI_API_URL_STORAGE_KEY);
    if (saved && saved.trim()) {
      activeAiApiBaseUrl = normalizeAIApiUrl(saved);
    }
  } catch {
    // Keep default URL
  }
  return activeAiApiBaseUrl;
}

export async function setAIApiBaseUrl(nextUrl: string | null): Promise<string> {
  aiApiUrlLoaded = true;
  if (!nextUrl || !nextUrl.trim()) {
    activeAiApiBaseUrl = AI_API_BASE_URL;
    await AsyncStorage.removeItem(AI_API_URL_STORAGE_KEY).catch(() => {});
    return activeAiApiBaseUrl;
  }
  const normalized = normalizeAIApiUrl(nextUrl);
  activeAiApiBaseUrl = normalized;
  await AsyncStorage.setItem(AI_API_URL_STORAGE_KEY, normalized).catch(() => {});
  return activeAiApiBaseUrl;
}

export const AUTO_LOGIN_CONFIG = {
  enabled: process.env.EXPO_PUBLIC_AUTO_LOGIN === 'true' && Boolean(process.env.EXPO_PUBLIC_AUTO_LOGIN_EMAIL && process.env.EXPO_PUBLIC_AUTO_LOGIN_PASSWORD),
  email: process.env.EXPO_PUBLIC_AUTO_LOGIN_EMAIL?.trim() || '',
  password: process.env.EXPO_PUBLIC_AUTO_LOGIN_PASSWORD || '',
};

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function resolveReactNativePersistence(): Persistence | undefined {
  if (Platform.OS === 'web') return undefined;
  const maybeFn = (
    FirebaseAuthModule as unknown as {
      getReactNativePersistence?: (storage: typeof AsyncStorage) => Persistence;
    }
  ).getReactNativePersistence;
  return typeof maybeFn === 'function' ? maybeFn(AsyncStorage) : undefined;
}

export function getFirebaseApp(): FirebaseApp {
  if (!isFirebaseConfigured) {
    throw new Error(
      'Firebase Web SDK is not configured. Copy .env.example to .env and fill in EXPO_PUBLIC_FIREBASE_* values from Firebase Console.'
    );
  }
  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApp() : initializeApp(ENV_CONFIG);
  }
  return cachedApp;
}

export function getFirebaseAuth(): Auth {
  if (cachedAuth) return cachedAuth;
  const app = getFirebaseApp();
  if (Platform.OS === 'web') {
    cachedAuth = getAuth(app);
    return cachedAuth;
  }
  try {
    const persistence = resolveReactNativePersistence();
    cachedAuth = persistence
      ? initializeAuth(app, { persistence })
      : getAuth(app);
  } catch {
    // Already initialized (e.g., Fast Refresh)
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

export function getFirebaseDb(): Firestore {
  if (!cachedDb) {
    cachedDb = getFirestore(getFirebaseApp());
  }
  return cachedDb;
}
