export interface LocalUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  isAnonymous: boolean;
  emailVerified: boolean;
  tenantId: string | null;
  providerData: Array<{
    providerId: string;
    displayName: string | null;
    email: string | null;
    photoURL: string | null;
  }>;
}

const LOCAL_DB_KEY = 'pacefuel_local_db_v1';
const LOCAL_USER_KEY = 'pacefuel_local_user_v1';

export type LocalDbData = Record<string, Record<string, Record<string, any>>>;

export interface LocalDocRef {
  __localType: 'doc';
  collectionName: string;
  id: string;
}

export interface LocalCollectionRef {
  __localType: 'collection';
  collectionName: string;
}

export type LocalConstraint =
  | { __constraint: 'where'; field: string; op: string; value: any }
  | { __constraint: 'orderBy'; field: string; direction: 'asc' | 'desc' }
  | { __constraint: 'limit'; count: number };

export interface LocalQueryRef {
  __localType: 'query';
  collectionName: string;
  constraints: LocalConstraint[];
}

export type LocalTarget = LocalDocRef | LocalCollectionRef | LocalQueryRef;

export interface LocalDocSnapshot {
  id: string;
  exists: () => boolean;
  data: () => Record<string, any>;
}

export interface LocalQuerySnapshot {
  docs: LocalDocSnapshot[];
  empty: boolean;
  size: number;
}

type DbListener = () => void;
type AuthListener = (user: LocalUser | null) => void;

const dbListeners = new Set<DbListener>();
const authListeners = new Set<AuthListener>();

function readDb(): LocalDbData {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_DB_KEY);
    return raw ? (JSON.parse(raw) as LocalDbData) : {};
  } catch {
    return {};
  }
}

function writeDb(data: LocalDbData) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn('Local DB write failed:', err);
  }
  dbListeners.forEach((listener) => {
    try {
      listener();
    } catch (err) {
      console.error('Local DB listener error:', err);
    }
  });
}

export function getLocalUser(): LocalUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_USER_KEY);
    return raw ? (JSON.parse(raw) as LocalUser) : null;
  } catch {
    return null;
  }
}

export function setLocalUser(user: LocalUser | null) {
  if (typeof window !== 'undefined') {
    if (user) {
      window.localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(LOCAL_USER_KEY);
    }
  }
  authListeners.forEach((listener) => {
    try {
      listener(user);
    } catch (err) {
      console.error('Local auth listener error:', err);
    }
  });
}

export function subscribeLocalAuth(listener: AuthListener): () => void {
  authListeners.add(listener);
  queueMicrotask(() => listener(getLocalUser()));
  return () => {
    authListeners.delete(listener);
  };
}

export function localDoc(collectionName: string, id: string): LocalDocRef {
  return { __localType: 'doc', collectionName, id };
}

export function localCollection(collectionName: string): LocalCollectionRef {
  return { __localType: 'collection', collectionName };
}

export function localWhere(field: string, op: string, value: any): LocalConstraint {
  return { __constraint: 'where', field, op, value };
}

export function localOrderBy(field: string, direction: 'asc' | 'desc' = 'asc'): LocalConstraint {
  return { __constraint: 'orderBy', field, direction };
}

export function localLimit(count: number): LocalConstraint {
  return { __constraint: 'limit', count };
}

export function localQuery(
  target: LocalCollectionRef | LocalQueryRef,
  ...constraints: LocalConstraint[]
): LocalQueryRef {
  const existing = target.__localType === 'query' ? target.constraints : [];
  return {
    __localType: 'query',
    collectionName: target.collectionName,
    constraints: [...existing, ...constraints],
  };
}

function makeDocSnapshot(id: string, data: Record<string, any> | undefined): LocalDocSnapshot {
  return {
    id,
    exists: () => data !== undefined,
    data: () => (data ? { ...data } : {}),
  };
}

