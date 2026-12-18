// 本物のサーバー（Supabase）に SQL が 入ったかを 確かめる。
// 使い方：user-app で `node scripts/check-server.mjs`（.env.local の 値を 使う。キーは 画面に 出さない）
//   ふだん：データを 作らずに 確かめる（関数が あるか・公開キーで 表が 読めないか）
//   --write：「確認用 テスト」という 利用者を 1人 作って、登録 → 歩数を送る → 取りこむ → 合言葉を 消す まで 通す
//            （作った人は 消せないので、あとで チームに 消してもらう）

import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WRITE = process.argv.includes('--write');

function readEnv() {
  const env = {};
  let text = '';
  try {
    text = readFileSync(path.join(ROOT, '.env.local'), 'utf8');
  } catch {
    throw new Error('.env.local が ありません。.env.example を 写して 値を 入れてください');
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '').trim();
  }
  return env;
}

const env = readEnv();
const url = (env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY || '';
if (!url || !key) throw new Error('VITE_SUPABASE_URL と キーの 両方を 入れてください');
if (/^sb_secret_/.test(key)) throw new Error('secret key が 入っています。publishable key に してください');
const headers = { apikey: key, 'Content-Type': 'application/json' };
if (!env.VITE_SUPABASE_PUBLISHABLE_KEY) headers.Authorization = `Bearer ${key}`;

let failed = 0;
const check = (ok, label, detail = '') => {
  console.log(`  ${ok ? 'OK' : 'NG'}  ${label}${detail ? `：${detail}` : ''}`);
  if (!ok) failed += 1;
};

async function rpc(name, args) {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers, body: JSON.stringify(args) });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body };
}

const token = () => randomBytes(32).toString('base64url');
const short = (v) => JSON.stringify(v).slice(0, 160);

console.log(`接続先：${new URL(url).host}（キーは 表示しません）`);

// ---- データを 作らない 確かめ ----
{
  const r = await rpc('hoho_pull_user', { p_token: token() });
  check(r.status === 200 && r.body?.status === 'invalid_token', '取りこみの関数が ある（知らない合言葉は invalid_token）', `${r.status} ${short(r.body)}`);
}
{
  const r = await rpc('hoho_revoke_token', { p_token: token() });
  check(r.status === 200 && r.body?.status === 'ok', '合言葉を 消す関数が ある', `${r.status} ${short(r.body)}`);
}
{
  const r = await rpc('hoho_push_changes', { p_token: token(), p_changes: [] });
  check(r.status === 200 && r.body?.status === 'invalid_token', '送る関数が ある（知らない合言葉は 受けつけない）', `${r.status} ${short(r.body)}`);
}
{
  const r = await rpc('hoho_pull_goal', { p_token: token() });
  check(r.status === 200 && r.body?.status === 'invalid_token', '目標歩数を 取りに行く関数が ある（20261218100000。知らない合言葉は invalid_token）', `${r.status} ${short(r.body)}`);
}
{
  const r = await rpc('hoho_register_user', { p_user_id: randomUUID(), p_device_id: randomUUID(), p_token: 'short', p_profile: {}, p_shares: {}, p_game: null, p_registered_at: new Date().toISOString() });
  check(r.status === 200 && r.body?.status === 'invalid', '登録の関数が ある（こわれた値は invalid）', `${r.status} ${short(r.body)}`);
}
for (const table of ['app_users', 'daily_records', 'user_tokens', 'admin_accounts', 'admin_sessions']) {
  const res = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, { headers });
  const res2 = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, { headers: { ...headers, 'Accept-Profile': 'hoho' } });
  check(!res.ok && !res2.ok, `公開キーでは 表 ${table} を 読めない`, `${res.status} / ${res2.status}`);
}
{
  const r = await rpc('hoho_admin_me', { p_token: token() });
  check(r.status === 200 && r.body?.status === 'invalid_token', '管理者のセッション確認関数が ある（知らない合言葉は invalid_token）', `${r.status} ${short(r.body)}`);
}
{
  const r = await rpc('hoho_admin_logout', { p_token: token() });
  check(r.status === 200 && r.body?.status === 'ok', '管理者のログアウト関数が ある', `${r.status} ${short(r.body)}`);
}
{
  const r = await rpc('hoho_admin_list_users', { p_token: token() });
  check(r.status === 200 && r.body?.status === 'invalid_token', '管理者の一覧取得関数が ある（知らない合言葉は invalid_token）', `${r.status} ${short(r.body)}`);
}
{
  const r = await rpc('hoho_admin_login', { p_id: '', p_password: '' });
  check(r.status === 200 && r.body?.status === 'no', '管理者のログイン関数が ある（空欄は no）', `${r.status} ${short(r.body)}`);
}
{
  const r = await rpc('sha256_hex', { p: 'x' });
  check(r.status !== 200, '中の 補助の関数は 外から 呼べない', String(r.status));
}

