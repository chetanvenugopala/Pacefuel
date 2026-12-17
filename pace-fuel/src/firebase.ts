import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  GoogleAuthProvider,
  signInWithPopup as fbSignInWithPopup,
  signOut as fbSignOut,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged as fbOnAuthStateChanged,
  signInAnonymously as fbSignInAnonymously,
  signInWithEmailAndPassword as fbSignInWithEmailAndPassword,
  createUserWithEmailAndPassword as fbCreateUserWithEmailAndPassword,
  User,
} from 'firebase/auth';
import {
  getFirestore,
  Firestore,
  collection as fbCollection,
  doc as fbDoc,
  setDoc as fbSetDoc,
  getDoc as fbGetDoc,
  getDocs as fbGetDocs,
  query as fbQuery,
  where as fbWhere,
  orderBy as fbOrderBy,
  limit as fbLimit,
  onSnapshot as fbOnSnapshot,
  addDoc as fbAddDoc,
  updateDoc as fbUpdateDoc,
  deleteDoc as fbDeleteDoc,
  DocumentSnapshot,
  QuerySnapshot,
} from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import {
  getLocalUser,
  setLocalUser,
  subscribeLocalAuth,
  seedLocalDemoData,
  localDoc,
  localCollection,
  localWhere,
  localOrderBy,
  localLimit,
  localQuery,
  localGetDoc,
  localGetDocs,
  localSetDoc,
  localAddDoc,
  localUpdateDoc,
  localDeleteDoc,
  localOnSnapshot,
  LocalUser,
} from './lib/localStore';

interface FirebaseConfigShape {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

const optionalConfigModules = import.meta.glob('../firebase-applet-config.json', {
  eager: true,
}) as Record<string, { default?: FirebaseConfigShape } | FirebaseConfigShape>;

const fileConfigRaw = Object.values(optionalConfigModules)[0];
const fileConfig: FirebaseConfigShape =
  fileConfigRaw && 'default' in fileConfigRaw && fileConfigRaw.default
    ? fileConfigRaw.default
    : (fileConfigRaw as FirebaseConfigShape) || {};

const envConfig: FirebaseConfigShape = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID,
};

const defaultFirebaseConfig: FirebaseConfigShape = {
  apiKey: 'AIzaSyC9rkT9slaQArulPwVz0hOvvApAZzo7BDA',
  authDomain: 'gen-lang-client-0747956059.firebaseapp.com',
  projectId: 'gen-lang-client-0747956059',
  storageBucket: 'gen-lang-client-0747956059.firebasestorage.app',
  messagingSenderId: '709553206442',
  appId: '1:709553206442:web:10b5262d5292d324174cd3',
};

const resolvedConfig: FirebaseConfigShape = {
  apiKey: envConfig.apiKey || fileConfig.apiKey || defaultFirebaseConfig.apiKey,
  authDomain: envConfig.authDomain || fileConfig.authDomain || defaultFirebaseConfig.authDomain,
  projectId: envConfig.projectId || fileConfig.projectId || defaultFirebaseConfig.projectId,
  storageBucket: envConfig.storageBucket || fileConfig.storageBucket || defaultFirebaseConfig.storageBucket,
  messagingSenderId: envConfig.messagingSenderId || fileConfig.messagingSenderId || defaultFirebaseConfig.messagingSenderId,
  appId: envConfig.appId || fileConfig.appId || defaultFirebaseConfig.appId,
  firestoreDatabaseId: envConfig.firestoreDatabaseId || fileConfig.firestoreDatabaseId,
};

const isValidConfigValue = (val?: string) =>
  Boolean(val && val.trim().length > 0 && !/^(your-|replace-|example|placeholder)/i.test(val.trim()));

export const isFirebaseConfigured =
  isValidConfigValue(resolvedConfig.apiKey) && isValidConfigValue(resolvedConfig.projectId);

const FORCE_LOCAL_KEY = 'pacefuel_force_local_mode';