function evaluateQuery(target: LocalCollectionRef | LocalQueryRef): LocalQuerySnapshot {
  const db = readDb();
  const col = db[target.collectionName] || {};
  let entries = Object.entries(col).map(([id, data]) => ({ id, data }));

  const constraints = target.__localType === 'query' ? target.constraints : [];

  for (const c of constraints) {
    if (c.__constraint === 'where') {
      entries = entries.filter(({ data }) => {
        const val = data[c.field];
        switch (c.op) {
          case '==':
            return val === c.value;
          case '!=':
            return val !== c.value;
          case '>':
            return val > c.value;
          case '>=':
            return val >= c.value;
          case '<':
            return val < c.value;
          case '<=':
            return val <= c.value;
          case 'in':
            return Array.isArray(c.value) && c.value.includes(val);
          default:
            return true;
        }
      });
    }
  }

  for (const c of constraints) {
    if (c.__constraint === 'orderBy') {
      entries.sort((a, b) => {
        const av = a.data[c.field];
        const bv = b.data[c.field];
        if (av === bv) return 0;
        if (av === undefined) return 1;
        if (bv === undefined) return -1;
        const cmp = av < bv ? -1 : 1;
        return c.direction === 'desc' ? -cmp : cmp;
      });
    }
  }

  for (const c of constraints) {
    if (c.__constraint === 'limit') {
      entries = entries.slice(0, c.count);
    }
  }

  const docs = entries.map(({ id, data }) => makeDocSnapshot(id, data));
  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
  };
}

export async function localGetDoc(ref: LocalDocRef): Promise<LocalDocSnapshot> {
  const db = readDb();
  const docData = db[ref.collectionName]?.[ref.id];
  return makeDocSnapshot(ref.id, docData);
}

export async function localGetDocs(target: LocalCollectionRef | LocalQueryRef): Promise<LocalQuerySnapshot> {
  return evaluateQuery(target);
}

export async function localSetDoc(
  ref: LocalDocRef,
  data: Record<string, any>,
  options?: { merge?: boolean },
): Promise<void> {
  const db = readDb();
  if (!db[ref.collectionName]) {
    db[ref.collectionName] = {};
  }
  const existing = options?.merge ? db[ref.collectionName][ref.id] || {} : {};
  db[ref.collectionName][ref.id] = { ...existing, ...data };
  writeDb(db);
}

