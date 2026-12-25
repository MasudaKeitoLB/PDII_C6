import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { buildSampleUsers } from './sampleData.ts';
import { samplesAllowed, withoutSamples } from './samplePolicy.ts';

const storageOf = (box: Map<string, string>) => ({
  getItem: (k: string) => box.get(k) ?? null,
  setItem: (k: string, v: string) => void box.set(k, String(v)),
  removeItem: (k: string) => void box.delete(k),
});
const box = new Map<string, string>();
/** 管理者の ログインは タブを 閉じると 消える所に 置く（H-05） */
const tabBox = new Map<string, string>();
const localStorage = storageOf(box);
const sessionStorage = storageOf(tabBox);
Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage, sessionStorage, addEventListener: () => {} } });
beforeEach(() => {
  box.clear();
  tabBox.clear();
});

test('公開用で サーバーに つながるときだけ サンプルを 使わない', () => {
  assert.equal(samplesAllowed('production', 'on'), false);
  assert.equal(samplesAllowed('production', 'off'), true);
  for (const mode of ['development', 'e2e', 'e2e-sync', 'demo', undefined]) assert.equal(samplesAllowed(mode, 'on'), true, String(mode));
});

test('端末に 残った サンプルだけを 除き、登録した人は 残す', () => {
  const samples = buildSampleUsers(new Date(2026, 11, 25));
  const real = { ...samples[0], id: 'real', sample: false };
  const base = { users: [...samples, real], sampleDay: '2026-12-25', other: 1 };
  assert.deepEqual(withoutSamples({ ...base, sessionUserId: 'real' }), { users: [real], sessionUserId: 'real', sampleDay: null, other: 1 });
  assert.equal(withoutSamples({ ...base, sessionUserId: samples[3].id }).sessionUserId, null);
});

test('resetAll：サーバーの 管理者の ログインも 端末と 画面の 両方から 消える', async () => {
  const key = 'hoho.admin.session.v1';
  const account = { id: 'tamura', name: '田村 美咲', role: 'staff', organization: 'てまり', facilityId: 'f1' };
  tabBox.set(key, JSON.stringify({ token: 'a'.repeat(64), account }));
  const { getServerAdmin } = await import('./adminServer.ts');
  const { getStore, resetAll } = await import('./store.ts');
  assert.equal(getServerAdmin()?.id, 'tamura');
  resetAll();
  assert.equal(getServerAdmin(), null);
  assert.equal(tabBox.has(key), false);
  assert.equal(getStore().users.length, 12);
});