export function isLocalModeActive(): boolean {
  if (!isFirebaseConfigured) return true;
  if (typeof window !== 'undefined' && window.localStorage.getItem(FORCE_LOCAL_KEY) === 'true') {
    return true;
  }
  return false;
}

export const isLocalMode = isLocalModeActive();
export const isNativePlatform = Capacitor.isNativePlatform();

let fbApp: FirebaseApp | null = null;
let fbAuth: Auth | null = null;
let fbDb: Firestore | null = null;

if (isFirebaseConfigured) {
  try {
    fbApp = initializeApp(resolvedConfig as Record<string, string>);
    fbAuth = getAuth(fbApp);
    fbDb = resolvedConfig.firestoreDatabaseId
      ? getFirestore(fbApp, resolvedConfig.firestoreDatabaseId)
      : getFirestore(fbApp);

    setPersistence(fbAuth, browserLocalPersistence).catch((error) => {
      console.warn('Auth persistence could not be enabled:', error);
    });
  } catch (error) {
    console.warn('Firebase initialization failed, falling back to Local Mode:', error);
    fbApp = null;
    fbAuth = null;
    fbDb = null;
  }
}

export const app = fbApp;
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const auth = {
  get currentUser(): (User | LocalUser) | null {
    if (isLocalModeActive() || !fbAuth) {
      return getLocalUser();
    }
    return fbAuth.currentUser;
  },
} as Auth;

export const db = (fbDb || ({ __localDb: true } as unknown)) as Firestore;

function isLocalTarget(target: any): boolean {
  return Boolean(target && (target.__localType || target.__localDb));
}

export function onAuthStateChanged(
  _authObj: any,
  callback: (user: any) => void,
): () => void {
  const unsubLocal = subscribeLocalAuth((localUser) => {
    if (isLocalModeActive() || localUser) {
      callback(localUser);
    }
  });

  if (!fbAuth) {
    return unsubLocal;
  }

  const unsubFb = fbOnAuthStateChanged(fbAuth, (fbUser) => {
    if (!isLocalModeActive()) {
      callback(fbUser);
    }
  });

  return () => {
    unsubLocal();
    unsubFb();
  };
}

export async function signInWithLocalDemo(seedDemo = true) {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(FORCE_LOCAL_KEY, 'true');
  }
  const uid = 'local_athlete_1';
  const localUser: LocalUser = {
    uid,
    email: 'athlete@pacefuel.app',
    displayName: seedDemo ? 'Aarav' : 'Athlete',
    photoURL: null,
    isAnonymous: false,
    emailVerified: true,
    tenantId: null,
    providerData: [
      {
        providerId: 'local',
        displayName: seedDemo ? 'Aarav' : 'Athlete',
        email: 'athlete@pacefuel.app',
        photoURL: null,
      },
    ],
  };
  if (seedDemo) {
    seedLocalDemoData(uid, 'Aarav');
  }
  setLocalUser(localUser);
  return { user: localUser };
}

export async function signInAnonymously(_authObj: any) {
  if (isLocalModeActive() || !fbAuth) {
    return signInWithLocalDemo(false);
  }
  return fbSignInAnonymously(fbAuth);
}

export async function signInWithEmailAndPassword(_authObj: any, email: string, password: string) {
  if (isLocalModeActive() || !fbAuth) {
    const uid = `local_${btoa(email.toLowerCase()).replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}`;
    const displayName = email.split('@')[0] || 'Athlete';
    const localUser: LocalUser = {
      uid,
      email,
      displayName,
      photoURL: null,
      isAnonymous: false,
      emailVerified: true,
      tenantId: null,
      providerData: [{ providerId: 'password', displayName, email, photoURL: null }],
    };
    setLocalUser(localUser);
    return { user: localUser };
  }
  return fbSignInWithEmailAndPassword(fbAuth, email, password);
}

export async function createUserWithEmailAndPassword(_authObj: any, email: string, password: string) {
  if (isLocalModeActive() || !fbAuth) {
    return signInWithEmailAndPassword(_authObj, email, password);
  }
  return fbCreateUserWithEmailAndPassword(fbAuth, email, password);
}

