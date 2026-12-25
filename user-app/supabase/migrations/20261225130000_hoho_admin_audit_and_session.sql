-- 歩歩〜HoHo〜：監査指摘 H-05（だれが だれの記録を 見たか・変えたかが 残らない、弱いパスワード、切れないログイン）への 対応
--
-- これまでの問題
-- ・管理者の ログイン・閲覧・変更が どこにも 残らなかった（目標歩数を だれが 何歩から 何歩に 変えたかも わからない）。
-- ・管理者の パスワードを 4文字で 発行できた。
-- ・管理者の ログインは 使うたびに 7日 のび、いつまでも 切れなかった。
--
-- この SQL で かえること
-- ・記録の表 hoho.admin_audit_logs を 足し、管理者の 関数から 1行ずつ 書く。
--     login_ok・login_fail・login_wait・logout・list_users（人数）・get_user・get_user_forbidden・
--     set_goal（変える前と あと）・set_goal_forbidden・update_user_meta（変える前と あと）・update_user_meta_forbidden
--   記録は 書き足すだけ。書きかえ・削除は 引き金（trigger）で 断るので、管理者の画面からも、この SQL の 関数からも できない。
--   見られるのは 運営者（SQL Editor）だけ。ブラウザから 読む 関数は 作らない。
-- ・パスワード・合言葉（トークン）・生の IPアドレスは 記録に 入れない。いないIDで まちがえたときは、打った文字も 入れない
--   （ID の 欄に パスワードを 打ってしまう ことが あるため）。
-- ・パスワードは 12文字から。発行・変更（hoho.upsert_admin_account）のときだけ 見る。前からの 短いパスワードでも ログインは できる。
-- ・管理者の ログインは、8時間 使わないか、入ってから 24時間 たつと 切れる。
--
-- 残る 弱さ：データベースの 持ち主（運営者）は 引き金を 外せば 記録を 消せる。古い記録を 片づけるときも 同じ やり方に なる。
--
-- 20261225120000 の あとに 流す。関数は 前の定義（ログインは 20261225120000、目標は 20261218100000、
-- 担当の変更は 20261225100000、ほかは 20261211160000）を 写し、記録と 期限だけを 足した。
-- 前の SQL を 流しなおしたときは、この SQL からあとも 順番に もう一度 流す。
-- 何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- ---------- 記録の表（書き足すだけ） ----------

create table if not exists hoho.admin_audit_logs (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  admin_id text,
  action text not null,
  -- 利用者を 消しても 記録は 残すので、外部キーは 付けない
  target_user_id uuid,
  ip_hash text,
  metadata jsonb not null default '{}'::jsonb
);
create index if not exists admin_audit_logs_occurred_idx on hoho.admin_audit_logs (occurred_at desc);
create index if not exists admin_audit_logs_target_idx on hoho.admin_audit_logs (target_user_id, occurred_at desc);
create index if not exists admin_audit_logs_admin_idx on hoho.admin_audit_logs (admin_id, occurred_at desc);

alter table hoho.admin_audit_logs enable row level security;

create or replace function hoho.refuse_audit_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'admin_audit_logs is append-only';
end;
$$;

drop trigger if exists admin_audit_logs_append_only on hoho.admin_audit_logs;
create trigger admin_audit_logs_append_only
  before update or delete or truncate on hoho.admin_audit_logs
  for each statement execute function hoho.refuse_audit_change();

