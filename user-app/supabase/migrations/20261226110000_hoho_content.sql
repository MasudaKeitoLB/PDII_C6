-- 歩歩〜HoHo〜 サブMVP S-10・S-11・S-14：運営者が おだい・広告・特典を 登録し、利用者が 特典と 交換する
--
-- この SQL で 足すもの
-- ・管理者の 役割に operator（運営者）を 足す。運営者は 登録だけが できて、利用者の 記録は 見られない
--   （hoho.admin_can_see は 施設スタッフと ケアマネージャー だけを 通す。ここでは 変えない）
-- ・hoho.contents：登録した 中身。下書き（draft）と 利用者に 出ている 中身（live）を 分けて 持つ。
--   直しても、もう一度 公開するまで 利用者に 出ている 中身は 変わらない
-- ・hoho.coupon_redemptions：特典の 交換。1つの 特典は 1人 1回
--
-- 特典の 数を こえない 守り（同時に 交換しても）
-- ・数え上げは「数が 残っているときだけ 1 ふやす」1つの update で する（同じ 行の 更新は 順番に なる）
-- ・表の 制約（redeemed_count <= stock）でも 止める。1人 1回は 主キーで 止める
-- ・ポイントは 利用者の 行を 押さえてから 確かめる（同じ人が 2台で 同時に 交換しても 順番に なる）
--
-- 20261211160000_hoho_admin.sql・20261224120000_hoho_auth_hardening.sql の あとに 流す。
-- 何度 流しても 同じ 結果に なる。1つの begin〜commit なので、途中で 失敗したら 何も 入らない。
--
-- 運営者の アカウントは SQL Editor から 作る（パスワードを ファイルや チャットに 残さない）：
--   select hoho.upsert_operator_account('<ID>', '<12文字以上の パスワード>', '<名前>');

begin;

-- ---------- 役割 ----------

alter table hoho.admin_accounts drop constraint if exists admin_accounts_role_check;
alter table hoho.admin_accounts add constraint admin_accounts_role_check check (role in ('staff', 'careManager', 'operator'));

-- ---------- 表 ----------

create table if not exists hoho.contents (
  id uuid primary key,
  kind text not null check (kind in ('quest', 'ad', 'coupon')),
  -- 下書き。直すたびに rev が 1 ふえる
  draft jsonb not null check (jsonb_typeof(draft) = 'object'),
  rev integer not null default 1 check (rev >= 1),
  -- 利用者に 出ている 中身。まだ 公開していなければ null
  live jsonb check (live is null or jsonb_typeof(live) = 'object'),
  live_rev integer,
  stopped_at timestamptz,
  -- 特典の 数（null は 限りなし）と、交換された 数
  stock integer check (stock >= 0),
  redeemed_count integer not null default 0 check (redeemed_count >= 0),
  created_by text,
  created_at timestamptz not null default now(),
  updated_by text,
  updated_at timestamptz not null default now(),
  published_by text,
  published_at timestamptz,
  constraint contents_stock_kept check (stock is null or redeemed_count <= stock)
);
create index if not exists contents_live_idx on hoho.contents (kind) where live is not null and stopped_at is null;

create table if not exists hoho.coupon_redemptions (
  coupon_id uuid not null references hoho.contents (id),
  user_id uuid not null references hoho.app_users (id) on delete cascade,
  -- お店で 見せる 番号
  code text not null check (code ~ '^[0-9]{4}$'),
  cost integer not null check (cost > 0),
  -- 交換したときの 中身。あとで 運営者が 直しても、交換した人の 特典は 変わらない
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  redeemed_at timestamptz not null default now(),
  used_at timestamptz,
  primary key (coupon_id, user_id)
);
create index if not exists coupon_redemptions_user_idx on hoho.coupon_redemptions (user_id, redeemed_at desc);

alter table hoho.contents enable row level security;
alter table hoho.coupon_redemptions enable row level security;

-- ---------- 補助の関数（schema hoho。ブラウザからは 呼べない） ----------

