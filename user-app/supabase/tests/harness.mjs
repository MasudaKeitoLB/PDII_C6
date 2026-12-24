// サーバーの SQL を、メモリ上の Postgres（PGlite）で 試すための 道具。本物の Supabase には つながない。
// 使い方：`npm run test:sql`（supabase/tests/*.test.mjs を 流す）

import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const DIR = fileURLToPath(new URL('../migrations/', import.meta.url));

/** マイグレーションの ファイル名（流す順） */
export const MIGRATIONS = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();
export const migrationSql = (file) => readFileSync(DIR + file, 'utf8');

export const newToken = () => randomBytes(32).toString('base64url');

/** 登録に 使う 見本の人 */
export const sampleProfile = (over = {}) => ({
  name: '山田 花子',
  birthday: '1947-05-03',
  letter: 'H',
  nickname: 'はなこ',
  gender: 'female',
  heightCm: 150,
  weightKg: 50,
  dailyGoalSteps: 5000,
  textSize: 'normal',
  facilityId: 'temari',
  careManagerId: null,
  ...over,
});

/**
 * まっさらな データベースに マイグレーションを 流して 返す。
 * upTo を わたすと、その ファイルまで（ふくむ）で 止める（途中の版からの 移りかわりを 試すとき）
 */
export async function openDb({ upTo } = {}) {
  const db = new PGlite({ extensions: { pgcrypto } });
  // Supabase と 同じ 役割と、public の 関数が はじめから anon に 見える 既定
  await db.exec(
    'create role anon; create role authenticated; create role service_role; alter default privileges in schema public grant execute on functions to anon, authenticated;',
  );
  for (const file of MIGRATIONS) {
    await db.exec(migrationSql(file));
    if (file === upTo) break;
  }

  const rows = async (sql, params) => (await db.query(sql, params)).rows;
  const one = async (sql, params) => (await rows(sql, params))[0];

  /**
   * 公開の RPC を、ブラウザと 同じ anon の 役割で よぶ。
   * headers を わたすと request.headers に 入れる（x-forwarded-for など。小文字の名前で わたす）
   */
  async function rpc(name, args = {}, { headers } = {}) {
    const keys = Object.keys(args);
    const isJson = (v) => v !== null && typeof v === 'object';
    const params = keys.map((k, i) => `${k} => $${i + 1}${isJson(args[k]) ? '::jsonb' : ''}`).join(', ');
    const values = keys.map((k) => (isJson(args[k]) ? JSON.stringify(args[k]) : args[k]));
    await db.query("select set_config('request.headers', $1, false)", [JSON.stringify(headers ?? {})]);
    await db.exec('set role anon');
    try {
      return (await db.query(`select public.${name}(${params}) as r`, values)).rows[0].r;
    } finally {
      await db.exec('reset role');
    }
  }

  /** 見本の人を 1人 登録する。返り値の token と id で つづきの RPC を よべる */
  async function register(over = {}, extra = {}) {
    const token = newToken();
    const id = randomUUID();
    const deviceId = randomUUID();
    const reply = await rpc('hoho_register_user', {
      p_user_id: id,
      p_device_id: deviceId,
      p_token: token,
      p_profile: sampleProfile(over),
      p_shares: {},
      p_game: null,
      p_registered_at: new Date().toISOString(),
      ...extra,
    });
    return { reply, token, id, deviceId };
  }

  /** anon が よべる 関数の 名前（足した 関数の 権限の 付け忘れ・付けすぎを 見つける） */
  const anonFunctions = async () =>
    (
      await rows(
        "select n.nspname || '.' || p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prokind = 'f' and n.nspname in ('hoho', 'public') and (n.nspname = 'hoho' or p.proname like 'hoho_%') and has_function_privilege('anon', p.oid, 'execute') order by 1",
      )
    ).map((r) => r.f);

  return { db, rows, one, rpc, register, anonFunctions, close: () => db.close() };
}
