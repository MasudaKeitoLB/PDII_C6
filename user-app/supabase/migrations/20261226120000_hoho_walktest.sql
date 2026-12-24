-- 歩歩〜HoHo〜 サブMVP S-13：歩く力の 記録（施設の スタッフが 付き添って はかった 秒数）
--
-- この SQL で 足すもの
-- ・hoho.walk_test_kinds：はかり方の 種類。どの 方法に するかは 未決（RDD 16章）なので、行を 足せば ふやせる
--   （画面側の src/lib/walktest.ts の WALK_TEST_KINDS も いっしょに 足す）
-- ・hoho.walk_tests：1回 はかった 記録。日付・種類ごとの 秒数・一言
--
-- だれが 見られるか（案）
-- ・利用者は 自分の 記録を いつでも 見られる
-- ・施設の スタッフは、同じ 施設で「施設に 見せる」に 同意している人の 記録だけ 見る・入れる・直す。
--   同意を やめたら その場で 見えなくなる（記録は 消えず、本人には 見える）
-- ・ケアマネージャーは 見られない。登録のときの 説明で 見せると 伝えているのは「歩数・歩いた距離・消費カロリー」だけのため
-- ・運営者は 見られない
-- 良い・悪いの 判定は しない（判断は 専門の人が する）
--
-- 20261226110000_hoho_content.sql の あとに 流す（文字と 日付の 確かめ方を 使う）。何度 流しても 同じ 結果に なる。

begin;

-- ---------- 表 ----------

create table if not exists hoho.walk_test_kinds (
  id text primary key check (id ~ '^[a-z0-9-]{1,40}$'),
  -- 入れられる 秒数の 上限（けたの 打ちまちがいを 止める）
  max_seconds integer not null check (max_seconds between 1 and 3600)
);
insert into hoho.walk_test_kinds (id, max_seconds)
values ('walk-5m', 300), ('up-and-go', 300), ('one-leg', 300)
on conflict (id) do nothing;

create table if not exists hoho.walk_tests (
  id uuid primary key,
  user_id uuid not null references hoho.app_users (id) on delete cascade,
  tested_on date not null,
  -- 種類の id → 秒数（0.1秒まで）。はからなかった 種類は 入れない
  results jsonb not null check (jsonb_typeof(results) = 'object' and results <> '{}'::jsonb),
  note text not null default '' check (char_length(note) <= 60),
  rev integer not null default 1 check (rev >= 1),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_by text not null,
  updated_at timestamptz not null default now(),
  -- まちがえて 入れた 記録。画面には 出さないが、あとで たしかめられるように 行は のこす
  removed_at timestamptz
);
create index if not exists walk_tests_user_idx on hoho.walk_tests (user_id, tested_on desc) where removed_at is null;

alter table hoho.walk_test_kinds enable row level security;
alter table hoho.walk_tests enable row level security;

-- ---------- 補助の関数（schema hoho。ブラウザからは 呼べない） ----------

-- 秒数の 組を 確かめて、0.1秒に そろえる。知らない 種類・範囲の 外・1つも 無いときは null
create or replace function hoho.clean_walk_results(p jsonb)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v jsonb := '{}'::jsonb;
  r record;
  v_max integer;
  v_seconds numeric;
begin
  if p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 2048 then
    return null;
  end if;
  for r in select e.key, e.value from jsonb_each(p) e loop
    select k.max_seconds into v_max from hoho.walk_test_kinds k where k.id = r.key;
    if not found or jsonb_typeof(r.value) <> 'number' then
      return null;
    end if;
    v_seconds := (r.value #>> '{}')::numeric;
    if v_seconds <> round(v_seconds, 1) or v_seconds < 0.1 or v_seconds > v_max then
      return null;
    end if;
    v := v || jsonb_build_object(r.key, round(v_seconds, 1));
  end loop;
  return nullif(v, '{}'::jsonb);
end;
$$;

-- この人の 歩く力の 記録を あつかえる スタッフか。'ok' のときだけ o_admin に ID が 入る
create or replace function hoho.walktest_check(p_token text, p_user_id uuid, out o_status text, out o_admin text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account hoho.admin_accounts%rowtype;
  v_user hoho.app_users%rowtype;
begin
  v_account := hoho.admin_session_account(p_token);
  if v_account.id is null then
    o_status := 'invalid_token';
    return;
  end if;
  select * into v_user from hoho.app_users u where u.id = p_user_id;
  -- いない人も、見られない人も 同じ 返事に する（いるかどうかを 教えない）
  if not found or v_account.role <> 'staff' or not hoho.admin_can_see(v_account, v_user) then
    o_status := 'forbidden';
    return;
  end if;
  o_status := 'ok';
  o_admin := v_account.id;
end;
$$;

-- ---------- 利用者の アプリから 呼ぶ関数 ----------

-- 自分の 記録。入れた人の 名前は 返さない
create or replace function public.hoho_walktest_mine(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  select o.o_user into v_user from hoho.token_owner(p_token) o;
  if v_user is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  return jsonb_build_object('status', 'ok', 'tests', (
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'testedOn', t.tested_on, 'results', t.results, 'note', t.note)
                              order by t.tested_on desc, t.created_at desc, t.id), '[]'::jsonb)
      from hoho.walk_tests t
     where t.user_id = v_user and t.removed_at is null
  ));
end;
$$;

-- ---------- 施設の スタッフの 画面から 呼ぶ関数 ----------

