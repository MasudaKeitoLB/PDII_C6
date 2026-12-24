-- 歩歩〜HoHo〜：監査指摘 H-04（ほかの人が わざと まちがえるだけで、本人や 管理者を 締め出せる）への 対応
--
-- これまでの問題
-- ・まちがいを 名前（管理者は アカウントID）だけで 数えていた。どこからでも 5回 まちがえれば、本人まで 1〜15分 入れなくなった。
-- ・同じ名前で 登録した人が、当てずっぽう 4回ごとに 自分のログインを はさむと 回数が 消え、いくらでも ためせた。
-- ・待たせる段階が 上がりつづけると、時間の計算が あふれて 例外になり、まちがいが 数えられなくなった。
--
-- この SQL で かえること：まちがいを 3つの 数え方で 数える
--   A 場所×アカウント：5回で 1分、そのあと 2倍ずつ（最大15分）。同じ場所からの 当てずっぽうを 止める
--   B 場所だけ：1時間に 20回で 5分、そのあと 2倍ずつ（最大15分）。1つの場所から 次々に ためすのを 止める
--   C アカウントだけ：1時間に 50回で 15分、そのあと 2倍ずつ（最大60分）。たくさんの場所からの 総当たりを 止める。
--     1つの場所からは A のために 1時間に 35回までしか ためせないので、1人では C を 起こせない。
--     C の間も、前に 入れたことのある 端末・場所から 正しく入れた 本人は 通す（締め出さない）
--
-- 送信元の 場所（IPアドレス）の 見つけ方 と、どのヘッダーを 信じるか
-- ・cf-connecting-ip だけを 第一に 使う。Supabase の 入口の Cloudflare が、つながってきた 相手の アドレスを 入れる。
--   Supabase の RPC で 試した 報告でも、本当の アドレスが 入っていた（https://github.com/orgs/supabase/discussions/34647 ）。
-- ・x-forwarded-for の「先頭」は 使わない。Cloudflare は うしろに 書き足すだけなので、先頭は 送り手が 自由に 書ける
--   （上の報告でも、うその値が 先頭に そのまま 残った。Supabase の 説明書の 例は 先頭を 使っているが、制限には 使えない）。
-- ・cf-connecting-ip が ないときだけ、x-forwarded-for の「いちばん うしろ」（すぐ手前の 中継が 書き足したもの）を 使う。
-- ・x-real-ip は、だれが 書いたかを 確かめられないので 使わない。
-- ・内側の アドレス（10.x など）と 読めない値は「わからない」とする。中継の アドレスを 1人の 送信元と まちがえて、
--   全員を まとめて 止めないため。「わからない」ときは B を 数えず、A は 前と同じ アカウントごとの 数え方に なる。
-- ・IPv6 は 1人が たくさんの アドレスを 使えるので、前半（/64）で まとめる。
-- ・アドレスは そのまま 残さない。サーバーの中だけの 値を まぜた ハッシュだけを 使う
--   （IPv4 は 数が 少なく、まぜずに ハッシュにすると 総当たりで もとに もどせるため）。
--
-- 残る 弱さ
-- ・cf-connecting-ip が 本番で どう 届くかは、手元では 確かめていない（本物の Supabase には つないでいない）。
-- ・Cloudflare を 通らずに つながる道が あれば、cf-connecting-ip も 書きかえられる。そのときも C が 総当たりを 止める。
-- ・たくさんの場所を 使える 相手が 続けて ねらうと、はじめての端末 かつ はじめての場所から 入る 本人は C の間 待たされる。
-- ・同じ Wi-Fi の中の人が わざと まちがえると、その Wi-Fi の人は A・B で 待たされる（ほかの場所からは 入れる）。
-- ・携帯電話会社などで 1つの アドレスを 大ぜいが 使うときは、その全員が 1つの場所に 見える。
--
-- かえないこと：引数・返事の形（wait と seconds）、合言葉の文字の 厳しい 照合、180日の 期限、
--   どれが 合わなかったかを 返さないこと、同じ組み合わせの人が いるときの 順番（20261224120000 の 版と 同じ）。
--
-- hoho.admin_login_attempts は 使わなくなる（表は 残す。管理者の まちがいも hoho.login_attempts で 数える）。
-- 20261225100000 の あとに 流す。前の SQL を 流しなおしたときは、この SQL からあとも 順番に もう一度 流す。
-- 何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- ---------- 表 ----------

