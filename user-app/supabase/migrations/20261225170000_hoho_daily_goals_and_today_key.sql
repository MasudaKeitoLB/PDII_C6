-- 歩歩〜HoHo〜：監査指摘 M-09（目標を 上げると 過ぎた日の「達成」が 消える・「今日」が 端末と サーバーで ずれる）への 対応
--
-- これまでの問題
-- ・目標歩数は いまの 1つしか 残っていなかった。目標を 3,000歩から 5,000歩に 上げると、3,500歩 歩いて 達成した
--   過ぎた日まで「あと 1,500歩」に 変わった。
-- ・管理者の一覧は 日本の日付で 今日の歩数を 切り出すのに、その「今日」が いつかを 返していなかった。
--   時間帯の 設定が ちがう パソコンでは、今日の歩数が 0歩に 見えることが あった。
--
-- この SQL で かえること
-- ・hoho.daily_goals を 足す。「この日から この目標」という 変わり目だけを 残す（毎日は 書かない）。
--   書くのは hoho.app_users の 引き金（trigger）。登録・本人の変更・管理者の変更・前の版の 端末からの 変更の
--   どの道でも 残り、hoho_push_changes などの 関数は 変えなくてよい。
-- ・hoho.user_day_goals（20261225100000 で 名前だけ 用意した）の 中身を 入れる。端末に 返す dayGoals に なる。
-- ・管理者の 一覧と くわしい記録に today（日本の日付 YYYY-MM-DD）を、くわしい記録に dayGoals（35日分）を 足す。
--
-- もう いる人の 前の目標は わからないので、いまの目標を 登録した日から の目標とする（過ぎた日の 見えかたは 今と 同じ）。
--
-- 20261225150000 の あとに 流す。前の SQL を 流しなおしたときは、この SQL も もう一度 流す。
-- 何度流しても 同じ結果になる（残した 目標は 消えない）。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- ---------- 表 ----------

create table if not exists hoho.daily_goals (
  user_id uuid not null references hoho.app_users (id) on delete cascade,
  -- この日から（日本の日付）
  day date not null,
  goal_steps integer not null check (goal_steps between 100 and 100000),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table hoho.daily_goals enable row level security;

insert into hoho.daily_goals (user_id, day, goal_steps)
select u.id, least((u.registered_at at time zone 'Asia/Tokyo')::date, (now() at time zone 'Asia/Tokyo')::date), u.daily_goal_steps
  from hoho.app_users u
 where not exists (select 1 from hoho.daily_goals g where g.user_id = u.id);

-- ---------- 目標の 変わり目を 残す ----------

-- 同じ日に 何度 変えても、その日の さいごの 目標だけを 残す。
-- 端末の時計が ずれていても、いまの目標が いちばん 新しい 変わり目に なるようにする（今日より 先・前の 変わり目より 前には しない）
create or replace function hoho.record_goal_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Tokyo')::date;
  v_day date;
begin
  if tg_op = 'INSERT' then
    v_day := least((new.registered_at at time zone 'Asia/Tokyo')::date, v_today);
  else
    v_day := least(coalesce((new.goal_changed_at at time zone 'Asia/Tokyo')::date, v_today), v_today);
  end if;
  v_day := greatest(v_day, (select max(g.day) from hoho.daily_goals g where g.user_id = new.id));

  insert into hoho.daily_goals (user_id, day, goal_steps, updated_at)
  values (new.id, v_day, new.daily_goal_steps, now())
  on conflict (user_id, day) do update set goal_steps = excluded.goal_steps, updated_at = excluded.updated_at;
  return null;
end;
$$;

drop trigger if exists app_users_goal_registered on hoho.app_users;
create trigger app_users_goal_registered
  after insert on hoho.app_users
  for each row execute function hoho.record_goal_change();

drop trigger if exists app_users_goal_changed on hoho.app_users;
create trigger app_users_goal_changed
  after update on hoho.app_users
  for each row when (old.daily_goal_steps is distinct from new.daily_goal_steps)
  execute function hoho.record_goal_change();

-- その日の 目標：その日までの いちばん 新しい 変わり目。それより 前の日は いちばん 古い 変わり目
create or replace function hoho.goal_on_day(p_user uuid, p_day date)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select g.goal_steps from hoho.daily_goals g where g.user_id = p_user and g.day <= p_day order by g.day desc limit 1),
    (select g.goal_steps from hoho.daily_goals g where g.user_id = p_user order by g.day limit 1)
  )
$$;

-- 端末に 返す 日ごとの目標（日付 → その日の 目標歩数）：user_payload の days と 同じ期間の 記録が ある日と、今日
create or replace function hoho.user_day_goals(p_user uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(to_char(d.day, 'YYYY-MM-DD'), hoho.goal_on_day(p_user, d.day)), '{}'::jsonb)
    from (
      select r.day from hoho.daily_records r where r.user_id = p_user and r.day >= current_date - 400
      union
      select (now() at time zone 'Asia/Tokyo')::date
    ) d
