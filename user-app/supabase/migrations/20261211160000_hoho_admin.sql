-- 歩歩〜HoHo〜 タスク2・3：管理者のログイン・利用者一覧・測定結果・目標変更を サーバー（Supabase）で動かす
--
-- ・既存の表（hoho.app_users・daily_records・share_consents 等）と関数には 破壊的な変更をしない。
-- ・表は schema hoho に置く。hoho は Data API（Exposed schemas）に 足さない。
-- ・ブラウザ（anon キー）が使えるのは、最後に 権限を付ける public.hoho_admin_* の関数 6つだけ。
-- ・表には RLS を入れ、policy は 作らない（表の持ち主の definer 関数だけが 触れる）。
-- ・何度流しても 同じ結果になるように 書いてある（if not exists / create or replace）。
-- ・Supabase の SQL Editor に そのまま貼って Run すれば 入る。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists hoho;

-- ---------- 利用者表への任意列（よみがな・介護レベル） ----------

alter table hoho.app_users add column if not exists kana text;
alter table hoho.app_users add column if not exists care_level text;

-- ---------- 管理者用テーブル ----------

create table if not exists hoho.admin_accounts (
  id text primary key check (char_length(id) between 1 and 64),
  password_hash text not null,
  name text not null check (char_length(name) between 1 and 40),
  role text not null check (role in ('staff', 'careManager')),
  organization text not null check (char_length(organization) between 1 and 80),
  facility_id text not null check (char_length(facility_id) between 1 and 64),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists hoho.admin_sessions (
  token_hash text primary key check (char_length(token_hash) = 64),
  admin_id text not null references hoho.admin_accounts (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  revoked_at timestamptz
);
create index if not exists admin_sessions_admin_idx on hoho.admin_sessions (admin_id);

-- 総当たり対策：アカウントIDごとに 失敗回数を数える（いないIDでも 同じように数える）
create table if not exists hoho.admin_login_attempts (
  key_hash text primary key,
  fail_count integer not null default 0,
  lock_level integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table hoho.admin_accounts enable row level security;
alter table hoho.admin_sessions enable row level security;
alter table hoho.admin_login_attempts enable row level security;

-- ---------- 補助の関数（schema hoho。ブラウザからは 呼べない） ----------

create or replace function hoho.admin_account_json(a hoho.admin_accounts)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id,
    'name', a.name,
    'role', a.role,
    'organization', a.organization,
    'facilityId', a.facility_id
  )
$$;

-- 運営者が SQL Editor から 管理者アカウントを 登録・更新する（平文パスワードを コードに残さない）
create or replace function hoho.upsert_admin_account(
  p_id text,
  p_password text,
  p_name text,
  p_role text,
  p_organization text,
  p_facility_id text,
  p_active boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
begin
  v_id := btrim(normalize(coalesce(p_id, ''), NFKC));
  if char_length(v_id) not between 1 and 64 then
    raise exception 'invalid admin id';
  end if;
  if p_password is null or char_length(p_password) < 4 then
    raise exception 'invalid password';
  end if;
  if p_role not in ('staff', 'careManager') then
    raise exception 'invalid role';
  end if;

  insert into hoho.admin_accounts (id, password_hash, name, role, organization, facility_id, active)
  values (
    v_id,
    extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
    btrim(p_name),
    p_role,
    btrim(p_organization),
    btrim(p_facility_id),
    coalesce(p_active, true)
  )
  on conflict (id) do update
    set password_hash = excluded.password_hash,
        name = excluded.name,
        role = excluded.role,
        organization = excluded.organization,
        facility_id = excluded.facility_id,
        active = excluded.active;
end;
$$;

-- トークンから 有効な管理者アカウントを引く（期限切れ・失効・停止中は 返さない）
create or replace function hoho.admin_session_account(p_token text)
returns hoho.admin_accounts
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id text;
  v_account hoho.admin_accounts%rowtype;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  update hoho.admin_sessions s
     set last_used_at = now(),
         expires_at = now() + interval '7 days'
   where s.token_hash = hoho.sha256_hex(p_token)
     and s.revoked_at is null
     and s.expires_at > now()
  returning s.admin_id into v_admin_id;

  if v_admin_id is null then
    return null;
  end if;

  select * into v_account
    from hoho.admin_accounts a
   where a.id = v_admin_id
     and a.active = true;

  if not found then
    return null;
  end if;
  return v_account;
end;
$$;

-- 見られる利用者かどうか（N-14：共有に同意した人のみ。施設スタッフ＝同じ施設、ケアマネ＝担当のみ）
create or replace function hoho.admin_can_see(p_admin hoho.admin_accounts, p_user hoho.app_users)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when p_admin.role = 'staff' then
      p_user.facility_id = p_admin.facility_id
      and exists (
        select 1
          from hoho.share_consents s
         where s.user_id = p_user.id
           and s.target = 'facility'
           and s.agreed = true
      )
    when p_admin.role = 'careManager' then
      p_user.care_manager_id = p_admin.id
      and exists (
        select 1
          from hoho.share_consents s
         where s.user_id = p_user.id
           and s.target = 'careManager'
           and s.agreed = true
      )
    else false
  end
$$;

-- ---------- ブラウザから 呼ぶ関数（public。すべて definer・search_path 空・返り値は jsonb） ----------

-- 管理者ログイン（M-15・N-13）：どちらが合わなかったかは 返さない。5回失敗で1分、以降2倍・最大15分待たせる
create or replace function public.hoho_admin_login(p_id text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_key text;
  v_att hoho.admin_login_attempts%rowtype;
  v_account hoho.admin_accounts%rowtype;
  v_fail integer;
  v_level integer;
  v_until timestamptz;
  v_token text;
begin
  if p_id is null or char_length(p_id) > 100 or p_password is null or p_password = '' or char_length(p_password) > 256 then
    return jsonb_build_object('status', 'no');
  end if;
  v_id := btrim(normalize(p_id, NFKC));
  if v_id = '' or char_length(v_id) > 64 then
    return jsonb_build_object('status', 'no');
  end if;

  v_key := hoho.sha256_hex('admin|' || v_id);

  delete from hoho.admin_login_attempts
   where updated_at < now() - interval '1 day'
     and (locked_until is null or locked_until < now());

  select * into v_att from hoho.admin_login_attempts where key_hash = v_key for update;
  if found and v_att.locked_until is not null and v_att.locked_until > now() then
    return jsonb_build_object('status', 'wait', 'seconds', ceil(extract(epoch from (v_att.locked_until - now())))::integer);
  end if;

  select * into v_account from hoho.admin_accounts a where a.id = v_id and a.active = true;
  if not found or extensions.crypt(p_password, v_account.password_hash) is distinct from v_account.password_hash then
    v_fail := coalesce(v_att.fail_count, 0) + 1;
    v_level := coalesce(v_att.lock_level, 0);
    v_until := null;
    if v_fail >= 5 then
      v_level := v_level + 1;
      v_until := now() + least(interval '15 minutes', interval '1 minute' * power(2, v_level - 1));
      v_fail := 0;
    end if;
    insert into hoho.admin_login_attempts (key_hash, fail_count, lock_level, locked_until, updated_at)
    values (v_key, v_fail, v_level, v_until, now())
    on conflict (key_hash) do update
      set fail_count = excluded.fail_count,
          lock_level = excluded.lock_level,
          locked_until = excluded.locked_until,
          updated_at = now();
    return jsonb_build_object('status', 'no');
  end if;

  delete from hoho.admin_login_attempts where key_hash = v_key;
  delete from hoho.admin_sessions where admin_id = v_account.id and (expires_at <= now() or revoked_at is not null);

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into hoho.admin_sessions (token_hash, admin_id)
  values (hoho.sha256_hex(v_token), v_account.id);

  return jsonb_build_object(
    'status', 'ok',
    'token', v_token,
    'account', hoho.admin_account_json(v_account)
  );
end;
$$;

-- セッション確認（再読み込み時など）
create or replace function public.hoho_admin_me(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account hoho.admin_accounts%rowtype;
begin
  v_account := hoho.admin_session_account(p_token);
  if v_account.id is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  return jsonb_build_object('status', 'ok', 'account', hoho.admin_account_json(v_account));
end;
$$;

-- ログアウト（トークン失効）
create or replace function public.hoho_admin_logout(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is not null and p_token ~ '^[a-f0-9]{64}$' then
    update hoho.admin_sessions s
       set revoked_at = now()
     where s.token_hash = hoho.sha256_hex(p_token)
       and s.revoked_at is null;
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- 利用者の一覧（M-16・N-14・N-15・N-19）：合言葉・ゲーム・位置情報は返さない
create or replace function public.hoho_admin_list_users(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account hoho.admin_accounts%rowtype;
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'Asia/Tokyo')::date;
  v_last_week date := v_today - 7;
  v_users jsonb;
begin
  v_account := hoho.admin_session_account(p_token);
  if v_account.id is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  select coalesce(jsonb_agg(item order by u_name, u_id), '[]'::jsonb)
    into v_users
    from (
      select u.name as u_name,
             u.id as u_id,
             jsonb_build_object(
               'id', u.id,
               'name', u.name,
               'kana', u.kana,
               'birthday', to_char(u.birthday, 'YYYY-MM-DD'),
               'gender', u.gender,
               'heightCm', u.height_cm,
               'weightKg', u.weight_kg,
               'careLevel', u.care_level,
               'dailyGoalSteps', u.daily_goal_steps,
               'facilityId', u.facility_id,
               'careManagerId', u.care_manager_id,
               'careManagerName', cm.name,
               'lastSyncAt', u.last_received_at,
               'registeredAt', u.registered_at,
               'days', coalesce((
                 select jsonb_object_agg(to_char(d.day, 'YYYY-MM-DD'), d.total)
                 from (
                   select r.day, sum(r.steps)::integer as total
                     from hoho.daily_records r
                    where r.user_id = u.id
                      and r.day in (v_today, v_last_week)
                    group by r.day
                 ) d
               ), '{}'::jsonb)
             ) as item
        from hoho.app_users u
        left join hoho.admin_accounts cm on cm.id = u.care_manager_id
       where hoho.admin_can_see(v_account, u)
    ) q;

  return jsonb_build_object('status', 'ok', 'fetchedAt', v_now, 'users', v_users);
end;
$$;

-- 測定結果の詳細（M-17・M-18・N-14・N-19）：直近35日分の日ごとの合計歩数を返す
create or replace function public.hoho_admin_get_user(p_token text, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account hoho.admin_accounts%rowtype;
  v_user hoho.app_users%rowtype;
  v_cm_name text;
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'Asia/Tokyo')::date;
  v_days jsonb;
begin
  v_account := hoho.admin_session_account(p_token);
  if v_account.id is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_user_id is null then
    return jsonb_build_object('status', 'forbidden');
  end if;

  select * into v_user from hoho.app_users u where u.id = p_user_id;
  if not found or not hoho.admin_can_see(v_account, v_user) then
    return jsonb_build_object('status', 'forbidden');
  end if;

  select a.name into v_cm_name from hoho.admin_accounts a where a.id = v_user.care_manager_id;

  select coalesce(jsonb_object_agg(to_char(d.day, 'YYYY-MM-DD'), d.total), '{}'::jsonb)
    into v_days
    from (
      select r.day, sum(r.steps)::integer as total
        from hoho.daily_records r
       where r.user_id = v_user.id
         and r.day >= v_today - 34
       group by r.day
    ) d;

  return jsonb_build_object(
    'status', 'ok',
    'fetchedAt', v_now,
    'user', jsonb_build_object(
      'id', v_user.id,
      'name', v_user.name,
      'kana', v_user.kana,
      'birthday', to_char(v_user.birthday, 'YYYY-MM-DD'),
      'gender', v_user.gender,
      'heightCm', v_user.height_cm,
      'weightKg', v_user.weight_kg,
      'careLevel', v_user.care_level,
      'dailyGoalSteps', v_user.daily_goal_steps,
      'facilityId', v_user.facility_id,
      'careManagerId', v_user.care_manager_id,
      'careManagerName', v_cm_name,
      'lastSyncAt', v_user.last_received_at,
      'registeredAt', v_user.registered_at,
      'days', v_days
    )
  );
end;
$$;

-- 1日の目標歩数の変更（M-19）：見られる利用者のみ変更可能
create or replace function public.hoho_admin_set_goal(p_token text, p_user_id uuid, p_goal integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account hoho.admin_accounts%rowtype;
  v_user hoho.app_users%rowtype;
  v_now timestamptz := now();
begin
  v_account := hoho.admin_session_account(p_token);
  if v_account.id is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_goal is null or p_goal not between 100 and 100000 then
    return jsonb_build_object('status', 'invalid');
  end if;
  if p_user_id is null then
    return jsonb_build_object('status', 'forbidden');
  end if;

  select * into v_user from hoho.app_users u where u.id = p_user_id for update;
  if not found or not hoho.admin_can_see(v_account, v_user) then
    return jsonb_build_object('status', 'forbidden');
  end if;

  update hoho.app_users u
     set daily_goal_steps = p_goal,
         profile_changed_at = greatest(u.profile_changed_at + interval '1 millisecond', v_now)
   where u.id = v_user.id;

  return jsonb_build_object('status', 'ok', 'dailyGoalSteps', p_goal, 'updatedAt', v_now);
end;
$$;

-- ---------- 権限（最後にまとめて） ----------

revoke all on schema hoho from public, anon, authenticated;
revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_admin_login(text, text) from public, anon, authenticated;
revoke all on function public.hoho_admin_me(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_logout(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_list_users(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_get_user(text, uuid) from public, anon, authenticated;
revoke all on function public.hoho_admin_set_goal(text, uuid, integer) from public, anon, authenticated;

grant execute on function public.hoho_admin_login(text, text) to anon;
grant execute on function public.hoho_admin_me(text) to anon;
grant execute on function public.hoho_admin_logout(text) to anon;
grant execute on function public.hoho_admin_list_users(text) to anon;
grant execute on function public.hoho_admin_get_user(text, uuid) to anon;
grant execute on function public.hoho_admin_set_goal(text, uuid, integer) to anon;

commit;

notify pgrst, 'reload schema';
