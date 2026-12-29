import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const firebaseApp = initializeApp(firebaseConfig);

function createOptimizedFirestore(): Firestore {
  try {
    return initializeFirestore(
      firebaseApp,
      {
        // Auto-detects restrictive mobile NATs/proxies instead of stalling 10-30s on WebChannel
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId,
    );
  } catch {
    return getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = createOptimizedFirestore();

const CLIENT_ID_STORAGE_KEY = 'nte3d_seat_id';

export function getOrCreateClientSeatId(): string {
  if (typeof window === 'undefined') {
    return `p_${Math.random().toString(36).slice(2, 14)}`;
  }
  const validId = (val: string | null): val is string =>
    Boolean(val && /^[a-zA-Z0-9_-]{8,64}$/.test(val));

  try {
    const fromLocal = window.localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (validId(fromLocal)) {
      return fromLocal;
    }
    const fromSession = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (validId(fromSession)) {
      window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, fromSession);
      return fromSession;
    }
    const bytes = new Uint8Array(8);
    window.crypto?.getRandomValues?.(bytes);
    const suffix = Array.from(bytes)
      .map((b) => b.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 14);
    const fresh = `p_${suffix || Math.random().toString(36).slice(2, 14)}`;
    window.localStorage.setItem(CLIENT_ID_STORAGE_KEY, fresh);
    window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    try {
      const fromSession = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
      if (validId(fromSession)) return fromSession;
      const fresh = `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, fresh);
      return fresh;
    } catch {
      return `p_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    }
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: getOrCreateClientSeatId(),
      email: null,
      emailVerified: null,
      isAnonymous: true,
      tenantId: null,
      providerInfo: [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