-- 決まった時間の中の 回数だけを 数えるための、数えはじめの 日時
alter table hoho.login_attempts add column if not exists window_started_at timestamptz not null default now();

-- サーバーの中だけで 使う 値（IPアドレスの ハッシュに まぜる）。はじめに 1回だけ 作る
create table if not exists hoho.server_secrets (
  name text primary key,
  value text not null
);
insert into hoho.server_secrets (name, value)
values ('ip_salt', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

-- 前に 正しく 入れた場所（アカウント×場所の ハッシュだけ。180日 使わなければ 消す）
create table if not exists hoho.login_known_sources (
  key_hash text primary key check (char_length(key_hash) = 64),
  last_ok_at timestamptz not null default now()
);

alter table hoho.server_secrets enable row level security;
alter table hoho.login_known_sources enable row level security;

-- ---------- 補助の関数（schema hoho。ブラウザからは 呼べない） ----------

-- 送信元の 場所の ハッシュ。わからないときは null（どのヘッダーを 信じるかは、この ファイルの はじめに 書いた）
create or replace function hoho.client_ip_key()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_headers jsonb;
  v_text text;
  v_ip inet;
begin
  v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  v_text := btrim(coalesce(v_headers ->> 'cf-connecting-ip', ''));
  if v_text = '' then
    v_text := btrim(regexp_replace(coalesce(v_headers ->> 'x-forwarded-for', ''), '^.*,', ''));
  end if;
  if v_text = '' then
    return null;
  end if;

  -- IPv6 の 形で 書かれた IPv4（::ffff:1.2.3.4）は IPv4 に もどす
  v_ip := regexp_replace(host(v_text::inet), '^::ffff:', '')::inet;
  if v_ip <<= any (array[
    '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.168.0.0/16',
    '::/127', 'fc00::/7', 'fe80::/10'
  ]::inet[]) then
    return null;
  end if;
  if family(v_ip) = 6 then
    v_ip := network(set_masklen(v_ip, 64));
  end if;
  return hoho.sha256_hex('ip|' || (select s.value from hoho.server_secrets s where s.name = 'ip_salt') || '|' || v_ip::text);
exception
  when others then
    -- 形の おかしい ヘッダーで ログインを 止めない
    return null;
end;
$$;

-- あと 何秒 待つか（待たなくてよい・数えていないときは 0）
create or replace function hoho.login_wait(p_key text)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select ceil(extract(epoch from (a.locked_until - now())))::integer
      from hoho.login_attempts a
     where a.key_hash = p_key and a.locked_until > now()
  ), 0)
$$;

