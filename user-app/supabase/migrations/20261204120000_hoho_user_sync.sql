-- 歩歩〜HoHo〜 タスク1：利用者・日ごとの歩数・ゲームの記録・共有の記録を サーバーに置く（docs/設計-タスク1-サーバー接続.md）
--
-- ・足すだけ。既存の表（public.staff_accounts など）と関数には 触れない。
-- ・表は schema hoho に置く。hoho は Data API（Exposed schemas）に 足さない。
-- ・ブラウザ（anon キー）が使えるのは、最後に 権限を付ける public.hoho_* の関数 5つだけ。
-- ・表には RLS を入れ、policy は 作らない（表の持ち主の definer 関数だけが 触れる）。
-- ・何度流しても 同じ結果になるように 書いてある（表は if not exists、関数は create or replace）。
-- ・Supabase の SQL Editor に そのまま貼って Run すれば 入る。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

create schema if not exists hoho;

-- ---------- 表 ----------

create table if not exists hoho.app_users (
  id uuid primary key,
  name text not null check (char_length(name) between 1 and 40),
  -- 全角・半角と空白を そろえた名前（ログインの照合用）
  name_key text not null,
  birthday date not null check (birthday >= date '1900-01-01'),
  -- ログインの安全性（N-13）の 好きなローマ字1文字。使わない人は null
  letter text check (letter ~ '^[A-Z]$'),
  nickname text not null check (char_length(nickname) between 1 and 20),
  gender text not null check (gender in ('female', 'male', 'unanswered')),
  height_cm numeric(4, 1) not null check (height_cm between 50 and 250),
  weight_kg numeric(4, 1) not null check (weight_kg between 10 and 300),
  daily_goal_steps integer not null check (daily_goal_steps between 100 and 100000),
  text_size text not null default 'normal' check (text_size in ('normal', 'large', 'xlarge')),
  facility_id text,
  care_manager_id text,
  registered_at timestamptz not null,
  profile_changed_at timestamptz not null,
  last_received_at timestamptz not null default now()
);
-- サーバーに 作られた日時（端末の時計に 頼らない。同じ名前・誕生日の人が いるときの 順番に使う）
alter table hoho.app_users add column if not exists created_at timestamptz not null default now();
create index if not exists app_users_login_idx on hoho.app_users (name_key, birthday);

-- 日ごとの歩数。端末ごとに 1行（2台で歩いたら 足し合わせる）
create table if not exists hoho.daily_records (
  user_id uuid not null references hoho.app_users (id) on delete cascade,
  day date not null,
  device_id uuid not null,
  steps integer not null check (steps between 0 and 100000),
  recorded_at timestamptz not null,
  received_at timestamptz not null default now(),
  primary key (user_id, day, device_id)
);

-- ゲームの記録（GameState v3。画面用の pending は 送らない）
create table if not exists hoho.game_records (
  user_id uuid primary key references hoho.app_users (id) on delete cascade,
  seed bigint not null check (seed between 0 and 4294967295),
  total_steps bigint not null check (total_steps between 0 and 1000000000),
  lap integer not null check (lap >= 1),
  pos bigint not null check (pos >= 0),
  level integer not null check (level >= 1),
  exp integer not null check (exp >= 0),
  points integer not null check (points >= 0),
  seen jsonb not null default '{}'::jsonb check (jsonb_typeof(seen) = 'object'),
  updated_at timestamptz not null,
  received_at timestamptz not null default now()
);

create table if not exists hoho.share_consents (
  user_id uuid not null references hoho.app_users (id) on delete cascade,
  target text not null check (target in ('facility', 'careManager')),
  agreed boolean not null,
  changed_at timestamptz not null,
  primary key (user_id, target)
);