-- 運営者の アカウントを 作る・更新する（SQL Editor から）。施設スタッフ・ケアマネージャーの ID は 運営者に 変えない
create or replace function hoho.upsert_operator_account(p_id text, p_password text, p_name text, p_active boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id text := btrim(normalize(coalesce(p_id, ''), NFKC));
begin
  if char_length(v_id) not between 1 and 64 then
    raise exception 'invalid admin id';
  end if;
  if p_password is null or char_length(btrim(p_password)) < 12 then
    raise exception 'password must be at least 12 characters';
  end if;
  if exists (select 1 from hoho.admin_accounts a where a.id = v_id and a.role <> 'operator') then
    raise exception 'this id belongs to another role';
  end if;
  insert into hoho.admin_accounts (id, password_hash, name, role, organization, facility_id, active)
  values (v_id, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), btrim(p_name), 'operator', '歩歩の 運営', '-', coalesce(p_active, true))
  on conflict (id) do update
    set password_hash = excluded.password_hash, name = excluded.name, active = excluded.active;
end;
$$;

-- 監査ログの 仕組み（20261225130000）が 入っていれば 残す。入っていなければ 何も しない
create or replace function hoho.content_audit(p_admin text, p_action text, p_target uuid, p_meta jsonb)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if to_regprocedure('hoho.write_admin_audit(text, text, uuid, jsonb)') is not null then
    execute 'select hoho.write_admin_audit($1, $2, $3, $4)' using p_admin, p_action, p_target, p_meta;
  end if;
end;
$$;

-- 文字の 項目を 読む。長さが 合わない・見えない 文字や 向きを 変える 文字が 入っているときは 例外
create or replace function hoho.clean_text(p jsonb, p_key text, p_min integer, p_max integer, p_lines boolean default false)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text;
begin
  if coalesce(jsonb_typeof(p -> p_key), 'null') not in ('string', 'null') then
    raise exception 'bad %', p_key;
  end if;
  v := btrim(coalesce(p ->> p_key, ''), E' \n\t　');
  if char_length(v) not between p_min and p_max
     or v ~ '[\u0001-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]'
     or (not p_lines and v ~ '\n') then
    raise exception 'bad %', p_key;
  end if;
  return v;
end;
$$;

-- 整数の 項目を 読む。範囲の外・小数・文字は 例外。p_optional のときだけ null を 通す
create or replace function hoho.clean_int(p jsonb, p_key text, p_min integer, p_max integer, p_optional boolean default false)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if coalesce(jsonb_typeof(p -> p_key), 'null') = 'null' then
    if p_optional then
      return null;
    end if;
    raise exception 'bad %', p_key;
  end if;
  if jsonb_typeof(p -> p_key) <> 'number' then
    raise exception 'bad %', p_key;
  end if;
  v := (p ->> p_key)::numeric;
  if v <> trunc(v) or v not between p_min and p_max then
    raise exception 'bad %', p_key;
  end if;
  return v::integer;
end;
$$;

create or replace function hoho.clean_date(p jsonb, p_key text)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v date;
begin
  if coalesce(jsonb_typeof(p -> p_key), 'null') = 'null' then
    return null;
  end if;
  if jsonb_typeof(p -> p_key) <> 'string' or (p ->> p_key) !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'bad %', p_key;
  end if;
  v := (p ->> p_key)::date;
  if v not between date '2026-01-01' and date '2099-12-31' then
    raise exception 'bad %', p_key;
  end if;
  return v;
end;
$$;