-- 記録を 1行 書く（場所は ハッシュだけ：hoho.client_ip_key）。
-- 書けなかったときは 呼んだ関数ごと やめる（記録の ない 閲覧・変更を 作らない）
create or replace function hoho.write_admin_audit(
  p_admin_id text,
  p_action text,
  p_target_user_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
set search_path = ''
as $$
  insert into hoho.admin_audit_logs (admin_id, action, target_user_id, ip_hash, metadata)
  values (p_admin_id, p_action, p_target_user_id, hoho.client_ip_key(), coalesce(p_metadata, '{}'::jsonb))
$$;

-- ログインの 失敗・待ちを 書く。いるIDのときだけ ID を 入れる。
-- 待たされている間に 何度 押されても、同じ場所・同じIDの「待ち」は 1分に 1行だけ（記録を ふくらませる いたずらを 防ぐ）
create or replace function hoho.write_admin_login_audit(p_id text, p_action text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_id text;
  v_ip text := hoho.client_ip_key();
begin
  select a.id into v_id from hoho.admin_accounts a where a.id = p_id;
  if p_action = 'login_wait' and exists (
    select 1
      from hoho.admin_audit_logs l
     where l.action = 'login_wait'
       and l.admin_id is not distinct from v_id
       and l.ip_hash is not distinct from v_ip
       and l.occurred_at > now() - interval '1 minute'
  ) then
    return;
  end if;
  perform hoho.write_admin_audit(v_id, p_action, null, jsonb_build_object('knownId', v_id is not null));
end;
$$;

-- ---------- パスワードの 長さ（発行・変更のときだけ） ----------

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
  -- 前後の 空白は 数えない。もう 入っている 短いパスワードは さわらない（ログインでは 長さを 見ない）
  if p_password is null or char_length(btrim(p_password)) < 12 then
    raise exception 'password must be at least 12 characters';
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

-- ---------- ログインの 期限（使わないと 8時間・長くても 24時間） ----------

alter table hoho.admin_sessions alter column expires_at set default now() + interval '8 hours';

-- いま 入っている人も 新しい期限に そろえる（のばすことは ない）
update hoho.admin_sessions s
   set expires_at = least(s.expires_at, s.last_used_at + interval '8 hours', s.created_at + interval '24 hours')
 where s.expires_at > least(s.last_used_at + interval '8 hours', s.created_at + interval '24 hours');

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
         expires_at = least(s.created_at + interval '24 hours', now() + interval '8 hours')
   where s.token_hash = hoho.sha256_hex(p_token)
     and s.revoked_at is null
     and s.expires_at > now()
     and s.created_at > now() - interval '24 hours'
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

-- ---------- ブラウザから 呼ぶ関数に 記録を 足す ----------

-- 管理者ログイン（M-15・N-13）：どちらが合わなかったかは 返さない。まちがいの 数え方は 20261225120000 に 書いた
create or replace function public.hoho_admin_login(p_id text, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text;
  v_ip text;
  v_key_account_ip text;
  v_key_ip text;
  v_key_account text;
  v_key_known text;
  v_wait integer;
  v_account hoho.admin_accounts%rowtype;
  v_token text;
begin
  if p_id is null or char_length(p_id) > 100 or p_password is null or p_password = '' or char_length(p_password) > 256 then
    return jsonb_build_object('status', 'no');
  end if;
  v_id := btrim(normalize(p_id, NFKC));
  if v_id = '' or char_length(v_id) > 64 then
    return jsonb_build_object('status', 'no');
  end if;

  v_ip := hoho.client_ip_key();
  v_key_account_ip := hoho.sha256_hex('admin|account_ip|' || v_id || '|' || coalesce(v_ip, 'unknown'));
  v_key_ip := hoho.sha256_hex('admin|ip|' || v_ip);
  v_key_account := hoho.sha256_hex('admin|account|' || v_id);
  v_key_known := hoho.known_source_key('admin', v_id, v_ip);

  perform hoho.clean_login_records();
  perform pg_advisory_xact_lock(hashtextextended(v_key_account_ip, 0));

  v_wait := greatest(hoho.login_wait(v_key_account_ip), hoho.login_wait(v_key_ip));
  if v_wait > 0 then
    perform hoho.write_admin_login_audit(v_id, 'login_wait');
    return jsonb_build_object('status', 'wait', 'seconds', v_wait);
  end if;
  -- C で 待たせている間は、前に 入れたことのある 場所だけ ためせる
  v_wait := hoho.login_wait(v_key_account);
  if v_wait > 0 and not hoho.is_known_source(v_key_known) then
    perform hoho.count_login_failure(v_key_account_ip, v_key_ip, null);
    perform hoho.write_admin_login_audit(v_id, 'login_wait');
    return jsonb_build_object('status', 'wait', 'seconds', v_wait);
  end if;

  select * into v_account from hoho.admin_accounts a where a.id = v_id and a.active = true;
  if not found or extensions.crypt(p_password, v_account.password_hash) is distinct from v_account.password_hash then
    perform hoho.count_login_failure(v_key_account_ip, v_key_ip, v_key_account);
    perform hoho.write_admin_login_audit(v_id, 'login_fail');
    return jsonb_build_object('status', 'no');
  end if;

  perform hoho.forgive_login_failures(v_key_account_ip, v_key_ip);
  perform hoho.remember_source(v_key_known);
  delete from hoho.admin_sessions where admin_id = v_account.id and (expires_at <= now() or revoked_at is not null);

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into hoho.admin_sessions (token_hash, admin_id)
  values (hoho.sha256_hex(v_token), v_account.id);
  perform hoho.write_admin_audit(v_account.id, 'login_ok');

  return jsonb_build_object(
    'status', 'ok',
    'token', v_token,
    'account', hoho.admin_account_json(v_account)
  );
end;
$$;

-- ログアウト（トークン失効）。本当に 切ったときだけ 記録する
create or replace function public.hoho_admin_logout(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id text;
begin
  if p_token is not null and p_token ~ '^[a-f0-9]{64}$' then
    update hoho.admin_sessions s
       set revoked_at = now()
     where s.token_hash = hoho.sha256_hex(p_token)
       and s.revoked_at is null
    returning s.admin_id into v_admin_id;
    if v_admin_id is not null then
      perform hoho.write_admin_audit(v_admin_id, 'logout');
    end if;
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

  perform hoho.write_admin_audit(v_account.id, 'list_users', null, jsonb_build_object('count', jsonb_array_length(v_users)));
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
    perform hoho.write_admin_audit(v_account.id, 'get_user_forbidden', p_user_id);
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

  perform hoho.write_admin_audit(v_account.id, 'get_user', v_user.id);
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

-- 1日の目標歩数の変更（M-19）：見られる利用者のみ変更可能。変える前と あとを 記録する。
-- 目標と その変更日時だけを 進める（プロフィールの 変更日時は 進めない。本人の まだ届いていない 変更を 捨てないため）。
-- 端末の時計が 進んでいても 管理者の変更が あとになるよう、前の 変更日時より 必ず 後にする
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
  v_changed timestamptz;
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
    perform hoho.write_admin_audit(v_account.id, 'set_goal_forbidden', p_user_id);
    return jsonb_build_object('status', 'forbidden');
  end if;

  update hoho.app_users u
     set daily_goal_steps = p_goal,
         goal_changed_at = greatest(coalesce(u.goal_changed_at, '-infinity'::timestamptz) + interval '1 millisecond', v_now)
   where u.id = v_user.id
  returning u.goal_changed_at into v_changed;

  perform hoho.write_admin_audit(
    v_account.id, 'set_goal', v_user.id,
    jsonb_build_object('oldGoal', v_user.daily_goal_steps, 'newGoal', p_goal)
  );
  return jsonb_build_object('status', 'ok', 'dailyGoalSteps', p_goal, 'updatedAt', v_changed);
end;
$$;

-- 利用者の 担当のケアマネージャー・介護レベル・よみがなを 変える（決まりは 20261225100000 に 書いた）。変える前と あとを 記録する
create or replace function public.hoho_admin_update_user_meta(
  p_token text,
  p_user_id uuid,
  p_care_manager_id text,
  p_care_level text,
  p_kana text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account hoho.admin_accounts%rowtype;
  v_user hoho.app_users%rowtype;
  v_cm text := nullif(btrim(p_care_manager_id), '');
  v_level text := nullif(btrim(p_care_level), '');
  v_kana text := nullif(btrim(p_kana), '');
begin
  v_account := hoho.admin_session_account(p_token);
  if v_account.id is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if v_account.role <> 'staff' or p_user_id is null then
    perform hoho.write_admin_audit(v_account.id, 'update_user_meta_forbidden', p_user_id);
    return jsonb_build_object('status', 'forbidden');
  end if;

  select * into v_user from hoho.app_users u where u.id = p_user_id for update;
  if not found or not hoho.admin_can_see(v_account, v_user) then
    perform hoho.write_admin_audit(v_account.id, 'update_user_meta_forbidden', p_user_id);
    return jsonb_build_object('status', 'forbidden');
  end if;

  if char_length(v_level) > 20 or char_length(v_kana) > 40 then
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_cm is not null and v_cm is distinct from v_user.care_manager_id and not exists (
    select 1
      from hoho.admin_accounts a
     where a.id = v_cm
       and a.role = 'careManager'
       and a.active = true
       and a.facility_id = v_account.facility_id
  ) then
    return jsonb_build_object('status', 'invalid');
  end if;

  update hoho.app_users u
     set care_manager_id = v_cm,
         care_level = v_level,
         kana = v_kana
   where u.id = v_user.id;

  perform hoho.write_admin_audit(
    v_account.id, 'update_user_meta', v_user.id,
    jsonb_build_object(
      'old', jsonb_build_object('careManagerId', v_user.care_manager_id, 'careLevel', v_user.care_level, 'kana', v_user.kana),
      'new', jsonb_build_object('careManagerId', v_cm, 'careLevel', v_level, 'kana', v_kana)
    )
  );
  return jsonb_build_object(
    'status', 'ok',
    'careManagerId', v_cm,
    'careManagerName', (select a.name from hoho.admin_accounts a where a.id = v_cm and a.role = 'careManager'),
    'careLevel', v_level,
    'kana', v_kana
  );
end;
$$;

-- ---------- 権限（create or replace は 前の権限を 引きつぐが、念のため 付けなおす） ----------

revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all sequences in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_admin_login(text, text) from public, anon, authenticated;
revoke all on function public.hoho_admin_logout(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_list_users(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_get_user(text, uuid) from public, anon, authenticated;
revoke all on function public.hoho_admin_set_goal(text, uuid, integer) from public, anon, authenticated;
revoke all on function public.hoho_admin_update_user_meta(text, uuid, text, text, text) from public, anon, authenticated;

grant execute on function public.hoho_admin_login(text, text) to anon;
grant execute on function public.hoho_admin_logout(text) to anon;
grant execute on function public.hoho_admin_list_users(text) to anon;
grant execute on function public.hoho_admin_get_user(text, uuid) to anon;
grant execute on function public.hoho_admin_set_goal(text, uuid, integer) to anon;
grant execute on function public.hoho_admin_update_user_meta(text, uuid, text, text, text) to anon;

commit;

notify pgrst, 'reload schema';
