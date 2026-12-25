-- 歩歩〜HoHo〜：監査指摘 M-05（時計が ずれた端末の 変更が だまって 捨てられる）への サーバー側の 対応
--
-- これまでの問題
-- ・端末の時計が 1日より 進んでいると、見せる相手・目標・プロフィールの 変更を 受けとらずに 捨てていた。
--   端末の画面は「見せていません」なのに、管理者には 見えつづけた（N-14）。
-- ・時計が おくれている端末の 変更は「前の変更より 古い」とみて 捨てていた。
-- ・時計が 進んだ端末で 登録すると、見せる相手の 変更日時に 未来が 入り、あとから やめても ずっと 負けた。
-- ・時計が 400日より おくれた端末は、登録そのものを 断られていた（歩数が 1歩も 届かない）。
--
-- この SQL で かえること
-- ・「変えた日時」を サーバーの時計に 合わせてから くらべる（hoho.changed_time）。
--   - 未来の 日時は いまにする。
--   - 端末は 変更に after（変える前に、さいごに サーバーと 話した サーバーの日時）を つけて 送る。それより 前には さかのぼらない。
--     時計が どれだけ おくれていても、さいごに 話したあとの 変更だと わかる。
--   - after が ない（前の版の 端末）ときは、7日より 古い・登録より 前の 日時を いまにする。
-- ・見せる相手は、迷ったら「見せない」ほうに する。同じ日時なら やめるほうを 残し、日時が あてにならない「見せる」は いまに 直さない。
-- ・前に 入ってしまった 未来の日時は いまに そろえ、これから 入ったものも 負けの もとに しない。
-- ・とばした項目が あれば、件数 skipped に くわえて、何番目か（skippedIndexes）と 種類（skippedTypes）を 返す。
-- ・登録の日時が 400日より 前でも 断らず、400日前に そろえる。
--
-- かえないこと：値が おかしいもの（範囲の外の 目標・知らない種類 など）と、登録の前日より 前・あさってより 先の 日の歩数は 受けとらない
--   （日付の ずれた歩数は、端末が 正しい日に 移して 送りなおす）。同じものを 何度 送っても 同じ結果に なること。
-- ・ただし joined の しるしが ある 日（H-02。同じ人の べつの記録から まとめた 歩数）は、登録より 前でも 400日前まで 受けとる。
--   圏外で 先に 歩きはじめた 端末が、あとから つながることが あるため。
--
-- 20261218100000_hoho_goal_sync.sql の あとに 流す。それより 前の SQL を 流しなおしたときは、この SQL も もう一度 流す。
-- 何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- ---------- 前に 入ってしまった 未来の日時 ----------

update hoho.share_consents set changed_at = now() where changed_at > now();
update hoho.app_users set profile_changed_at = now() where profile_changed_at > now();
update hoho.app_users set goal_changed_at = now() where goal_changed_at > now();

-- ---------- 補助の関数（schema hoho。ブラウザからは 呼べない） ----------

-- 端末が 言う「変えた日時」（changedAt）を、サーバーの時計に 合わせる。
-- p_careful：見せるように する 変更の とき。日時が あてにならなければ、いまの ことには しない（迷ったら 見せない）
create or replace function hoho.changed_time(c jsonb, p_now timestamptz, p_registered timestamptz, p_careful boolean default false)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v_at timestamptz := (c ->> 'changedAt')::timestamptz;
  v_after timestamptz := (c ->> 'after')::timestamptz;
begin
  if v_at is null then
    raise exception 'no time';
  end if;
  if v_after is not null then
    if p_careful and v_at > p_now + interval '5 minutes' then
      return least(v_after, p_now);
    end if;
    return least(greatest(v_at, v_after), p_now);
  end if;
  if not p_careful and (v_at < p_now - interval '7 days' or v_at < p_registered) then
    return p_now;
  end if;
  return least(v_at, p_now);
end;
$$;

