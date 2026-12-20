import { exportLocalDbData, replaceLocalDbData, getLocalUser, type LocalDbData } from './localStore';

const BACKUP_APP_ID = 'pacefuel';
const BACKUP_VERSION = 1;

export interface LocalBackupFile {
  app: typeof BACKUP_APP_ID;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  data: LocalDbData;
}

export interface BackupRestoreResult {
  ok: boolean;
  error: string | null;
  collections: number;
  records: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isValidLocalDbData(value: unknown): value is LocalDbData {
  if (!isPlainObject(value)) {
    return false;
  }

  return Object.values(value).every(
    (collection) =>
      isPlainObject(collection) &&
      Object.values(collection).every((record) => isPlainObject(record)),
  );
}

export function buildLocalBackup(): string {
  const backup: LocalBackupFile = {
    app: BACKUP_APP_ID,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: exportLocalDbData(),
  };

  return JSON.stringify(backup, null, 2);
}

export function parseLocalBackup(raw: string):
  | { ok: true; backup: LocalBackupFile; collections: number; records: number }
  | { ok: false; error: string } {
  let parsed: unknown;

  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'This file is not valid JSON.' };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, error: 'This file does not look like a Pace Fuel backup.' };
  }

  if (parsed.app !== BACKUP_APP_ID) {
    return { ok: false, error: 'This file was not made by Pace Fuel.' };
  }

  if (parsed.version !== BACKUP_VERSION) {
    return { ok: false, error: 'This backup version is not supported.' };
  }

  if (!isValidLocalDbData(parsed.data)) {
    return { ok: false, error: 'The backup data is damaged or has an unexpected shape.' };
  }

  const collections = Object.keys(parsed.data).length;
  const records = Object.values(parsed.data).reduce(
    (total, collection) => total + Object.keys(collection).length,
    0,
  );

  return {
    ok: true,
    backup: {
      app: BACKUP_APP_ID,
      version: BACKUP_VERSION,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : '',
      data: parsed.data,
    },
    collections,
    records,
  };
}

export function restoreLocalBackup(raw: string): BackupRestoreResult {
  const parsed = parseLocalBackup(raw);

  if ('error' in parsed) {
    return { ok: false, error: parsed.error, collections: 0, records: 0 };
  }

  replaceLocalDbData(parsed.backup.data);

  return {
    ok: true,
    error: null,
    collections: parsed.collections,
    records: parsed.records,
  };
}

export function getLocalBackupSummary(): { collections: number; records: number; hasUser: boolean } {
  const data = exportLocalDbData();
  const collections = Object.keys(data).length;
  const records = Object.values(data).reduce(
    (total, collection) => total + Object.keys(collection).length,
    0,
  );

  return { collections, records, hasUser: Boolean(getLocalUser()) };
}

export function downloadLocalBackup(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }

  try {
    const blob = new Blob([buildLocalBackup()], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `pacefuel-backup-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
    return true;
  } catch (error) {
    console.warn('Backup download failed:', error);
    return false;
  }
}