export async function localAddDoc(
  ref: LocalCollectionRef,
  data: Record<string, any>,
): Promise<LocalDocRef> {
  const id = `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const docRef = localDoc(ref.collectionName, id);
  await localSetDoc(docRef, data);
  return docRef;
}

export async function localUpdateDoc(
  ref: LocalDocRef,
  data: Record<string, any>,
): Promise<void> {
  const db = readDb();
  if (!db[ref.collectionName]) {
    db[ref.collectionName] = {};
  }
  const existing = db[ref.collectionName][ref.id] || {};
  db[ref.collectionName][ref.id] = { ...existing, ...data };
  writeDb(db);
}

export async function localDeleteDoc(ref: LocalDocRef): Promise<void> {
  const db = readDb();
  if (db[ref.collectionName]?.[ref.id]) {
    delete db[ref.collectionName][ref.id];
    writeDb(db);
  }
}

export function localOnSnapshot(
  target: LocalTarget,
  onNext: (snapshot: any) => void,
  onError?: (error: Error) => void,
): () => void {
  const emit = () => {
    try {
      if (target.__localType === 'doc') {
        const db = readDb();
        onNext(makeDocSnapshot(target.id, db[target.collectionName]?.[target.id]));
      } else {
        onNext(evaluateQuery(target));
      }
    } catch (err) {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  };

  dbListeners.add(emit);
  queueMicrotask(emit);
  return () => {
    dbListeners.delete(emit);
  };
}

export function exportLocalDbData(): LocalDbData {
  return readDb();
}

export function replaceLocalDbData(data: LocalDbData): void {
  writeDb(data);
}

export function seedLocalDemoData(uid: string, displayName = 'Aarav') {
  const db = readDb();
  const hasProfile = Boolean(db.users?.[uid]);
  if (hasProfile) return;

  const now = new Date();
  const todayIso = (hoursAgo: number) =>
    new Date(now.getTime() - hoursAgo * 3600 * 1000).toISOString();
  const daysAgoIso = (daysAgo: number) =>
    new Date(now.getTime() - daysAgo * 86400 * 1000).toISOString();

  db.users = {
    ...(db.users || {}),
    [uid]: {
      uid,
      email: 'athlete@pacefuel.app',
      displayName,
      athleteType: 'hybrid',
      goal: 'muscle-gain',
      activityLevel: 'active',
      dietPreference: 'north-indian',
      dailyCalorieGoal: 2450,
      dailyWaterGoal: 3500,
      dailyStepGoal: 10000,
      dailyProteinGoal: 155,
      dailyCarbsGoal: 285,
      dailyFatsGoal: 72,
      age: 26,
      height: 176,
      weight: 72.4,
      equipment: ['dumbbells', 'barbell', 'bench', 'pullup-bar'],
      trainingFrequency: 5,
      trainingFocus: ['strength', 'hypertrophy', 'conditioning'],
      muscleRecovery: {
        chest: 65,
        shoulders: 75,
        triceps: 70,
        quads: 95,
        'upper-back': 90,
      },
      personalRecords: {
        'Bench Press': 85,
        Squat: 115,
        Deadlift: 140,
      },
      createdAt: daysAgoIso(14),
    },
  };

  db.foodLogs = {
    ...(db.foodLogs || {}),
    demo_food_1: {
      userId: uid,
      name: 'Masala Oats & 3 Boiled Eggs',
      calories: 460,
      protein: 28,
      carbs: 48,
      fats: 16,
      mealType: 'breakfast',
      timestamp: todayIso(4),
    },
    demo_food_2: {
      userId: uid,
      name: 'Paneer Bhurji, 2 Phulka & Dal Tadka',
      calories: 690,
      protein: 38,
      carbs: 74,
      fats: 24,
      mealType: 'lunch',
      timestamp: todayIso(1.5),
    },
    demo_food_3: {
      userId: uid,
      name: 'Whey Protein Shake & Banana',
      calories: 245,
      protein: 26,
      carbs: 29,
      fats: 2,
      mealType: 'snack',
      timestamp: todayIso(0.5),
    },
  };

  db.exercises = {
    ...(db.exercises || {}),
    demo_ex_1: {
      userId: uid,
      name: 'Bench Press',
      duration: 25,
      caloriesBurned: 195,
      intensity: 'high',
      sets: 4,
      reps: 8,
      weight: 75,
      volume: 2400,
      muscleGroup: 'chest',
      timestamp: todayIso(2.5),
    },
    demo_ex_2: {
      userId: uid,
      name: 'Overhead Press',
      duration: 20,
      caloriesBurned: 145,
      intensity: 'moderate',
      sets: 3,
      reps: 10,
      weight: 45,
      volume: 1350,
      muscleGroup: 'shoulders',
      timestamp: todayIso(2.1),
    },
  };

  db.waterLogs = {
    ...(db.waterLogs || {}),
    demo_water_1: {
      userId: uid,
      amount: 1.75,
      timestamp: todayIso(2),
    },
  };

  db.stepLogs = {
    ...(db.stepLogs || {}),
    demo_steps_1: {
      userId: uid,
      steps: 6420,
      source: 'manual',
      timestamp: todayIso(1),
    },
  };

  db.wellnessSessions = {
    ...(db.wellnessSessions || {}),
    demo_well_1: {
      userId: uid,
      type: 'meditation',
      duration: 12,
      score: 88,
      timestamp: todayIso(3),
    },
    demo_well_2: {
      userId: uid,
      type: 'sleep',
      duration: 450,
      score: 84,
      timestamp: todayIso(6),
    },
  };

  db.supplementLogs = {
    ...(db.supplementLogs || {}),
    demo_supp_1: {
      userId: uid,
      name: 'Creatine Monohydrate (5g)',
      taken: true,
      timestamp: todayIso(3),
    },
    demo_supp_2: {
      userId: uid,
      name: 'Vitamin D3 + Omega 3',
      taken: false,
      timestamp: todayIso(3),
    },
  };

  db.weight_logs = {
    ...(db.weight_logs || {}),
    demo_w_1: { userId: uid, weight: 73.2, timestamp: daysAgoIso(6) },
    demo_w_2: { userId: uid, weight: 72.9, timestamp: daysAgoIso(4) },
    demo_w_3: { userId: uid, weight: 72.6, timestamp: daysAgoIso(2) },
    demo_w_4: { userId: uid, weight: 72.4, timestamp: todayIso(5) },
  };

  writeDb(db);
}