-- ---------- 登録（20261204120000 の 版を 置きかえる） ----------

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
  v_registered timestamptz;
  v_target text;
  v_share jsonb;
begin
  if p_user_id is null or p_device_id is null or p_registered_at is null
     or p_token is null or char_length(p_token) not between 32 and 128
     or not hoho.valid_profile(p_profile) then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_hash := hoho.sha256_hex(p_token);
  -- 端末の時計が ずれていても 断らない（未来は いまに、400日より 前は 400日前に そろえる）
  v_registered := greatest(least(p_registered_at, now()), now() - interval '400 days');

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
    v_registered,
    v_registered
  )
  returning last_received_at into v_received;

  insert into hoho.user_tokens (token_hash, user_id, device_id) values (v_hash, p_user_id, p_device_id);

  foreach v_target in array array['facility', 'careManager'] loop
    v_share := p_shares -> v_target;
    if v_share is not null and jsonb_typeof(v_share) = 'object' then
      insert into hoho.share_consents (user_id, target, agreed, changed_at)
      -- 未来の日時を 残すと、あとから やめる 変更が 負けるので いまに そろえる
      values (p_user_id, v_target, (v_share ->> 'agreed')::boolean, least((v_share ->> 'changedAt')::timestamptz, now()));
    end if;
  end loop;

  if p_game is not null and jsonb_typeof(p_game) = 'object' then
    perform hoho.apply_game(p_user_id, p_game, v_registered);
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

-- ---------- 端末からの 変更の 受けとり（20261218100000 の 版を 置きかえる） ----------