-- まちがいを 1回 数える。p_limit 回で p_first 待たせ、そのあと 2倍ずつ（最大 p_max）。
-- p_window を わたすと、その時間の中の 回数だけを 数える。p_key が null なら 何もしない。
-- 1つの文で 足すので、同時に たくさん 送られても 数えもれない
create or replace function hoho.login_failed(p_key text, p_limit integer, p_first interval, p_max interval, p_window interval default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_key is null then
    return;
  end if;
  insert into hoho.login_attempts as a (key_hash, fail_count, lock_level, locked_until, window_started_at, updated_at)
  values (p_key, 1, 0, null, now(), now())
  on conflict (key_hash) do update
    set fail_count = case when a.window_started_at + p_window <= now() then 1 else a.fail_count + 1 end,
        window_started_at = case when a.window_started_at + p_window <= now() then now() else a.window_started_at end,
        updated_at = now();
  update hoho.login_attempts a
     set fail_count = 0,
         lock_level = a.lock_level + 1,
         window_started_at = now(),
         -- 2倍にするのは 10段階まで（それより上は 時間の計算が あふれる）
         locked_until = now() + least(p_max, p_first * power(2, least(a.lock_level, 10)))
   where a.key_hash = p_key and a.fail_count >= p_limit;
end;
$$;

-- まちがいの 3つの 数え方（A・B・C）の 回数と 時間は、ここだけに 書く。p_account が null なら A・B だけを 数える
create or replace function hoho.count_login_failure(p_account_ip text, p_ip text, p_account text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform hoho.login_failed(p_account_ip, 5, interval '1 minute', interval '15 minutes');
  perform hoho.login_failed(p_ip, 20, interval '5 minutes', interval '15 minutes', interval '1 hour');
  perform hoho.login_failed(p_account, 50, interval '15 minutes', interval '60 minutes', interval '1 hour');
end;
$$;

-- 正しく入れたとき：この場所での まちがい（A）を 消し、その分だけ B からも 引く。
-- B を まるごと 消さないのは、自分のアカウントで 入るだけで ほかの人への 当てずっぽうの 回数を 消せないように するため
create or replace function hoho.forgive_login_failures(p_account_ip text, p_ip text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from hoho.login_attempts a where a.key_hash = p_account_ip returning a.fail_count into v_count;
  if v_count > 0 then
    update hoho.login_attempts a set fail_count = greatest(0, a.fail_count - v_count) where a.key_hash = p_ip;
  end if;
end;
$$;

-- 前に 正しく入れた場所の しるし。場所が わからないときは null
create or replace function hoho.known_source_key(p_kind text, p_account text, p_ip text)
returns text
language sql
immutable
set search_path = ''
as $$ select hoho.sha256_hex(p_kind || '|known|' || p_account || '|' || p_ip) $$;

create or replace function hoho.is_known_source(p_key text)
returns boolean
language sql
stable
set search_path = ''
as $$ select exists (select 1 from hoho.login_known_sources k where k.key_hash = p_key and k.last_ok_at > now() - interval '180 days') $$;

create or replace function hoho.remember_source(p_key text)
returns void
language sql
set search_path = ''
as $$
  insert into hoho.login_known_sources (key_hash, last_ok_at)
  select p_key, now() where p_key is not null
  on conflict (key_hash) do update set last_ok_at = now()
$$;

-- 古い記録を 片づける（表が ふくらみつづけないように。待たせている間の 記録は 残す）
create or replace function hoho.clean_login_records()
returns void
language sql
set search_path = ''
as $$
  delete from hoho.login_attempts
   where key_hash in (
     select a.key_hash
       from hoho.login_attempts a
      where a.updated_at < now() - interval '1 day'
        and (a.locked_until is null or a.locked_until < now())
        for update skip locked
   );
  delete from hoho.login_known_sources where last_ok_at < now() - interval '180 days';
$$;

-- ---------- 利用者の ログイン（20261224120000 の 版を 置きかえる） ----------

-- 名前・誕生日・文字が すべて合う人だけ（文字を決めた人は 文字も いる）。どれが合わなかったかは 返さない。
-- まちがいの 数え方は この ファイルの はじめに 書いた。いない人でも 同じ動き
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
  v_name text;
  v_ip text;
  v_key_account_ip text;
  v_key_ip text;
  v_key_account text;
  v_wait integer;
  v_user uuid;
  v_hash text;
begin
  if p_name is null or char_length(p_name) > 100 or p_birthday is null or p_device_id is null
     or p_token is null or char_length(p_token) not between 32 and 128
     or (p_letter is not null and p_letter !~ '^[A-Z]$') then
    return jsonb_build_object('status', 'no');
  end if;
  v_hash := hoho.sha256_hex(p_token);
  v_name := hoho.name_key(p_name);
  v_ip := hoho.client_ip_key();
  v_key_account_ip := hoho.sha256_hex('user|account_ip|' || v_name || '|' || coalesce(v_ip, 'unknown'));
  v_key_ip := hoho.sha256_hex('user|ip|' || v_ip);
  v_key_account := hoho.sha256_hex('user|account|' || v_name);

  perform hoho.clean_login_records();
  -- 同じ場所から 同じ名前へ 同時に たくさん 送られても、1つずつ 順番に 数える
  perform pg_advisory_xact_lock(hashtextextended(v_key_account_ip, 0));

  v_wait := greatest(hoho.login_wait(v_key_account_ip), hoho.login_wait(v_key_ip));
  if v_wait > 0 then
    return jsonb_build_object('status', 'wait', 'seconds', v_wait);
  end if;

  select u.id into v_user
    from hoho.app_users u
   where u.name_key = v_name
     and u.birthday = p_birthday
     and (u.letter is null or u.letter = p_letter)
   -- 同じ組み合わせの人が 何人もいるときは、いちばん先に サーバーに 作られた人（あとから 同じ名前で 登録して 乗っとれないように）
   order by u.created_at asc, u.id
   limit 1;

  -- C で 待たせている間：前に 入れたことのある 端末か 場所からの 本人だけを 通す。
  -- 合っていても いなくても 同じように 数えて 同じ返事をする（待っている間に 当たったかどうかを 知らせない）
  v_wait := hoho.login_wait(v_key_account);
  if v_wait > 0 and (
    v_user is null
    or not (
      exists (select 1 from hoho.user_tokens k where k.user_id = v_user and k.device_id = p_device_id)
      or hoho.is_known_source(hoho.known_source_key('user', v_user::text, v_ip))
    )
  ) then
    perform hoho.count_login_failure(v_key_account_ip, v_key_ip, null);
    return jsonb_build_object('status', 'wait', 'seconds', v_wait);
  end if;

  if v_user is null then
    perform hoho.count_login_failure(v_key_account_ip, v_key_ip, v_key_account);
    return jsonb_build_object('status', 'no');
  end if;

  -- 同じ名前の人が ほかにも いるときは 回数を 消さない
  -- （同じ名前で 登録した人が、自分のログインを はさんで 回数を 消しながら ためすのを 防ぐ）
  if not exists (select 1 from hoho.app_users o where o.name_key = v_name and o.id <> v_user) then
    perform hoho.forgive_login_failures(v_key_account_ip, v_key_ip);
  end if;

  insert into hoho.user_tokens (token_hash, user_id, device_id)
  values (v_hash, v_user, p_device_id)
  on conflict (token_hash) do update
    -- C-03：同じ合言葉を 入れなおしたときも 期限を のばす（新しい合言葉には 表の 既定値が 入る）
    set revoked_at = null, last_used_at = now(), expires_at = now() + interval '180 days'
    where hoho.user_tokens.user_id = excluded.user_id;
  if not exists (select 1 from hoho.user_tokens k where k.token_hash = v_hash and k.user_id = v_user) then
    return jsonb_build_object('status', 'no');
  end if;

  perform hoho.remember_source(hoho.known_source_key('user', v_user::text, v_ip));
  return jsonb_build_object('status', 'ok', 'user', hoho.user_payload(v_user, p_device_id));
end;
$$;

-- ---------- 管理者の ログイン（20261211160000 の 版を 置きかえる） ----------

-- 管理者ログイン（M-15・N-13）：どちらが合わなかったかは 返さない。まちがいの 数え方は 利用者と 同じ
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
    return jsonb_build_object('status', 'wait', 'seconds', v_wait);
  end if;
  -- C で 待たせている間は、前に 入れたことのある 場所だけ ためせる
  v_wait := hoho.login_wait(v_key_account);
  if v_wait > 0 and not hoho.is_known_source(v_key_known) then
    perform hoho.count_login_failure(v_key_account_ip, v_key_ip, null);
    return jsonb_build_object('status', 'wait', 'seconds', v_wait);
  end if;

  select * into v_account from hoho.admin_accounts a where a.id = v_id and a.active = true;
  if not found or extensions.crypt(p_password, v_account.password_hash) is distinct from v_account.password_hash then
    perform hoho.count_login_failure(v_key_account_ip, v_key_ip, v_key_account);
    return jsonb_build_object('status', 'no');
  end if;

  perform hoho.forgive_login_failures(v_key_account_ip, v_key_ip);
  perform hoho.remember_source(v_key_known);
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

-- ---------- 権限 ----------

revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_login_user(text, date, text, uuid, text) from public, anon, authenticated;
revoke all on function public.hoho_admin_login(text, text) from public, anon, authenticated;

grant execute on function public.hoho_login_user(text, date, text, uuid, text) to anon;
grant execute on function public.hoho_admin_login(text, text) to anon;

commit;

notify pgrst, 'reload schema';