export async function signInWithPopup(_authObj: any, provider: GoogleAuthProvider) {
  if (isLocalModeActive() || !fbAuth) {
    return signInWithLocalDemo(true);
  }
  return fbSignInWithPopup(fbAuth, provider);
}

export async function signOut(_authObj: any) {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(FORCE_LOCAL_KEY);
  }
  if (getLocalUser()) {
    setLocalUser(null);
  }
  if (fbAuth && fbAuth.currentUser) {
    await fbSignOut(fbAuth);
  }
}

export function collection(_dbObj: any, path: string): any {
  if (isLocalModeActive() || !fbDb) {
    return localCollection(path);
  }
  return fbCollection(fbDb, path);
}

export function doc(_dbObj: any, path: string, ...pathSegments: string[]): any {
  if (isLocalModeActive() || !fbDb) {
    const id = pathSegments[0] || `doc_${Date.now()}`;
    return localDoc(path, id);
  }
  return fbDoc(fbDb, path, ...pathSegments);
}

export function where(fieldPath: string, opStr: any, value: any): any {
  if (isLocalModeActive() || !fbDb) {
    return localWhere(fieldPath, opStr, value);
  }
  return fbWhere(fieldPath, opStr, value);
}

export function orderBy(fieldPath: string, directionStr?: 'asc' | 'desc'): any {
  if (isLocalModeActive() || !fbDb) {
    return localOrderBy(fieldPath, directionStr);
  }
  return fbOrderBy(fieldPath, directionStr);
}

export function limit(limitCount: number): any {
  if (isLocalModeActive() || !fbDb) {
    return localLimit(limitCount);
  }
  return fbLimit(limitCount);
}

export function query(target: any, ...queryConstraints: any[]): any {
  if (isLocalTarget(target) || isLocalModeActive() || !fbDb) {
    return localQuery(target, ...queryConstraints);
  }
  return fbQuery(target, ...queryConstraints);
}

export async function getDoc(docRef: any): Promise<DocumentSnapshot> {
  if (isLocalTarget(docRef) || isLocalModeActive() || !fbDb) {
    return localGetDoc(docRef) as unknown as Promise<DocumentSnapshot>;
  }
  return fbGetDoc(docRef);
}

export async function getDocs(queryRef: any): Promise<QuerySnapshot> {
  if (isLocalTarget(queryRef) || isLocalModeActive() || !fbDb) {
    return localGetDocs(queryRef) as unknown as Promise<QuerySnapshot>;
  }
  return fbGetDocs(queryRef);
}

export async function setDoc(docRef: any, data: any, options?: any): Promise<any> {
  if (isLocalTarget(docRef) || isLocalModeActive() || !fbDb) {
    return localSetDoc(docRef, data, options);
  }
  return options ? fbSetDoc(docRef, data, options) : fbSetDoc(docRef, data);
}

export async function addDoc(colRef: any, data: any): Promise<any> {
  if (isLocalTarget(colRef) || isLocalModeActive() || !fbDb) {
    return localAddDoc(colRef, data);
  }
  return fbAddDoc(colRef, data);
}

export async function updateDoc(docRef: any, data: any): Promise<any> {
  if (isLocalTarget(docRef) || isLocalModeActive() || !fbDb) {
    return localUpdateDoc(docRef, data);
  }
  return fbUpdateDoc(docRef, data);
}

export async function deleteDoc(docRef: any): Promise<any> {
  if (isLocalTarget(docRef) || isLocalModeActive() || !fbDb) {
    return localDeleteDoc(docRef);
  }
  return fbDeleteDoc(docRef);
}

export function onSnapshot(target: any, onNext: (snapshot: QuerySnapshot & DocumentSnapshot) => void, onError?: (error: any) => void): () => void {
  if (isLocalTarget(target) || isLocalModeActive() || !fbDb) {
    return localOnSnapshot(target, onNext, onError);
  }
  return fbOnSnapshot(target, onNext as any, onError);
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
    userId?: string;
    email?: string | null;
    emailVerified?: boolean;
    isAnonymous?: boolean;
    tenantId?: string | null;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