$$;

-- ---------- 管理者に 返す 利用者1人分（20261225150000 の 版に dayGoals を 足した） ----------

-- p_detail が false なら 一覧用（今日と 先週の同じ曜日の 歩数）、true なら くわしい記録用（35日分）。
-- 合言葉の文字・ゲーム・位置情報・生年月日・性別・身長・体重は 返さない（N-15・M-03）
create or replace function hoho.admin_user_json(p_user hoho.app_users, p_today date, p_detail boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with d as (
    select r.day, sum(r.steps)::integer as steps
      from hoho.daily_records r
     where r.user_id = p_user.id
       and r.day >= p_today - case when p_detail then 34 else 7 end
       and (p_detail or r.day in (p_today, p_today - 7))
     group by r.day
  ), t as (
    select coalesce((select d.steps from d where d.day = p_today), 0) as steps
  )
  select jsonb_build_object(
    'id', p_user.id,
    'name', p_user.name,
    'kana', p_user.kana,
    'age', extract(year from age(p_today, p_user.birthday))::integer,
    'careLevel', p_user.care_level,
    'dailyGoalSteps', p_user.daily_goal_steps,
    'facilityId', p_user.facility_id,
    'careManagerId', p_user.care_manager_id,
    'careManagerName', (select cm.name from hoho.admin_accounts cm where cm.id = p_user.care_manager_id),
    'lastSyncAt', p_user.last_received_at,
    'registeredAt', p_user.registered_at,
    'todaySteps', t.steps,
    'todayDistanceKm', hoho.distance_km(t.steps, p_user.height_cm),
    'todayKcal', hoho.calories_kcal(t.steps, p_user.weight_kg),
    'days', (select coalesce(jsonb_object_agg(to_char(d.day, 'YYYY-MM-DD'), d.steps), '{}'::jsonb) from d)
  ) || case when p_detail then jsonb_build_object(
    'dailyMetrics', (
      select coalesce(jsonb_object_agg(
        to_char(d.day, 'YYYY-MM-DD'),
        jsonb_build_object(
          'steps', d.steps,
          'distanceKm', hoho.distance_km(d.steps, p_user.height_cm),
          'kcal', hoho.calories_kcal(d.steps, p_user.weight_kg)
        )
      ), '{}'::jsonb) from d
    ),
    -- 歩いていない日も 表に 出るので、35日 すべての 目標を 返す
    'dayGoals', (
      select jsonb_object_agg(to_char(p_today - n, 'YYYY-MM-DD'), hoho.goal_on_day(p_user.id, p_today - n))
        from generate_series(0, 34) n
    )
  ) else '{}'::jsonb end
  from t
$$;

-- ---------- ブラウザから 呼ぶ関数（20261225150000 の 版に today を 足した） ----------

-- 利用者の一覧（M-16・N-14・N-15・N-19）。today は 歩数を 切り出した「今日」（日本の日付）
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
  v_users jsonb;
begin
  v_account := hoho.admin_session_account(p_token);
  if v_account.id is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  select coalesce(jsonb_agg(hoho.admin_user_json(u, v_today, false) order by u.name, u.id), '[]'::jsonb)
    into v_users
    from hoho.app_users u
   where hoho.admin_can_see(v_account, u);

  perform hoho.write_admin_audit(v_account.id, 'list_users', null, jsonb_build_object('count', jsonb_array_length(v_users)));
  return jsonb_build_object('status', 'ok', 'fetchedAt', v_now, 'today', to_char(v_today, 'YYYY-MM-DD'), 'users', v_users);
end;
$$;

-- 測定結果の詳細（M-17・M-18・N-14・N-19）：直近35日分
create or replace function public.hoho_admin_get_user(p_token text, p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account hoho.admin_accounts%rowtype;
  v_user hoho.app_users%rowtype;
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'Asia/Tokyo')::date;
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

  perform hoho.write_admin_audit(v_account.id, 'get_user', v_user.id);
  return jsonb_build_object(
    'status', 'ok', 'fetchedAt', v_now, 'today', to_char(v_today, 'YYYY-MM-DD'), 'user', hoho.admin_user_json(v_user, v_today, true)
  );
end;
$$;

-- ---------- 権限 ----------

revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_admin_list_users(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_get_user(text, uuid) from public, anon, authenticated;

grant execute on function public.hoho_admin_list_users(text) to anon;
grant execute on function public.hoho_admin_get_user(text, uuid) to anon;

commit;

notify pgrst, 'reload schema';