create or replace function hoho.walktest_staff_json(t hoho.walk_tests)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', t.id, 'testedOn', t.tested_on, 'results', t.results, 'note', t.note, 'rev', t.rev,
    'by', coalesce((select a.name from hoho.admin_accounts a where a.id = t.updated_by), '')
  )
$$;

create or replace function public.hoho_walktest_staff_list(p_token text, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select * into v from hoho.walktest_check(p_token, p_user_id);
  if v.o_status <> 'ok' then
    return jsonb_build_object('status', v.o_status);
  end if;
  perform hoho.content_audit(v.o_admin, 'walktest_view', p_user_id, '{}'::jsonb);
  return jsonb_build_object('status', 'ok', 'tests', (
    select coalesce(jsonb_agg(hoho.walktest_staff_json(t) order by t.tested_on desc, t.created_at desc, t.id), '[]'::jsonb)
      from hoho.walk_tests t
     where t.user_id = p_user_id and t.removed_at is null
  ));
end;
$$;

-- 記録を 入れる（p_rev が 0）・直す（p_rev が 開いたときの 番号）。ほかの人が 先に 直していたら 'changed'。
-- 通信が 切れて 同じ 中身を もう一度 送っても 1件の まま
create or replace function public.hoho_walktest_staff_save(
  p_token text, p_user_id uuid, p_id uuid, p_rev integer, p_tested_on text, p_results jsonb, p_note text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_day date;
  v_results jsonb;
  v_note text;
  t hoho.walk_tests%rowtype;
begin
  select * into v from hoho.walktest_check(p_token, p_user_id);
  if v.o_status <> 'ok' then
    return jsonb_build_object('status', v.o_status);
  end if;
  begin
    v_day := hoho.clean_date(jsonb_build_object('d', p_tested_on), 'd');
    v_note := hoho.clean_text(jsonb_build_object('n', p_note), 'n', 0, 60);
    v_results := hoho.clean_walk_results(p_results);
  exception
    when others then
      return jsonb_build_object('status', 'invalid');
  end;
  if p_id is null or p_rev is null or v_day is null or v_day > hoho.today_jst() or v_results is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  if p_rev = 0 then
    if (select count(*) from hoho.walk_tests x where x.user_id = p_user_id) >= 500 then
      return jsonb_build_object('status', 'too_many');
    end if;
    insert into hoho.walk_tests (id, user_id, tested_on, results, note, created_by, updated_by)
    values (p_id, p_user_id, v_day, v_results, v_note, v.o_admin, v.o_admin)
    on conflict (id) do nothing
    returning * into t;
  else
    update hoho.walk_tests x
       set tested_on = v_day, results = v_results, note = v_note, rev = x.rev + 1, updated_by = v.o_admin, updated_at = now()
     where x.id = p_id and x.user_id = p_user_id and x.rev = p_rev and x.removed_at is null
    returning * into t;
  end if;
  if t.id is null then
    -- もう 同じ 中身で 残っているなら、送りなおし
    select * into t from hoho.walk_tests x
     where x.id = p_id and x.user_id = p_user_id and x.rev = p_rev + 1 and x.removed_at is null
       and x.tested_on = v_day and x.results = v_results and x.note = v_note;
    if not found then
      return jsonb_build_object('status', 'changed');
    end if;
    return jsonb_build_object('status', 'ok', 'test', hoho.walktest_staff_json(t));
  end if;
  perform hoho.content_audit(v.o_admin, case when p_rev = 0 then 'walktest_add' else 'walktest_fix' end, p_user_id, jsonb_build_object('test', t.id, 'rev', t.rev));
  return jsonb_build_object('status', 'ok', 'test', hoho.walktest_staff_json(t));
end;
$$;

-- まちがえて 入れた 記録（人を まちがえた など）を 取り消す。2回 呼んでも 同じ
create or replace function public.hoho_walktest_staff_remove(p_token text, p_user_id uuid, p_id uuid, p_rev integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  t hoho.walk_tests%rowtype;
begin
  select * into v from hoho.walktest_check(p_token, p_user_id);
  if v.o_status <> 'ok' then
    return jsonb_build_object('status', v.o_status);
  end if;
  select * into t from hoho.walk_tests x where x.id = p_id and x.user_id = p_user_id for update;
  if not found or (t.removed_at is null and t.rev is distinct from p_rev) then
    return jsonb_build_object('status', 'changed');
  end if;
  if t.removed_at is null then
    update hoho.walk_tests x set removed_at = now(), rev = x.rev + 1, updated_by = v.o_admin, updated_at = now() where x.id = p_id;
    perform hoho.content_audit(v.o_admin, 'walktest_remove', p_user_id, jsonb_build_object('test', p_id));
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- ---------- 権限（最後にまとめて） ----------

revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_walktest_mine(text) from public, anon, authenticated;
revoke all on function public.hoho_walktest_staff_list(text, uuid) from public, anon, authenticated;
revoke all on function public.hoho_walktest_staff_save(text, uuid, uuid, integer, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.hoho_walktest_staff_remove(text, uuid, uuid, integer) from public, anon, authenticated;

grant execute on function public.hoho_walktest_mine(text) to anon;
grant execute on function public.hoho_walktest_staff_list(text, uuid) to anon;
grant execute on function public.hoho_walktest_staff_save(text, uuid, uuid, integer, text, jsonb, text) to anon;
grant execute on function public.hoho_walktest_staff_remove(text, uuid, uuid, integer) to anon;

commit;

notify pgrst, 'reload schema';
