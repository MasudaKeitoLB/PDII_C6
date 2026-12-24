-- 歩歩〜HoHo〜：外部監査の C-03（ログアウトしても 合言葉が 使えつづける）への サーバー側の 対応
--
-- この SQL で かえること
-- ・端末の合言葉（hoho.user_tokens）に 期限を つける。さいごに 使ってから 180日 たったものは 使えない。
--   使うたびに 180日 のびるので、ふだん 使っている人は 入りなおさなくてよい（M-02）。
--   すでにある合言葉には、この SQL を 流した日から 180日の 期限を 入れる。
--
-- かえないこと
-- ・C-01（文字なしで 入れる）は 端末の中の 照合（store.ts）だけの 問題で、hoho_login_user は はじめから 断っている。照合は かえない。
-- ・C-02（だれでも 登録できる）は 招待コードで ふせぐ。同じ人が いるかを 登録の返事で 知らせると、
--   合言葉の文字を 待たされずに 当てられるようになるので、重なりの 知らせは 入れない。
--
-- 20261204120000_hoho_user_sync.sql・20261211160000_hoho_admin.sql・20261218100000_hoho_goal_sync.sql の あとに 流す。
-- 20261204120000 を あとから 流しなおすと 期限を 見なくなるので、そのときは この SQL も もう一度 流す。
-- 関数は 前の定義を そのまま写し、かえた所だけに コメントを 付けた（属性：security definer・search_path 空 は そのまま）。
-- 何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- ---------- 表 ----------

alter table hoho.user_tokens add column if not exists expires_at timestamptz;

-- すでにある合言葉にも 期限を 入れる（もう一度 流しても 入れなおさない）
update hoho.user_tokens t
   set expires_at = now() + interval '180 days'
 where t.expires_at is null;

alter table hoho.user_tokens alter column expires_at set default now() + interval '180 days';
alter table hoho.user_tokens alter column expires_at set not null;

-- ---------- 補助の関数 ----------

-- トークンから 本人と端末を引く（失効していない・期限が すぎていないものだけ）。引数で渡された利用者IDは 信じない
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
       set last_used_at = now(),
           -- C-03：使うたびに 180日 のばす
           expires_at = now() + interval '180 days'
     where t.token_hash = hoho.sha256_hex(p_token)
       and t.revoked_at is null
       -- C-03：180日 使っていない合言葉は 使えない（入りなおすと 新しい合言葉に なる）
       and t.expires_at > now()
    returning t.user_id, t.device_id;
end;
$$;

-- ---------- ブラウザから 呼ぶ関数 ----------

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
    -- C-03：同じ合言葉を 入れなおしたときも 期限を のばす（新しい合言葉には 表の 既定値が 入る）
    set revoked_at = null, last_used_at = now(), expires_at = now() + interval '180 days'
    where hoho.user_tokens.user_id = excluded.user_id;
  if not exists (select 1 from hoho.user_tokens k where k.token_hash = v_hash and k.user_id = v_user) then
    return jsonb_build_object('status', 'no');
  end if;

  return jsonb_build_object('status', 'ok', 'user', hoho.user_payload(v_user, p_device_id));
end;
$$;

-- ---------- 権限（前と同じ。create or replace でも 残るが、念のため 付けなおす） ----------

revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_login_user(text, date, text, uuid, text) from public, anon, authenticated;

grant execute on function public.hoho_login_user(text, date, text, uuid, text) to anon;

commit;

notify pgrst, 'reload schema';
