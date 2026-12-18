-- 歩歩〜HoHo〜：管理者が変えた 1日の目標歩数（M-19）を 本人の端末に届け、本人の別の変更で 上書きされないようにする
--
-- これまでの問題
-- ・管理者の変更（hoho_admin_set_goal）は サーバーにしか 入らず、端末は 取りに行かなかった。
-- ・端末は プロフィールを 変えるたびに 目標も まとめて 送り、サーバーは 新しい時刻なら 全部 上書きしていた。
--   そのため 本人が 文字の大きさを 変えるだけで、管理者の 目標が 元にもどった。
-- ・管理者の変更が プロフィールの 変更日時を 進めるので、本人が それより前に 変えて まだ送っていなかった
--   呼び名などが、届いたときに 捨てられていた。
--
-- この SQL で かえること
-- ・目標歩数には 専用の 変更日時（goal_changed_at）を 持たせ、目標だけで「どちらが あとか」を くらべる。
-- ・端末からは 目標だけの 変更（type: goal）を 受けとる。プロフィールの 変更では 目標を さわらない
--   （前の版の 端末が 送ってくる 目標入りの プロフィールは、目標の 変更日時より 新しいときだけ 目標に 使う）。
-- ・管理者の変更は 目標と その変更日時だけを 進め、プロフィールの 変更日時は 進めない。
-- ・端末が 目標を 取りに行く 軽い関数 public.hoho_pull_goal を 足す。
--
-- 20261204120000_hoho_user_sync.sql と 20261211160000_hoho_admin.sql の あとに 流す。
-- 何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- ---------- 表 ----------

-- 目標歩数を 最後に 変えた日時（本人の端末の時刻、または 管理者が 変えた サーバーの時刻）。
-- まだ だれも 変えていない人は null（いちばん 古い あつかい）
alter table hoho.app_users add column if not exists goal_changed_at timestamptz;

-- すでにいる人は、プロフィールの 変更日時を 目標の 変更日時とする（前の版の 管理者の変更も ここに 入っている）
update hoho.app_users u
   set goal_changed_at = u.profile_changed_at
 where u.goal_changed_at is null;

-- ---------- 端末からの 変更の 受けとり（20261204120000 の 版を 置きかえる） ----------

-- 変更をまとめて 受けとる（最大200件。2回送っても 増えない）。
--   day：{type, date, steps, at}　その端末の その日の合計。大きいほうを残す
--   game：{type, game, at}　（累計の歩数, 何巡り目）が 大きいほうを残す
--   profile：{type, profile:{name, nickname, heightCm, weightKg, textSize}, changedAt}　新しいときだけ
--   goal：{type, dailyGoalSteps, changedAt}　目標の 変更日時より 新しいときだけ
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
  v_goal integer;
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
        -- 目標は ここでは さわらない（目標は 目標の 変更日時で くらべる）
        update hoho.app_users u
           set name = btrim(coalesce(c -> 'profile' ->> 'name', u.name)),
               name_key = hoho.name_key(coalesce(c -> 'profile' ->> 'name', u.name)),
               nickname = btrim(coalesce(c -> 'profile' ->> 'nickname', u.nickname)),
               height_cm = coalesce((c -> 'profile' ->> 'heightCm')::numeric, u.height_cm),
               weight_kg = coalesce((c -> 'profile' ->> 'weightKg')::numeric, u.weight_kg),
               text_size = coalesce(c -> 'profile' ->> 'textSize', u.text_size),
               profile_changed_at = v_at
         where u.id = v_user and u.profile_changed_at < v_at;
        -- 前の版の 端末は 目標も プロフィールに 入れて 送ってくる。目標の 変更日時より 新しいときだけ 使う
        v_goal := (c -> 'profile' ->> 'dailyGoalSteps')::integer;
        if v_goal is not null then
          update hoho.app_users u
             set daily_goal_steps = v_goal,
                 goal_changed_at = v_at
           where u.id = v_user and coalesce(u.goal_changed_at, '-infinity'::timestamptz) < v_at;
        end if;
      elsif v_type = 'goal' then
        v_at := (c ->> 'changedAt')::timestamptz;
        v_goal := (c ->> 'dailyGoalSteps')::integer;
        if v_at is null or v_goal is null or v_at > v_now + interval '1 day' then
          raise exception 'bad goal';
        end if;
        update hoho.app_users u
           set daily_goal_steps = v_goal,
               goal_changed_at = v_at
         where u.id = v_user and coalesce(u.goal_changed_at, '-infinity'::timestamptz) < v_at;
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

-- ---------- 端末が 目標を 取りに行く ----------

-- 今の 目標歩数と その変更日時だけを 返す（開いたとき・画面が もどったとき・1分ごとに 呼ばれる。記録は 返さない）
create or replace function public.hoho_pull_goal(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_device uuid;
  v_goal integer;
  v_changed timestamptz;
begin
  select o.o_user, o.o_device into v_user, v_device from hoho.token_owner(p_token) o;
  if v_user is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  select u.daily_goal_steps, u.goal_changed_at into v_goal, v_changed from hoho.app_users u where u.id = v_user;
  if not found then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  return jsonb_build_object('status', 'ok', 'dailyGoalSteps', v_goal, 'goalChangedAt', v_changed);
end;
$$;

-- ---------- 管理者の 目標変更（20261211160000 の 版を 置きかえる） ----------

-- 1日の目標歩数の変更（M-19）：見られる利用者のみ変更可能。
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
    return jsonb_build_object('status', 'forbidden');
  end if;

  update hoho.app_users u
     set daily_goal_steps = p_goal,
         goal_changed_at = greatest(coalesce(u.goal_changed_at, '-infinity'::timestamptz) + interval '1 millisecond', v_now)
   where u.id = v_user.id
  returning u.goal_changed_at into v_changed;

  return jsonb_build_object('status', 'ok', 'dailyGoalSteps', p_goal, 'updatedAt', v_changed);
end;
$$;

-- ---------- 権限 ----------
-- create or replace は 前の 権限を 引きつぐが、新しい関数には Supabase が anon・authenticated の EXECUTE を 自動で付けるので 付けなおす

revoke all on function public.hoho_push_changes(text, jsonb) from public, anon, authenticated;
revoke all on function public.hoho_pull_goal(text) from public, anon, authenticated;
revoke all on function public.hoho_admin_set_goal(text, uuid, integer) from public, anon, authenticated;

grant execute on function public.hoho_push_changes(text, jsonb) to anon;
grant execute on function public.hoho_pull_goal(text) to anon;
grant execute on function public.hoho_admin_set_goal(text, uuid, integer) to anon;

commit;

notify pgrst, 'reload schema';
