-- 歩歩〜HoHo〜：監査指摘 M-03（管理者の ブラウザに、画面に 出さない 個人の情報まで 返していた）への 対応
--
-- これまでの問題
-- ・hoho_admin_list_users と hoho_admin_get_user が、生年月日・性別・身長・体重を そのまま 返していた。
--   画面に 出すのは 年齢・歩いた距離・消費カロリーだけなので、もとの値は いらない。
--
-- この SQL で かえること
-- ・上の 4つ（birthday・gender・heightCm・weightKg）を 返さない。かわりに サーバーで 計算した 数を 返す。
--     一覧と くわしい記録：age・todaySteps・todayDistanceKm・todayKcal
--     くわしい記録だけ　　：dailyMetrics（日付 → steps・distanceKm・kcal。35日分）
-- ・計算は 画面側の src/lib/health.ts・src/lib/dates.ts（ageOn）と 同じ式・同じ 丸めかた。画面の 数字は 変わらない。
-- ・画面に 出す けた（距離は 小数1けた、カロリーは 整数）に 丸めて 返す。
--
-- 残る 弱さ：歩数と 距離・カロリーの 両方が 見えるので、たくさんの日を くらべれば 身長・体重の およその 見当は つく。
--   距離と カロリーを 見せること自体を やめないかぎり、これは なくせない。
--
-- 20261225130000 の あとに 流す（監査の記録は そのまま 残る）。
-- 前の版の アプリは 生年月日などが ないと 利用者を 出せないので、この SQL と 新しい アプリは 同じときに 出す。
-- 何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- ---------- 計算（src/lib/health.ts と 同じ） ----------

-- 画面側の Math.round と 同じ 丸めかた（ちょうど 半分は 上へ）。画面と 同じ 数に なるよう、同じ 倍精度で 計算する
create or replace function hoho.js_round(p double precision)
returns double precision
language sql
immutable
set search_path = ''
as $$ select floor(p) + case when p - floor(p) >= 0.5 then 1 else 0 end $$;

-- 歩いた距離（km・小数1けた）：歩数 × 歩幅（身長 × 0.37 cm）。画面側の distanceKm と formatKm を 続けて した 結果と 同じ
create or replace function hoho.distance_km(p_steps integer, p_height_cm numeric)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select case
           -- ちょうど 半分（x.25・x.75）は、画面側の toFixed と 同じく 上へ。to_char は 偶数のほうへ 丸めるので 分ける
           when mod(v.cm, 100000) in (25000, 75000) then round(v.cm::numeric / 100000, 1)
           else to_char(v.cm::double precision / 100000, 'FM999999990.0')::numeric
         end
    from (select p_steps::bigint * hoho.js_round(p_height_cm::double precision * 0.37::double precision)::bigint as cm) v
$$;

-- 消費カロリー（kcal・整数）：歩数 × 体重 × 0.00062。画面側の caloriesKcal と formatKcal を 続けて した 結果と 同じ
create or replace function hoho.calories_kcal(p_steps integer, p_weight_kg numeric)
returns integer
language sql
immutable
set search_path = ''
as $$
  select hoho.js_round(p_steps::double precision * p_weight_kg::double precision * 0.00062::double precision)::integer
$$;

-- ---------- 管理者に 返す 利用者1人分（返してよい項目は ここだけに 書く） ----------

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
    )
  ) else '{}'::jsonb end
  from t
$$;

-- ---------- ブラウザから 呼ぶ関数（20261225130000 の 版を 置きかえる） ----------

-- 利用者の一覧（M-16・N-14・N-15・N-19）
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
  return jsonb_build_object('status', 'ok', 'fetchedAt', v_now, 'users', v_users);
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
  return jsonb_build_object('status', 'ok', 'fetchedAt', v_now, 'user', hoho.admin_user_json(v_user, v_today, true));
end;
$$;

-- ---------- 権限 ----------

revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_admin_list_users(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_get_user(text, uuid) from public, anon, authenticated;

grant execute on function public.hoho_admin_list_users(text) to anon;
grant execute on function public.hoho_admin_get_user(text, uuid) to anon;

commit;

notify pgrst, 'reload schema';
