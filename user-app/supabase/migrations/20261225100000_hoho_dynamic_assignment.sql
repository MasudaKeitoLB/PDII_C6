-- 歩歩〜HoHo〜：監査指摘 H-01（施設・担当ケアマネージャーの 名前が 決め打ち）への サーバー側の 対応
--
-- これまでの問題
-- ・「記録を見せる相手」の画面は、だれが 担当でも 決まった名前を 出していた。サーバーが 本当の名前を 返していなかった。
-- ・担当のケアマネージャー・介護レベル・よみがなを 施設のスタッフが 決める 方法が なかった。
--
-- この SQL で かえること
-- ・施設の表 hoho.facilities を 足す（id → 名前）。
-- ・端末に 返す中身（hoho.user_payload）に facilityName・careManagerName・profileChangedAt・goalChangedAt・dayGoals を 足す。
--   前からの項目は 1つも かえない。
-- ・施設のスタッフだけが 使える 関数を 2つ 足す：
--     public.hoho_admin_list_care_managers（同じ施設の ケアマネージャーの 一覧）
--     public.hoho_admin_update_user_meta（担当・介護レベル・よみがなを 変える）
--
-- 20261224120000_hoho_auth_hardening.sql までの あとに 流す。
-- 何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。
-- 20261225130000（監査の記録）より あとで この SQL だけを 流しなおすと、hoho_admin_update_user_meta の 記録が 止まる。
-- そのときは 20261225130000 からの SQL も 順番に もう一度 流す。

begin;

-- ---------- 施設の表 ----------

create table if not exists hoho.facilities (
  id text primary key check (char_length(id) between 1 and 64),
  name text not null check (char_length(name) between 1 and 80)
);
alter table hoho.facilities enable row level security;

insert into hoho.facilities (id, name)
values ('temari-01', 'てまりフィットネス')
on conflict (id) do nothing;

-- ---------- 端末に 返す中身 ----------

-- 日ごとの目標（日付 → その日の 目標歩数）。中身は 20261225170000 で 入れる。
-- user_payload を 何度も 書きかえなくてよいように、名前だけ 先に 用意する（もう 入っていれば さわらない）
do $do$
begin
  if to_regprocedure('hoho.user_day_goals(uuid)') is null then
    execute $f$
      create function hoho.user_day_goals(p_user uuid)
      returns jsonb
      language sql
      stable
      set search_path = ''
      as $$ select '{}'::jsonb $$
    $f$;
  end if;
end;
$do$;

-- 端末に取りこむ 中身（プロフィール・共有・ゲーム・日ごとの歩数）。20261204120000 の 版に、下の 5つを 足した
--   facilityName・careManagerName：見せる相手の 本当の名前。決まっていない・見つからないときは null
--   profileChangedAt・goalChangedAt：端末と サーバーの どちらが あとで 変わったかを くらべるため
--   dayGoals：日付 → その日の 目標歩数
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
    'profileChangedAt', u.profile_changed_at,
    'goalChangedAt', u.goal_changed_at,
    'facilityId', u.facility_id,
    'facilityName', (select f.name from hoho.facilities f where f.id = u.facility_id),
    'careManagerId', u.care_manager_id,
    'careManagerName', (
      select cm.name from hoho.admin_accounts cm where cm.id = u.care_manager_id and cm.role = 'careManager'
    ),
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
    'dayGoals', hoho.user_day_goals(u.id),
    'lastReceivedAt', u.last_received_at
  )
  from hoho.app_users u
  where u.id = p_user
$$;

-- ---------- 施設のスタッフが 使う 関数 ----------

-- 担当に えらべる ケアマネージャー：同じ施設の、いま使える アカウントだけ
create or replace function public.hoho_admin_list_care_managers(p_token text)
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
  if v_account.role <> 'staff' then
    return jsonb_build_object('status', 'forbidden');
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'careManagers', (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'organization', a.organization) order by a.name, a.id), '[]'::jsonb)
        from hoho.admin_accounts a
       where a.facility_id = v_account.facility_id
         and a.role = 'careManager'
         and a.active = true
    )
  );
end;
$$;

-- 利用者の 担当のケアマネージャー・介護レベル・よみがなを 変える。施設のスタッフだけ・見られる利用者だけ。
-- 担当を 変えるときは、同じ施設の いま使える ケアマネージャーだけを えらべる（ほかの施設の人に 記録が 渡らないように）。
-- 担当を 変えないときは たしかめない（担当の人が やめたあとでも、介護レベルなどを 直せるように）。
-- プロフィールの 変更日時は 進めない（本人の まだ届いていない 変更を 捨てないため。20261218100000 と 同じ考え方）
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
    return jsonb_build_object('status', 'forbidden');
  end if;

  select * into v_user from hoho.app_users u where u.id = p_user_id for update;
  if not found or not hoho.admin_can_see(v_account, v_user) then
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

  return jsonb_build_object(
    'status', 'ok',
    'careManagerId', v_cm,
    'careManagerName', (select a.name from hoho.admin_accounts a where a.id = v_cm and a.role = 'careManager'),
    'careLevel', v_level,
    'kana', v_kana
  );
end;
$$;

-- ---------- 権限 ----------

revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_admin_list_care_managers(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_update_user_meta(text, uuid, text, text, text) from public, anon, authenticated;

grant execute on function public.hoho_admin_list_care_managers(text) to anon;
grant execute on function public.hoho_admin_update_user_meta(text, uuid, text, text, text) to anon;

commit;

notify pgrst, 'reload schema';
