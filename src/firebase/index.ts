import { FirebaseError } from 'firebase/app';
import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  // @ts-expect-error getReactNativePersistence is provided by React Native bundle of firebase/auth
  getReactNativePersistence,
  type Auth,
} from 'firebase/auth';
import { getFirestore, initializeFirestore, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

export const app: FirebaseApp = getApps().some((candidate) => candidate.name === '[DEFAULT]')
  ? getApp() : initializeApp(firebaseConfig);

export const auth: Auth = (() => {
  if (Platform.OS === 'web') {
    return getAuth(app);
  }

  try {
    return initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch (error) {
    if (error instanceof FirebaseError && error.code === 'auth/already-initialized') {
      return getAuth(app);
    }

    throw error;
  }
})();

// On web, Safari can drop Firestore's default streaming connection and leave
// reads queued forever (no network request until a page reload). Long-polling
// is reliable there; native keeps the default transport.
export const db: Firestore = (() => {
  if (Platform.OS !== 'web') {
    return getFirestore(app);
  }

  try {
    return initializeFirestore(app, { experimentalForceLongPolling: true });
  } catch (error) {
    // Fast refresh re-runs this module after Firestore is already initialized.
    if (error instanceof FirebaseError && error.code === 'failed-precondition') {
      return getFirestore(app);
    }

    throw error;
  }
})();
export const storage: FirebaseStorage = getStorage(app);
