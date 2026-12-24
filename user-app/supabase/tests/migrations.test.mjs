// マイグレーション 全体の テスト（npm run test:sql）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MIGRATIONS, migrationSql, openDb } from './harness.mjs';

test('すべての マイグレーションが 順番に 流れ、さいごの 1本は もう一度 流しても こわれない', async () => {
  const s = await openDb();
  await s.db.exec(migrationSql(MIGRATIONS.at(-1)));
  assert.equal((await s.register()).reply.status, 'ok');
  await s.close();
});

test('ブラウザ（anon）から よべるのは public.hoho_* だけで、表は 直接 読めない', async () => {
  const s = await openDb();
  const functions = await s.anonFunctions();
  assert.ok(functions.length > 0);
  for (const f of functions) assert.match(f, /^public\.hoho_/, `${f} が ブラウザから よべる`);
  await s.db.exec('set role anon');
  await assert.rejects(s.db.query('select * from hoho.app_users'));
  await s.db.exec('reset role');
  await s.close();
});

test('security definer の 関数は すべて search_path を 決めている', async () => {
  const s = await openDb();
  const loose = await s.rows(
    "select n.nspname || '.' || p.proname as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prosecdef and (n.nspname = 'hoho' or p.proname like 'hoho_%') and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')",
  );
  assert.deepEqual(loose, []);
  await s.close();
});