// ---- 登録から 取りこみまで（--write のときだけ） ----
if (WRITE) {
  const userId = randomUUID();
  const deviceId = randomUUID();
  const t = token();
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const profile = { name: '確認用 テスト', birthday: '1950-01-01', letter: 'Q', nickname: 'かくにん', gender: 'unanswered', heightCm: 160, weightKg: 55, dailyGoalSteps: 3000, textSize: 'normal', facilityId: null, careManagerId: null };
  const game = { seed: 1, totalSteps: 0, lap: 1, pos: 0, level: 1, exp: 0, points: 0, seen: {} };
  const reg = await rpc('hoho_register_user', { p_user_id: userId, p_device_id: deviceId, p_token: t, p_profile: profile, p_shares: { facility: { agreed: false, changedAt: now.toISOString() } }, p_game: game, p_registered_at: now.toISOString() });
  check(reg.body?.status === 'ok', '登録できる', short(reg.body));
  const again = await rpc('hoho_register_user', { p_user_id: userId, p_device_id: deviceId, p_token: t, p_profile: profile, p_shares: {}, p_game: game, p_registered_at: now.toISOString() });
  check(again.body?.status === 'ok', '同じ登録を もう一度 送っても ok（二重に ならない）', short(again.body));
  const push = await rpc('hoho_push_changes', {
    p_token: t,
    p_changes: [
      { type: 'day', date: today, steps: 1234, at: now.toISOString() },
      { type: 'game', game: { ...game, totalSteps: 1234, pos: 1234, level: 2 }, at: now.toISOString() },
      { type: 'day', date: '1900-01-01', steps: 1, at: now.toISOString() },
    ],
  });
  check(push.body?.status === 'ok' && push.body?.skipped === 1, '歩数とゲームを 送れる（範囲の外の日だけ 飛ばす）', short(push.body));
  const pull = await rpc('hoho_pull_user', { p_token: t });
  const day = pull.body?.user?.days?.find((d) => d.date === today);
  check(pull.body?.status === 'ok' && day?.total === 1234 && day?.mine === 1234 && pull.body.user.game?.totalSteps === 1234, '取りこむと 送った歩数と ゲームが もどる', short(pull.body?.user?.days));
  const login = await rpc('hoho_login_user', { p_name: '確認用テスト', p_birthday: '1950-01-01', p_letter: 'Q', p_device_id: randomUUID(), p_token: token() });
  check(login.body?.status === 'ok' && login.body.user?.userId === userId, '別の端末から 名前の空白なしでも ログインできる', login.body?.status);
  const wrong = await rpc('hoho_login_user', { p_name: '確認用 テスト', p_birthday: '1950-01-01', p_letter: 'Z', p_device_id: randomUUID(), p_token: token() });
  check(wrong.body?.status === 'no', '文字が ちがうと 入れない', wrong.body?.status);
  await rpc('hoho_revoke_token', { p_token: t });
  const after = await rpc('hoho_pull_user', { p_token: t });
  check(after.body?.status === 'invalid_token', '消した合言葉では 取りこめない', after.body?.status);
  console.log(`  作った 確かめ用の利用者：${userId}（名前「確認用 テスト」。チームに 消してもらう）`);
}

console.log(failed === 0 ? '\nすべて OK' : `\n${failed} 件 NG`);
process.exit(failed === 0 ? 0 : 1);