-- 登録する 中身を 確かめて、決まった 項目だけに そろえる。だめなら null。
-- 画面側の src/lib/content.ts（checkContent）と 同じ 決まり。片方を 変えたら もう片方も 変える
create or replace function hoho.clean_content(p_kind text, p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb;
  v_from date;
  v_to date;
  v_url text;
  v_mark text;
  v_item text;
begin
  if p is null or jsonb_typeof(p) <> 'object' or pg_column_size(p) > 8192 then
    return null;
  end if;
  v_from := hoho.clean_date(p, 'startsOn');
  v_to := hoho.clean_date(p, 'endsOn');
  if v_from > v_to then
    return null;
  end if;
  if coalesce(jsonb_typeof(p -> 'sample'), 'null') <> 'boolean' then
    return null;
  end if;
  v := jsonb_build_object(
    'title', hoho.clean_text(p, 'title', 1, 30),
    'text', hoho.clean_text(p, 'text', 1, 120, true),
    'startsOn', to_char(v_from, 'YYYY-MM-DD'),
    'endsOn', to_char(v_to, 'YYYY-MM-DD'),
    -- 本物の お店・催しでは ない「見本」の しるし
    'sample', p -> 'sample'
  );

  if p_kind in ('ad', 'coupon') then
    v_mark := p ->> 'mark';
    if v_mark is null or v_mark not in ('shop', 'tea', 'flower', 'food', 'book') then
      return null;
    end if;
    v := v || jsonb_build_object('shop', hoho.clean_text(p, 'shop', 1, 20), 'mark', v_mark);
  end if;

  if p_kind = 'ad' then
    -- 外への リンクは https だけ。名前の 所に「@」や 記号を 入れて 行き先を ごまかせないように、形を しぼる
    v_url := hoho.clean_text(p, 'url', 0, 300);
    if v_url <> '' and v_url !~ '^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9](:[0-9]{1,5})?([/?#][A-Za-z0-9._~:/?#@!$&''()*+,;=%-]*)?$' then
      return null;
    end if;
    return v || jsonb_build_object('url', nullif(v_url, ''));
  elsif p_kind = 'coupon' then
    return v || jsonb_build_object(
      'how', hoho.clean_text(p, 'how', 0, 60, true),
      'cost', hoho.clean_int(p, 'cost', 1, 100000),
      'stock', hoho.clean_int(p, 'stock', 1, 100000, true)
    );
  elsif p_kind = 'quest' then
    -- おだいは 期間を 区切って 出す（S-02）。目標は「合わせて 何歩」か「何日 歩く」
    if v_from is null or v_to is null then
      return null;
    end if;
    v := v || jsonb_build_object('points', hoho.clean_int(p, 'points', 0, 300));
    if p ->> 'goal' = 'steps' then
      v := v || jsonb_build_object('goal', 'steps', 'count', hoho.clean_int(p, 'count', 100, 1000000));
    elsif p ->> 'goal' = 'days' then
      -- 期間より 長い 日数は 達成できない
      v := v || jsonb_build_object('goal', 'days', 'count', hoho.clean_int(p, 'count', 1, least(366, v_to - v_from + 1)));
    else
      return null;
    end if;
    -- ごほうびの もの（S-14 の アイテム）。絵は アプリの 中の 表（src/data/items.ts）に あるので、id で えらぶ
    v_item := nullif(hoho.clean_text(p, 'item', 0, 40), '');
    if v_item !~ '^[a-z0-9-]+$' or ((v ->> 'points')::integer = 0 and v_item is null) then
      return null;
    end if;
    return v || jsonb_build_object('item', v_item);
  end if;
  return null;
exception
  when others then
    return null;
end;
$$;

create or replace function hoho.today_jst()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Tokyo')::date $$;

-- いま 利用者に 出してよいか（公開ずみ・止めていない・期間の 中）
create or replace function hoho.content_is_live(c hoho.contents)
returns boolean
language sql
stable
set search_path = ''
as $$
  select c.live is not null
     and c.stopped_at is null
     and coalesce((c.live ->> 'startsOn')::date <= hoho.today_jst(), true)
     and coalesce((c.live ->> 'endsOn')::date >= hoho.today_jst(), true)
$$;

-- 利用者の アプリに 渡すか。おわった おだいも、達成した人が ごほうびを 受け取れる 90日の 間は 渡す
-- （アプリの src/lib/quests.ts の CLAIM_DAYS、src/lib/content.ts の forUsers と 同じ）
create or replace function hoho.content_for_users(c hoho.contents)
returns boolean
language sql
stable
set search_path = ''
as $$
  select hoho.content_is_live(c)
      or (c.kind = 'quest' and c.live is not null and c.stopped_at is null
          and coalesce((c.live ->> 'endsOn')::date between hoho.today_jst() - 90 and hoho.today_jst() - 1, false))
$$;

-- 特典に 使える ポイント（サーバーが 知っている分だけ）。
-- いま サーバーが 知っているのは「敵を たおして たまった 合計」と「特典に 使った分」だけ。
-- ガチャで 使った分と おだいなどで もらった分は まだ 端末の 中に しか ない。
-- 遊びの 記録が サーバーに 入ったら、この 関数だけを 定義しなおす
create or replace function hoho.coupon_points(p_user uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select greatest(0,
    coalesce((select g.points from hoho.game_records g where g.user_id = p_user), 0)::bigint
    - coalesce((select sum(r.cost) from hoho.coupon_redemptions r where r.user_id = p_user), 0)::bigint
  )
$$;

create or replace function hoho.redemption_json(r hoho.coupon_redemptions)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('id', r.coupon_id, 'code', r.code, 'cost', r.cost, 'body', r.body, 'redeemedAt', r.redeemed_at, 'usedAt', r.used_at)
$$;

-- 運営者に 見せる 1件。特典は 交換された 数だけ（だれが 交換したかは 出さない）
create or replace function hoho.content_admin_json(c hoho.contents)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id, 'kind', c.kind, 'draft', c.draft, 'rev', c.rev, 'live', c.live, 'liveRev', c.live_rev,
    'stoppedAt', c.stopped_at, 'updatedAt', c.updated_at, 'publishedAt', c.published_at,
    'redeemed', c.redeemed_count,
    'used', (select count(*) from hoho.coupon_redemptions r where r.coupon_id = c.id and r.used_at is not null)
  )
$$;

-- ---------- 利用者の アプリから 呼ぶ関数 ----------

-- いま 出ている おだい・広告・特典と、自分が 交換した 特典。
-- 下書き・公開前・止めたもの・期間の 外の ものは 返さない。残りの 数も 返さない（あおらない。おわったか どうかだけ）
create or replace function public.hoho_content_live(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
begin
  select o.o_user into v_user from hoho.token_owner(p_token) o;
  if v_user is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'contents', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id, 'kind', c.kind, 'body', c.live - 'stock',
               'limited', c.stock is not null,
               'soldOut', c.stock is not null and c.redeemed_count >= c.stock
             ) order by c.published_at, c.id), '[]'::jsonb)
        from hoho.contents c
       where hoho.content_for_users(c)
    ),
    'mine', (
      select coalesce(jsonb_agg(hoho.redemption_json(r) order by r.redeemed_at desc), '[]'::jsonb)
        from hoho.coupon_redemptions r
       where r.user_id = v_user
    )
  );
