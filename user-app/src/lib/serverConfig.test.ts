// サーバーの接続の値の 確かめ方の テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseServerConfig } from './serverConfig.ts';

const URL_OK = 'https://abcdefgh.supabase.co';
const KEY = 'sb_publishable_test_value';

const jwt = (payload: object) => `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`;

test('値が すべて空（または 無い）なら off：ブラウザの中だけで 動く', () => {
  assert.deepEqual(parseServerConfig(undefined), { status: 'off' });
  assert.deepEqual(parseServerConfig({}), { status: 'off' });
  assert.deepEqual(parseServerConfig({ VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_SUPABASE_ANON_KEY: '' }), { status: 'off' });
  assert.deepEqual(parseServerConfig({ VITE_SUPABASE_URL: '  ', VITE_SUPABASE_PUBLISHABLE_KEY: ' ' }), { status: 'off' });
});

test('URL と publishable key が そろえば on：apikey だけを つける。URL は origin だけにする', () => {
  const c = parseServerConfig({ VITE_SUPABASE_URL: ` ${URL_OK}/rest/v1/ `, VITE_SUPABASE_PUBLISHABLE_KEY: ` ${KEY} ` });
  assert.deepEqual(c, { status: 'on', url: URL_OK, headers: { apikey: KEY } });
});

test('古い形（anon key）のときだけ Authorization も つける', () => {
  const anon = jwt({ role: 'anon' });
  const c = parseServerConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: anon });
  assert.deepEqual(c, { status: 'on', url: URL_OK, headers: { apikey: anon, Authorization: `Bearer ${anon}` } });
});

test('secret key・service_role は 断る（ブラウザに 置いては いけない）', () => {
  assert.deepEqual(parseServerConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_abc' }), { status: 'invalid', reason: 'secret-key' });
  assert.deepEqual(parseServerConfig({ VITE_SUPABASE_URL: URL_OK, VITE_SUPABASE_ANON_KEY: jwt({ role: 'service_role' }) }), { status: 'invalid', reason: 'secret-key' });
});

test('片方だけ 入っているときは invalid', () => {
  assert.deepEqual(parseServerConfig({ VITE_SUPABASE_URL: URL_OK }), { status: 'invalid', reason: 'key-missing' });
  assert.deepEqual(parseServerConfig({ VITE_SUPABASE_PUBLISHABLE_KEY: KEY }), { status: 'invalid', reason: 'url-missing' });
});

test('URL が こわれている・https でないときは invalid（手元の localhost だけ http でよい）', () => {
  assert.deepEqual(parseServerConfig({ VITE_SUPABASE_URL: 'not a url', VITE_SUPABASE_PUBLISHABLE_KEY: KEY }), { status: 'invalid', reason: 'url-broken' });
  assert.deepEqual(parseServerConfig({ VITE_SUPABASE_URL: 'http://example.com', VITE_SUPABASE_PUBLISHABLE_KEY: KEY }), { status: 'invalid', reason: 'url-not-https' });
  const local = parseServerConfig({ VITE_SUPABASE_URL: 'http://localhost:54321', VITE_SUPABASE_PUBLISHABLE_KEY: KEY });
  assert.deepEqual(local, { status: 'on', url: 'http://localhost:54321', headers: { apikey: KEY } });
});