-- 変更をまとめて 受けとる（最大200件。2回送っても 増えない）。
--   day：{type, date, steps, at, joined}　その端末の その日の合計。大きいほうを残す
--   game：{type, game, at}　（累計の歩数, 何巡り目）が 大きいほうを残す
--   profile：{type, profile:{name, nickname, heightCm, weightKg, textSize}, changedAt, after}　古くないときだけ
--   goal：{type, dailyGoalSteps, changedAt, after}　目標の 変更日時より 古くないときだけ
--   share：{type, target, agreed, changedAt, after}　新しいときだけ（同じ日時なら 見せないほう）
-- 1件だけ 値が不正でも ほかの項目は 受けとる（skipped に数え、何番目かと 種類も 返す）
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
  v_skipped_indexes jsonb := '[]'::jsonb;
  v_skipped_types jsonb := '[]'::jsonb;
  c jsonb;
  v_index bigint;
  v_type text;
  v_day date;
  v_steps integer;
  v_at timestamptz;
  v_target text;
  v_agreed boolean;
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

  for c, v_index in select e.value, e.ordinality from jsonb_array_elements(p_changes) with ordinality e loop
    begin
      v_type := c ->> 'type';
      if v_type = 'day' then
        v_day := (c ->> 'date')::date;
        v_steps := (c ->> 'steps')::integer;
        v_at := least(coalesce((c ->> 'at')::timestamptz, v_now), v_now);
        if v_day < (case when c ->> 'joined' = 'true' then least(v_lo, v_hi - 401) else v_lo end) or v_day > v_hi then
          raise exception 'date out of range';
        end if;
        insert into hoho.daily_records (user_id, day, device_id, steps, recorded_at, received_at)
        values (v_user, v_day, v_device, v_steps, v_at, v_now)
        on conflict (user_id, day, device_id) do update
          set steps = greatest(hoho.daily_records.steps, excluded.steps),
              recorded_at = excluded.recorded_at,
              received_at = v_now;
      elsif v_type = 'game' then
        perform hoho.apply_game(v_user, c -> 'game', least(coalesce((c ->> 'at')::timestamptz, v_now), v_now));
      elsif v_type = 'profile' then
        v_at := hoho.changed_time(c, v_now, v_reg);
        -- 目標は ここでは さわらない（目標は 目標の 変更日時で くらべる）
        update hoho.app_users u
           set name = btrim(coalesce(c -> 'profile' ->> 'name', u.name)),
               name_key = hoho.name_key(coalesce(c -> 'profile' ->> 'name', u.name)),
               nickname = btrim(coalesce(c -> 'profile' ->> 'nickname', u.nickname)),
               height_cm = coalesce((c -> 'profile' ->> 'heightCm')::numeric, u.height_cm),
               weight_kg = coalesce((c -> 'profile' ->> 'weightKg')::numeric, u.weight_kg),
               text_size = coalesce(c -> 'profile' ->> 'textSize', u.text_size),
               profile_changed_at = v_at
         where u.id = v_user and (u.profile_changed_at <= v_at or u.profile_changed_at > v_now);
        -- 前の版の 端末は 目標も プロフィールに 入れて 送ってくる。目標の 変更日時より 古くないときだけ 使う
        v_goal := (c -> 'profile' ->> 'dailyGoalSteps')::integer;
        if v_goal is not null then
          update hoho.app_users u
             set daily_goal_steps = v_goal,
                 goal_changed_at = v_at
           where u.id = v_user and (u.goal_changed_at is null or u.goal_changed_at < v_at or u.goal_changed_at > v_now);
        end if;
      elsif v_type = 'goal' then
        v_at := hoho.changed_time(c, v_now, v_reg);
        v_goal := (c ->> 'dailyGoalSteps')::integer;
        if v_goal is null or v_goal not between 100 and 100000 then
          raise exception 'bad goal';
        end if;
        update hoho.app_users u
           set daily_goal_steps = v_goal,
               goal_changed_at = v_at
         where u.id = v_user and (u.goal_changed_at is null or u.goal_changed_at <= v_at or u.goal_changed_at > v_now);
      elsif v_type = 'share' then
        v_target := c ->> 'target';
        v_agreed := (c ->> 'agreed')::boolean;
        if v_target is null or v_target not in ('facility', 'careManager') or v_agreed is null then
          raise exception 'bad share';
        end if;
        v_at := hoho.changed_time(c, v_now, v_reg, v_agreed);
        insert into hoho.share_consents (user_id, target, agreed, changed_at)
        values (v_user, v_target, v_agreed, v_at)
        on conflict (user_id, target) do update
          set agreed = excluded.agreed, changed_at = excluded.changed_at
          where hoho.share_consents.changed_at < excluded.changed_at
             or hoho.share_consents.changed_at > v_now
             -- 同じ日時：見せないほう。見せるほうは、いまの記録を 知ったあとで 変えたと わかるときだけ
             or (hoho.share_consents.changed_at = excluded.changed_at
                 and (not excluded.agreed or (c ->> 'after')::timestamptz = excluded.changed_at));
      else
        raise exception 'unknown change';
      end if;
    exception
      when others then
        v_skipped := v_skipped + 1;
        v_skipped_indexes := v_skipped_indexes || to_jsonb(v_index - 1);
        v_skipped_types := v_skipped_types || jsonb_build_array(left(v_type, 20));
    end;
  end loop;

  update hoho.app_users u set last_received_at = v_now where u.id = v_user;
  return jsonb_build_object(
    'status', 'ok', 'received_at', v_now,
    'skipped', v_skipped, 'skippedIndexes', v_skipped_indexes, 'skippedTypes', v_skipped_types
  );
end;
$$;

-- ---------- 権限 ----------
-- create or replace は 前の 権限を 引きつぐが、Supabase は 新しい関数に anon・authenticated の EXECUTE を 自動で付けるので 付けなおす

revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_register_user(uuid, uuid, text, jsonb, jsonb, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.hoho_push_changes(text, jsonb) from public, anon, authenticated;

grant execute on function public.hoho_register_user(uuid, uuid, text, jsonb, jsonb, jsonb, timestamptz) to anon;
grant execute on function public.hoho_push_changes(text, jsonb) to anon;

commit;

notify pgrst, 'reload schema';