end;
$$;

-- 特典と 交換する。p_cost は 本人が 画面で 見た ポイント（ちがっていたら 交換しない）。
-- すでに 交換した 特典なら、前の 交換を そのまま 返す（通信が 切れて もう一度 押しても 二重に ならない）
create or replace function public.hoho_coupon_redeem(p_token text, p_coupon uuid, p_cost integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_row hoho.coupon_redemptions%rowtype;
  v_content hoho.contents%rowtype;
begin
  select o.o_user into v_user from hoho.token_owner(p_token) o;
  if v_user is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_coupon is null or p_cost is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- 同じ人の 交換は 1つずつ（2台で 同時に 押しても ポイントを 二重に 使えない）
  perform 1 from hoho.app_users u where u.id = v_user for update;

  select * into v_row from hoho.coupon_redemptions r where r.coupon_id = p_coupon and r.user_id = v_user;
  if found then
    return jsonb_build_object('status', 'ok', 'redemption', hoho.redemption_json(v_row));
  end if;

  select * into v_content from hoho.contents c where c.id = p_coupon and c.kind = 'coupon' and hoho.content_is_live(c);
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  if (v_content.live ->> 'cost')::integer <> p_cost then
    return jsonb_build_object('status', 'changed');
  end if;
  if hoho.coupon_points(v_user) < p_cost then
    return jsonb_build_object('status', 'short');
  end if;

  -- 数が 残っているときだけ 1 ふやす。待っている 間に 止められた・直された ときも ここで 外れる
  update hoho.contents c
     set redeemed_count = c.redeemed_count + 1
   where c.id = p_coupon
     and hoho.content_is_live(c)
     and (c.live ->> 'cost')::integer = p_cost
     and (c.stock is null or c.redeemed_count < c.stock)
  returning * into v_content;
  if not found then
    return jsonb_build_object('status', 'sold_out');
  end if;

  insert into hoho.coupon_redemptions (coupon_id, user_id, code, cost, body)
  values (p_coupon, v_user, lpad(floor(random() * 10000)::integer::text, 4, '0'), p_cost, v_content.live - 'stock')
  returning * into v_row;
  return jsonb_build_object('status', 'ok', 'redemption', hoho.redemption_json(v_row));
end;
$$;

-- お店で 使った。2回目からは はじめに 使った 日時を 返す（もう一度は 使えない）。使える日を すぎたら 使えない
create or replace function public.hoho_coupon_use(p_token text, p_coupon uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_row hoho.coupon_redemptions%rowtype;
begin
  select o.o_user into v_user from hoho.token_owner(p_token) o;
  if v_user is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  select * into v_row from hoho.coupon_redemptions r where r.coupon_id = p_coupon and r.user_id = v_user for update;
  if not found then
    return jsonb_build_object('status', 'gone');
  end if;
  if v_row.used_at is null then
    if coalesce((v_row.body ->> 'endsOn')::date < hoho.today_jst(), false) then
      return jsonb_build_object('status', 'expired');
    end if;
    update hoho.coupon_redemptions r set used_at = now() where r.coupon_id = p_coupon and r.user_id = v_user returning * into v_row;
    return jsonb_build_object('status', 'ok', 'redemption', hoho.redemption_json(v_row));
  end if;
  return jsonb_build_object('status', 'used', 'redemption', hoho.redemption_json(v_row));
end;
$$;

-- ---------- 運営者の 画面から 呼ぶ関数（どれも はじめに 役割を 確かめる） ----------

-- 運営者なら 'ok'。それ以外は 'invalid_token' か 'forbidden'
create or replace function hoho.operator_check(p_token text, out o_status text, out o_admin text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_account hoho.admin_accounts%rowtype;
begin
  v_account := hoho.admin_session_account(p_token);
  if v_account.id is null then
    o_status := 'invalid_token';
  elsif v_account.role <> 'operator' then
    o_status := 'forbidden';
  else
    o_status := 'ok';
    o_admin := v_account.id;
  end if;
end;
$$;

create or replace function public.hoho_content_admin_list(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
begin
  select * into v from hoho.operator_check(p_token);
  if v.o_status <> 'ok' then
    return jsonb_build_object('status', v.o_status);
  end if;
  return jsonb_build_object('status', 'ok', 'items', (
    select coalesce(jsonb_agg(hoho.content_admin_json(c) order by c.updated_at desc, c.id), '[]'::jsonb) from hoho.contents c
  ));
end;
$$;

-- 下書きに 残す。p_rev は 開いたときの 番号（はじめて なら 0）。ほかの人が 先に 直していたら 'changed'。
-- 利用者に 出ている 中身は ここでは 変わらない
create or replace function public.hoho_content_admin_save(p_token text, p_id uuid, p_kind text, p_body jsonb, p_rev integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_body jsonb;
  c hoho.contents%rowtype;
begin
  select * into v from hoho.operator_check(p_token);
  if v.o_status <> 'ok' then
    return jsonb_build_object('status', v.o_status);
  end if;
  v_body := hoho.clean_content(p_kind, p_body);
  if p_id is null or p_rev is null or v_body is null then
    return jsonb_build_object('status', 'invalid');
  end if;

  if p_rev = 0 then
    if (select count(*) from hoho.contents) >= 1000 then
      return jsonb_build_object('status', 'too_many');
    end if;
    insert into hoho.contents (id, kind, draft, created_by, updated_by)
    values (p_id, p_kind, v_body, v.o_admin, v.o_admin)
    on conflict (id) do nothing
    returning * into c;
    if not found then
      -- 通信が 切れて もう一度 送ったとき：同じ 中身なら 残せている
      select * into c from hoho.contents x where x.id = p_id and x.kind = p_kind and x.rev = 1 and x.draft = v_body;
      if not found then
        return jsonb_build_object('status', 'changed');
      end if;
    end if;
  else
    update hoho.contents x
       set draft = v_body, rev = x.rev + 1, updated_by = v.o_admin, updated_at = now()
     where x.id = p_id and x.kind = p_kind and x.rev = p_rev
    returning * into c;
    if not found then
      select * into c from hoho.contents x where x.id = p_id and x.kind = p_kind and x.rev = p_rev + 1 and x.draft = v_body;
      if not found then
        return jsonb_build_object('status', 'changed');
      end if;
    end if;
  end if;
  return jsonb_build_object('status', 'ok', 'item', hoho.content_admin_json(c));
end;
$$;

-- 公開する。p_rev は 確かめた 下書きの 番号。確かめたあとに 変わっていたら 'changed'（見ていない 中身を 公開しない）
create or replace function public.hoho_content_admin_publish(p_token text, p_id uuid, p_rev integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  c hoho.contents%rowtype;
begin
  select * into v from hoho.operator_check(p_token);
  if v.o_status <> 'ok' then
    return jsonb_build_object('status', v.o_status);
  end if;
  select * into c from hoho.contents x where x.id = p_id for update;
  if not found or p_rev is null or c.rev <> p_rev then
    return jsonb_build_object('status', 'changed');
  end if;
  if hoho.clean_content(c.kind, c.draft) is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  if coalesce((c.draft ->> 'endsOn')::date < hoho.today_jst(), false) then
    return jsonb_build_object('status', 'over');
  end if;
  update hoho.contents x
     set live = x.draft,
         live_rev = x.rev,
         stopped_at = null,
         -- もう 交換された 数より 少なくは できない（少なく したときは そこで おわり）
         stock = case when (x.draft ->> 'stock') is null then null else greatest((x.draft ->> 'stock')::integer, x.redeemed_count) end,
         published_by = v.o_admin,
         published_at = now()
   where x.id = p_id
  returning * into c;
  perform hoho.content_audit(v.o_admin, 'content_publish', null, jsonb_build_object('content', c.id, 'kind', c.kind, 'rev', c.rev));
  return jsonb_build_object('status', 'ok', 'item', hoho.content_admin_json(c));
end;
$$;

-- 止める。利用者の 画面から すぐに 消える。交換ずみの 特典は そのまま 使える
create or replace function public.hoho_content_admin_stop(p_token text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  c hoho.contents%rowtype;
begin
  select * into v from hoho.operator_check(p_token);
  if v.o_status <> 'ok' then
    return jsonb_build_object('status', v.o_status);
  end if;
  update hoho.contents x set stopped_at = coalesce(x.stopped_at, now()) where x.id = p_id and x.live is not null returning * into c;
  if not found then
    return jsonb_build_object('status', 'changed');
  end if;
  perform hoho.content_audit(v.o_admin, 'content_stop', null, jsonb_build_object('content', c.id, 'kind', c.kind));
  return jsonb_build_object('status', 'ok', 'item', hoho.content_admin_json(c));
end;
$$;

-- ---------- 権限（最後にまとめて） ----------

revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_content_live(text) from public, anon, authenticated;
revoke all on function public.hoho_coupon_redeem(text, uuid, integer) from public, anon, authenticated;
revoke all on function public.hoho_coupon_use(text, uuid) from public, anon, authenticated;
revoke all on function public.hoho_content_admin_list(text) from public, anon, authenticated;
revoke all on function public.hoho_content_admin_save(text, uuid, text, jsonb, integer) from public, anon, authenticated;
revoke all on function public.hoho_content_admin_publish(text, uuid, integer) from public, anon, authenticated;
revoke all on function public.hoho_content_admin_stop(text, uuid) from public, anon, authenticated;

grant execute on function public.hoho_content_live(text) to anon;
grant execute on function public.hoho_coupon_redeem(text, uuid, integer) to anon;
grant execute on function public.hoho_coupon_use(text, uuid) to anon;
grant execute on function public.hoho_content_admin_list(text) to anon;
grant execute on function public.hoho_content_admin_save(text, uuid, text, jsonb, integer) to anon;
grant execute on function public.hoho_content_admin_publish(text, uuid, integer) to anon;
grant execute on function public.hoho_content_admin_stop(text, uuid) to anon;

commit;

notify pgrst, 'reload schema';