-- 端末の合言葉（トークン）。サーバーには ハッシュだけを置く
create table if not exists hoho.user_tokens (
  token_hash text primary key check (char_length(token_hash) = 64),
  user_id uuid not null references hoho.app_users (id) on delete cascade,
  device_id uuid not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index if not exists user_tokens_user_idx on hoho.user_tokens (user_id);

-- ログインを まちがえた回数（名前と誕生日のハッシュごと。いない人でも 同じように数える）
create table if not exists hoho.login_attempts (
  key_hash text primary key,
  fail_count integer not null default 0,
  lock_level integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table hoho.app_users enable row level security;
alter table hoho.daily_records enable row level security;
alter table hoho.game_records enable row level security;
alter table hoho.share_consents enable row level security;
alter table hoho.user_tokens enable row level security;
alter table hoho.login_attempts enable row level security;

-- ---------- 補助の関数（schema hoho。ブラウザからは 呼べない） ----------

create or replace function hoho.sha256_hex(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

-- 画面側の normalizeName と同じ：NFKC にそろえて 空白を すべて取る
create or replace function hoho.name_key(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select regexp_replace(normalize(p, NFKC), '\s+', '', 'g') $$;

-- トークンから 本人と端末を引く（失効していないものだけ）。引数で渡された利用者IDは 信じない
create or replace function hoho.token_owner(p_token text)
returns table (o_user uuid, o_device uuid)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or char_length(p_token) not between 32 and 128 then
    return;
  end if;
  return query
    update hoho.user_tokens t
       set last_used_at = now()
     where t.token_hash = hoho.sha256_hex(p_token)
       and t.revoked_at is null
    returning t.user_id, t.device_id;
end;
$$;

-- 登録のときの プロフィールの値の範囲を 確かめる
create or replace function hoho.valid_profile(p jsonb)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  b date;
begin
  if p is null or jsonb_typeof(p) <> 'object' then
    return false;
  end if;
  b := (p ->> 'birthday')::date;
  if b < date '1900-01-01' or b > current_date then
    return false;
  end if;
  if not coalesce(char_length(btrim(p ->> 'name')) between 1 and 40, false) then
    return false;
  end if;
  if not coalesce(char_length(btrim(p ->> 'nickname')) between 1 and 20, false) then
    return false;
  end if;
  if not coalesce((p ->> 'gender') in ('female', 'male', 'unanswered'), false) then
    return false;
  end if;
  if (p ->> 'letter') is not null and (p ->> 'letter') !~ '^[A-Z]$' then
    return false;
  end if;
  if not coalesce((p ->> 'heightCm')::numeric between 50 and 250, false) then
    return false;
  end if;
  if not coalesce((p ->> 'weightKg')::numeric between 10 and 300, false) then
    return false;
  end if;
  if not coalesce((p ->> 'dailyGoalSteps')::integer between 100 and 100000, false) then
    return false;
  end if;
  if not coalesce(coalesce(p ->> 'textSize', 'normal') in ('normal', 'large', 'xlarge'), false) then
    return false;
  end if;
  return true;
exception
  when others then
    return false;
end;
$$;

-- 敵ごとの 会った回数は 大きいほうを残す
create or replace function hoho.merge_seen(a jsonb, b jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(m.k, m.v), '{}'::jsonb)
  from (
    select s.key as k, max(s.value::integer) as v
    from (
      select e.key, e.value from jsonb_each_text(coalesce(a, '{}'::jsonb)) e
      union all
      select e.key, e.value from jsonb_each_text(coalesce(b, '{}'::jsonb)) e
    ) s
    group by s.key
  ) m
$$;

-- ゲームの記録を 受けとる。（累計の歩数, 何巡り目）が 大きいほうを残す。会った敵は 敵ごとに 大きいほう
create or replace function hoho.apply_game(p_user uuid, g jsonb, p_at timestamptz)
returns void
language plpgsql
set search_path = ''
as $$
declare
  cur hoho.game_records%rowtype;
  n_total bigint;
  n_lap integer;
begin
  if g is null or jsonb_typeof(g) <> 'object' then
    raise exception 'bad game';
  end if;
  if jsonb_typeof(coalesce(g -> 'seen', '{}'::jsonb)) <> 'object'
     or (select count(*) from jsonb_object_keys(coalesce(g -> 'seen', '{}'::jsonb))) > 300 then
    raise exception 'bad game';
  end if;
  n_total := (g ->> 'totalSteps')::bigint;
  n_lap := (g ->> 'lap')::integer;

  select * into cur from hoho.game_records where user_id = p_user for update;
  if not found then
    insert into hoho.game_records (user_id, seed, total_steps, lap, pos, level, exp, points, seen, updated_at)
    values (
      p_user, (g ->> 'seed')::bigint, n_total, n_lap, (g ->> 'pos')::bigint,
      (g ->> 'level')::integer, (g ->> 'exp')::integer, (g ->> 'points')::integer,
      hoho.merge_seen(g -> 'seen', null), p_at
    );
  elsif (n_total, n_lap) > (cur.total_steps, cur.lap) then
    update hoho.game_records
       set seed = (g ->> 'seed')::bigint,
           total_steps = n_total,
           lap = n_lap,
           pos = (g ->> 'pos')::bigint,
           level = (g ->> 'level')::integer,
           exp = (g ->> 'exp')::integer,
           points = (g ->> 'points')::integer,
           seen = hoho.merge_seen(cur.seen, g -> 'seen'),
           updated_at = p_at,
           received_at = now()
     where user_id = p_user;
  else
    update hoho.game_records
       set seen = hoho.merge_seen(cur.seen, g -> 'seen'),
           received_at = now()
     where user_id = p_user;
  end if;
end;
$$;

-- 端末に取りこむ 中身（プロフィール・共有・ゲーム・日ごとの歩数）
create or replace function hoho.user_payload(p_user uuid, p_device uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'userId', u.id,
    'registeredAt', u.registered_at,
    'profile', jsonb_build_object(
      'name', u.name,
      'birthday', to_char(u.birthday, 'YYYY-MM-DD'),
      'letter', u.letter,
      'nickname', u.nickname,
      'gender', u.gender,
      'heightCm', u.height_cm,
      'weightKg', u.weight_kg,
      'dailyGoalSteps', u.daily_goal_steps,
      'textSize', u.text_size
    ),
    'facilityId', u.facility_id,
    'careManagerId', u.care_manager_id,
    'shares', (
      select coalesce(jsonb_object_agg(s.target, jsonb_build_object('agreed', s.agreed, 'changedAt', s.changed_at)), '{}'::jsonb)
      from hoho.share_consents s
      where s.user_id = u.id
    ),
    'game', (
      select jsonb_build_object(
        'seed', g.seed, 'totalSteps', g.total_steps, 'lap', g.lap, 'pos', g.pos,
        'level', g.level, 'exp', g.exp, 'points', g.points, 'seen', g.seen
      )
      from hoho.game_records g
      where g.user_id = u.id
    ),
    'days', (
      select coalesce(jsonb_agg(jsonb_build_object('date', to_char(d.day, 'YYYY-MM-DD'), 'mine', d.mine, 'total', d.total) order by d.day), '[]'::jsonb)
      from (
        select r.day,
               coalesce(sum(r.steps) filter (where r.device_id = p_device), 0)::integer as mine,
               sum(r.steps)::integer as total
        from hoho.daily_records r
        where r.user_id = u.id and r.day >= current_date - 400
        group by r.day
      ) d
    ),
    'lastReceivedAt', u.last_received_at
  )
  from hoho.app_users u
  where u.id = p_user
$$;

-- ---------- ブラウザから 呼ぶ関数（public。すべて definer・search_path 空・返り値は jsonb） ----------

-- 登録。同じ利用者ID・同じトークンの 再送は ok（何度送っても 同じ結果）
create or replace function public.hoho_register_user(
  p_user_id uuid,
  p_device_id uuid,
  p_token text,
  p_profile jsonb,
  p_shares jsonb,
  p_game jsonb,
  p_registered_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_received timestamptz;
  v_target text;
  v_share jsonb;
begin
  -- 端末の時計が 進んでいても 断らない（未来の日時は いまに そろえて 入れる）
  if p_user_id is null or p_device_id is null or p_registered_at is null
     or p_token is null or char_length(p_token) not between 32 and 128
     or p_registered_at < now() - interval '400 days'
     or not hoho.valid_profile(p_profile) then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_hash := hoho.sha256_hex(p_token);

  select u.last_received_at into v_received from hoho.app_users u where u.id = p_user_id;
  if found then
    if exists (select 1 from hoho.user_tokens k where k.token_hash = v_hash and k.user_id = p_user_id) then
      return jsonb_build_object('status', 'ok', 'received_at', v_received);
    end if;
    return jsonb_build_object('status', 'already_exists');
  end if;

  insert into hoho.app_users (
    id, name, name_key, birthday, letter, nickname, gender, height_cm, weight_kg,
    daily_goal_steps, text_size, facility_id, care_manager_id, registered_at, profile_changed_at
  )
  values (
    p_user_id,
    btrim(p_profile ->> 'name'),
    hoho.name_key(p_profile ->> 'name'),
    (p_profile ->> 'birthday')::date,
    p_profile ->> 'letter',
    btrim(p_profile ->> 'nickname'),
    p_profile ->> 'gender',
    (p_profile ->> 'heightCm')::numeric,
    (p_profile ->> 'weightKg')::numeric,
    (p_profile ->> 'dailyGoalSteps')::integer,
    coalesce(p_profile ->> 'textSize', 'normal'),
    left(p_profile ->> 'facilityId', 64),
    left(p_profile ->> 'careManagerId', 64),
    least(p_registered_at, now()),
    least(p_registered_at, now())
  )
  returning last_received_at into v_received;

  insert into hoho.user_tokens (token_hash, user_id, device_id) values (v_hash, p_user_id, p_device_id);

  foreach v_target in array array['facility', 'careManager'] loop
    v_share := p_shares -> v_target;
    if v_share is not null and jsonb_typeof(v_share) = 'object' then
      insert into hoho.share_consents (user_id, target, agreed, changed_at)
      values (p_user_id, v_target, (v_share ->> 'agreed')::boolean, (v_share ->> 'changedAt')::timestamptz);
    end if;
  end loop;

  if p_game is not null and jsonb_typeof(p_game) = 'object' then
    perform hoho.apply_game(p_user_id, p_game, least(p_registered_at, now()));
  end if;

  return jsonb_build_object('status', 'ok', 'received_at', v_received);
exception
  when unique_violation then
    -- 同時に 再送が 重なったとき
    if exists (select 1 from hoho.user_tokens k where k.token_hash = hoho.sha256_hex(p_token) and k.user_id = p_user_id) then
      return jsonb_build_object('status', 'ok', 'received_at', now());
    end if;
    return jsonb_build_object('status', 'already_exists');
  when others then
    return jsonb_build_object('status', 'invalid');
end;
$$;

-- ログイン（別の端末や 消した端末で）。名前・誕生日・文字が すべて合う人だけ（文字を決めた人は 文字も いる）。
-- どれが合わなかったかは 返さない。同じ名前で 5回まちがえると 1分、そのあと 2倍ずつ（最大15分）待たせる。
-- まちがいは 名前ごとに 数える（名前を知っている人が 誕生日を 順に ためしても 止まる）。いない人でも 同じ動き
create or replace function public.hoho_login_user(
  p_name text,
  p_birthday date,
  p_letter text,
  p_device_id uuid,
  p_token text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_att hoho.login_attempts%rowtype;
  v_user uuid;
  v_fail integer;
  v_level integer;
  v_until timestamptz;
  v_hash text;
begin
  if p_name is null or char_length(p_name) > 100 or p_birthday is null or p_device_id is null
     or p_token is null or char_length(p_token) not between 32 and 128
     or (p_letter is not null and p_letter !~ '^[A-Z]$') then
    return jsonb_build_object('status', 'no');
  end if;
  v_hash := hoho.sha256_hex(p_token);
  v_key := hoho.sha256_hex('name|' || hoho.name_key(p_name));

  -- 1日より前の まちがいの記録は 片づける（表が ふくらみつづけないように。待たせている間の 記録は 残す）
  delete from hoho.login_attempts
   where updated_at < now() - interval '1 day'
     and (locked_until is null or locked_until < now());

  select * into v_att from hoho.login_attempts where key_hash = v_key for update;
  if found and v_att.locked_until is not null and v_att.locked_until > now() then
    return jsonb_build_object('status', 'wait', 'seconds', ceil(extract(epoch from (v_att.locked_until - now())))::integer);
  end if;

  select u.id into v_user
    from hoho.app_users u
   where u.name_key = hoho.name_key(p_name)
     and u.birthday = p_birthday
     and (u.letter is null or u.letter = p_letter)
   -- 同じ組み合わせの人が 何人もいるときは、いちばん先に サーバーに 作られた人（あとから 同じ名前で 登録して 乗っとれないように）
   order by u.created_at asc, u.id
   limit 1;

  if v_user is null then
    v_fail := coalesce(v_att.fail_count, 0) + 1;
    v_level := coalesce(v_att.lock_level, 0);
    v_until := null;
    if v_fail >= 5 then
      v_level := v_level + 1;
      v_until := now() + least(interval '15 minutes', interval '1 minute' * power(2, v_level - 1));
      v_fail := 0;
    end if;
    insert into hoho.login_attempts (key_hash, fail_count, lock_level, locked_until, updated_at)
    values (v_key, v_fail, v_level, v_until, now())
    on conflict (key_hash) do update
      set fail_count = excluded.fail_count,
          lock_level = excluded.lock_level,
          locked_until = excluded.locked_until,
          updated_at = now();
    return jsonb_build_object('status', 'no');
  end if;

  delete from hoho.login_attempts where key_hash = v_key;

  insert into hoho.user_tokens (token_hash, user_id, device_id)
  values (v_hash, v_user, p_device_id)
  on conflict (token_hash) do update
    set revoked_at = null, last_used_at = now()
    where hoho.user_tokens.user_id = excluded.user_id;
  if not exists (select 1 from hoho.user_tokens k where k.token_hash = v_hash and k.user_id = v_user) then
    return jsonb_build_object('status', 'no');
  end if;

  return jsonb_build_object('status', 'ok', 'user', hoho.user_payload(v_user, p_device_id));
end;
$$;

-- 取りこみ（トークンで 本人を確かめる）
create or replace function public.hoho_pull_user(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_device uuid;
begin
  select o.o_user, o.o_device into v_user, v_device from hoho.token_owner(p_token) o;
  if v_user is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  return jsonb_build_object('status', 'ok', 'user', hoho.user_payload(v_user, v_device));
end;
$$;

-- 変更をまとめて 受けとる（最大200件。2回送っても 増えない）。
--   day：{type, date, steps, at}　その端末の その日の合計。大きいほうを残す
--   game：{type, game, at}　（累計の歩数, 何巡り目）が 大きいほうを残す
--   profile：{type, profile:{name, nickname, heightCm, weightKg, dailyGoalSteps, textSize}, changedAt}　新しいときだけ
--   share：{type, target, agreed, changedAt}　新しいときだけ
-- 1件だけ 値が不正でも ほかの項目は 受けとる（skipped に数える）
create or replace function public.hoho_push_changes(p_token text, p_changes jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_device uuid;
  v_now timestamptz := now();
  v_reg timestamptz;
  v_lo date;
  v_hi date;
  v_skipped integer := 0;
  c jsonb;
  v_type text;
  v_day date;
  v_steps integer;
  v_at timestamptz;
  v_target text;
begin
  select o.o_user, o.o_device into v_user, v_device from hoho.token_owner(p_token) o;
  if v_user is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'array' then
    return jsonb_build_object('status', 'invalid');
  end if;
  if jsonb_array_length(p_changes) > 200 then
    return jsonb_build_object('status', 'too_many');
  end if;

  select u.registered_at into v_reg from hoho.app_users u where u.id = v_user;
  v_lo := (v_reg at time zone 'Asia/Tokyo')::date - 1;
  v_hi := (v_now at time zone 'Asia/Tokyo')::date + 1;

  for c in select e.value from jsonb_array_elements(p_changes) e loop
    begin
      v_type := c ->> 'type';
      if v_type = 'day' then
        v_day := (c ->> 'date')::date;
        v_steps := (c ->> 'steps')::integer;
        v_at := (c ->> 'at')::timestamptz;
        if v_day < v_lo or v_day > v_hi then
          raise exception 'date out of range';
        end if;
        insert into hoho.daily_records (user_id, day, device_id, steps, recorded_at, received_at)
        values (v_user, v_day, v_device, v_steps, v_at, v_now)
        on conflict (user_id, day, device_id) do update
          set steps = greatest(hoho.daily_records.steps, excluded.steps),
              recorded_at = excluded.recorded_at,
              received_at = v_now;
      elsif v_type = 'game' then
        perform hoho.apply_game(v_user, c -> 'game', (c ->> 'at')::timestamptz);
      elsif v_type = 'profile' then
        v_at := (c ->> 'changedAt')::timestamptz;
        if v_at > v_now + interval '1 day' then
          raise exception 'time out of range';
        end if;
        update hoho.app_users u
           set name = btrim(coalesce(c -> 'profile' ->> 'name', u.name)),
               name_key = hoho.name_key(coalesce(c -> 'profile' ->> 'name', u.name)),
               nickname = btrim(coalesce(c -> 'profile' ->> 'nickname', u.nickname)),
               height_cm = coalesce((c -> 'profile' ->> 'heightCm')::numeric, u.height_cm),
               weight_kg = coalesce((c -> 'profile' ->> 'weightKg')::numeric, u.weight_kg),
               daily_goal_steps = coalesce((c -> 'profile' ->> 'dailyGoalSteps')::integer, u.daily_goal_steps),
               text_size = coalesce(c -> 'profile' ->> 'textSize', u.text_size),
               profile_changed_at = v_at
         where u.id = v_user and u.profile_changed_at < v_at;
      elsif v_type = 'share' then
        v_target := c ->> 'target';
        v_at := (c ->> 'changedAt')::timestamptz;
        if v_target not in ('facility', 'careManager') or v_at > v_now + interval '1 day' then
          raise exception 'bad share';
        end if;
        insert into hoho.share_consents (user_id, target, agreed, changed_at)
        values (v_user, v_target, (c ->> 'agreed')::boolean, v_at)
        on conflict (user_id, target) do update
          set agreed = excluded.agreed, changed_at = excluded.changed_at
          where hoho.share_consents.changed_at < excluded.changed_at;
      else
        raise exception 'unknown change';
      end if;
    exception
      when others then
        v_skipped := v_skipped + 1;
    end;
  end loop;

  update hoho.app_users u set last_received_at = v_now where u.id = v_user;
  return jsonb_build_object('status', 'ok', 'received_at', v_now, 'skipped', v_skipped);
end;
$$;

-- ログアウトなどで トークンを 失効させる
create or replace function public.hoho_revoke_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or char_length(p_token) not between 32 and 128 then
    return jsonb_build_object('status', 'ok');
  end if;
  update hoho.user_tokens t set revoked_at = now() where t.token_hash = hoho.sha256_hex(p_token) and t.revoked_at is null;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- ---------- 権限（最後にまとめて） ----------
-- Supabase は public の関数に anon・authenticated の EXECUTE を 自動で付けるので、from public だけでは 足りない。

revoke all on schema hoho from public, anon, authenticated;
revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_register_user(uuid, uuid, text, jsonb, jsonb, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.hoho_login_user(text, date, text, uuid, text) from public, anon, authenticated;
revoke all on function public.hoho_pull_user(text) from public, anon, authenticated;
revoke all on function public.hoho_push_changes(text, jsonb) from public, anon, authenticated;
revoke all on function public.hoho_revoke_token(text) from public, anon, authenticated;

grant execute on function public.hoho_register_user(uuid, uuid, text, jsonb, jsonb, jsonb, timestamptz) to anon;
grant execute on function public.hoho_login_user(text, date, text, uuid, text) to anon;
grant execute on function public.hoho_pull_user(text) to anon;
grant execute on function public.hoho_push_changes(text, jsonb) to anon;
grant execute on function public.hoho_revoke_token(text) to anon;

commit;

notify pgrst, 'reload schema';
