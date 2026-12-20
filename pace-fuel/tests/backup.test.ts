import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  buildLocalBackup,
  parseLocalBackup,
  restoreLocalBackup,
  getLocalBackupSummary,
} from '../src/lib/backup';
import { exportLocalDbData, seedLocalDemoData } from '../src/lib/localStore';

function installWindowMock() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => store.clear(),
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  };

  (globalThis as Record<string, unknown>).window = { localStorage };
  return { store, localStorage };
}

function removeWindowMock() {
  delete (globalThis as Record<string, unknown>).window;
}

test('local backup round-trips the local database', () => {
  installWindowMock();
  try {
    seedLocalDemoData('local_test_user', 'Test');

    const raw = buildLocalBackup();
    const parsed = parseLocalBackup(raw);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    assert.equal(parsed.backup.app, 'pacefuel');
    assert.ok(parsed.collections >= 3);
    assert.ok(parsed.records >= 3);

    const before = JSON.stringify(exportLocalDbData());
    window.localStorage.clear();
    assert.equal(JSON.stringify(exportLocalDbData()), '{}');

    const restored = restoreLocalBackup(raw);
    assert.equal(restored.ok, true);
    assert.equal(restored.error, null);
    assert.equal(JSON.stringify(exportLocalDbData()), before);

    const summary = getLocalBackupSummary();
    assert.equal(summary.collections, parsed.collections);
    assert.equal(summary.records, parsed.records);
  } finally {
    removeWindowMock();
  }
});

test('backup parser rejects bad files', () => {
  assert.deepEqual(parseLocalBackup('not json'), { ok: false, error: 'This file is not valid JSON.' });

  const wrongApp = parseLocalBackup(JSON.stringify({ app: 'other', version: 1, data: {} }));
  assert.equal(wrongApp.ok, false);

  const wrongVersion = parseLocalBackup(JSON.stringify({ app: 'pacefuel', version: 99, data: {} }));
  assert.equal(wrongVersion.ok, false);

  const badData = parseLocalBackup(
    JSON.stringify({ app: 'pacefuel', version: 1, data: { foodLogs: { a: [] } } }),
  );
  assert.equal(badData.ok, false);

  const failedRestore = restoreLocalBackup('broken');
  assert.equal(failedRestore.ok, false);
  assert.ok(failedRestore.error);
});
