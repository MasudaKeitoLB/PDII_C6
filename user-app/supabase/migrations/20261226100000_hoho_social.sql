-- 歩歩〜HoHo〜 サブMVP：ともだち（S-03）・いっしょに歩く会（S-04）・ありがとう（S-05）
--
-- 守ること（使うのは 高齢の人で、相手は 知らない人かもしれない）
-- ・相手に 渡すのは、呼び名・レベル・着がえ・ありがとうの種類と日時 だけ。本名・誕生日・歩数・体の情報・施設・
--   利用者ID・使った時刻は 返さない。相手を 指すための しるし（ref）は、見る人ごとに ちがう 乱数に する
--   （2人で 見せ合っても、同じ人だと 分からない。ほかの人の しるしを 使っても 何も できない）。
-- ・ともだち番号は 9けた（8けたの乱数＋1けたの たしかめ番号）。打ちまちがいは 端末の中だけで 分かる。
--   サーバーは「いない」「受けない設定」「ことわられた」「届いた」の どれでも 同じ 返事を 返す。
--   回数の 制限も、当たりと はずれを 分けずに 数える（はずれだけ 数えると、制限に かかるかどうかで 当たりが 分かる）。
-- ・ことわる・やめる・受け取らない は 相手に 知らせない。やめた相手の 一覧には、その時の すがたの まま 残る
--   （しばらく 使っていない人と 見分けが つかない）。
-- ・自由な文章は 受けとらない。ありがとう・会の名前・知らせる理由は 決まった ことばだけ。
-- ・会の 合計は、歩いた人が 3人 そろった分だけを まとめて 足す（2人だと 合計から 相手の歩数が 分かるため）。
--   1人ずつの歩数・順位は 返さない。会に 入った 次の日から、ぬける 前の日までの 歩数だけを 使う。
--
-- 20261204120000・20261211160000・20261224120000 の あとに 流す。
-- 前の版の 表と 関数は かえない。何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- ---------- 決まりの 数（案）。かえるときは ここと src/lib/socialRules.ts の 両方（同じかは テストで 確かめる） ----------

create or replace function hoho.social_rule(p text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p
    when 'friendsMax' then 50
    when 'requestsPerDay' then 10
    when 'requestsWaitingMax' then 20
    when 'requestDays' then 14
    when 'declineDays' then 30
    when 'renewPerDay' then 5
    when 'thanksPerDay' then 10
    when 'thanksPerPerson' then 3
    when 'thanksClubPerDay' then 1
    when 'thanksKeepDays' then 90
    when 'thanksShow' then 30
    when 'reportsPerDay' then 10
    when 'clubPeopleMax' then 20
    when 'clubPeopleMin' then 3
    when 'clubRoundSteps' then 1000
    when 'clubLookupPerDay' then 20
    when 'clubJoinPerDay' then 5
    when 'clubCreatePerDay' then 3
    when 'clubListMax' then 10
  end
$$;

-- ---------- 表 ----------

-- みんなの 機能を 使いはじめた人だけに できる。番号は 本人が「作る」を 選んだときに 入る
create table if not exists hoho.social_profiles (
  user_id uuid primary key references hoho.app_users (id) on delete cascade,
  friend_code text unique check (friend_code ~ '^[0-9]{9}$'),
  -- ともだちの 申しこみを 受けるか
  accepts boolean not null default true,
  look jsonb not null default '{"hat": null, "cloth": null, "tool": null}'::jsonb check (jsonb_typeof(look) = 'object'),
  created_at timestamptz not null default now()
);

-- 見る人ごとの、相手を 指す しるし。利用者ID の かわりに 端末へ 渡す
create table if not exists hoho.social_refs (
  ref uuid primary key default gen_random_uuid(),
  viewer_id uuid not null references hoho.app_users (id) on delete cascade,
  person_id uuid not null references hoho.app_users (id) on delete cascade,
  unique (viewer_id, person_id)
);

-- ともだちの一覧。1組につき 2行（それぞれの 一覧に 1行ずつ）
create table if not exists hoho.friend_links (
  owner_id uuid not null references hoho.app_users (id) on delete cascade,
  friend_id uuid not null references hoho.app_users (id) on delete cascade,
  -- 相手が やめたときの 相手の すがた。null なら つながっている
  kept jsonb,
  created_at timestamptz not null default now(),
  primary key (owner_id, friend_id),
  check (owner_id <> friend_id)
);

-- 申しこみ。届かなかったものも 残す（to_id が null。申しこんだ人には 見分けが つかない）
create table if not exists hoho.friend_requests (
  from_id uuid not null references hoho.app_users (id) on delete cascade,
  code text not null check (code ~ '^[0-9]{9}$'),
  to_id uuid references hoho.app_users (id) on delete set null,
  sent_at timestamptz not null default now(),
  declined_at timestamptz,
  primary key (from_id, code)
);
create index if not exists friend_requests_to_idx on hoho.friend_requests (to_id);

-- 受け取らない相手
create table if not exists hoho.social_blocks (
  owner_id uuid not null references hoho.app_users (id) on delete cascade,
  person_id uuid not null references hoho.app_users (id) on delete cascade,
  -- 本人の一覧に 出す、その時の 相手の 呼び名
  name text not null,
  -- 相手に 見えつづける、その時の 本人の すがた
  shown jsonb not null,
  created_at timestamptz not null default now(),
  primary key (owner_id, person_id),
  check (owner_id <> person_id)
);
create index if not exists social_blocks_person_idx on hoho.social_blocks (person_id);

create table if not exists hoho.thanks (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references hoho.app_users (id) on delete cascade,
  to_id uuid not null references hoho.app_users (id) on delete cascade,
  kind text not null check (kind in ('arigatou', 'otsukare', 'ureshii', 'okagesama', 'omedetou', 'yukkuri')),
  -- 送った人の その時の すがた（あとで やめても、そのあとの ようすは 伝わらない）
  card jsonb not null,
  sent_at timestamptz not null default now()
);
create index if not exists thanks_to_idx on hoho.thanks (to_id, sent_at desc);

-- 1日に 使った 回数（日付は 日本時間）
create table if not exists hoho.social_usage (
  user_id uuid not null references hoho.app_users (id) on delete cascade,
  day date not null,
  kind text not null check (char_length(kind) <= 60),
  used integer not null check (used >= 1),
  primary key (user_id, day, kind)
);

create table if not exists hoho.clubs (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[0-9]{9}$'),
  -- 名前は 自由に 書けない（決まった ことばから 選ぶ）
  name text not null check (name in ('sakura', 'wakaba', 'nanohana', 'tsubame', 'hotaru', 'asagao', 'himawari', 'suzukaze', 'momiji', 'inaho', 'yukiakari', 'komorebi')),
  goal_steps integer not null check (goal_steps in (50000, 150000, 300000)),
  -- だれでも 入れるか（false は 番号を 知っている人だけ）
  open boolean not null,
  -- 足しおえた 合計。へることは ない
  total_steps bigint not null default 0 check (total_steps >= 0),
  -- ぬけた人の、まだ 足していない分（だれの分かは 分けない。人数を 数えるために 人だけ 覚える）
  left_steps bigint not null default 0,
  left_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

-- 会の なかま。1人 1つの会まで。席の番号（1〜20）が 重ならないので、同時に 入っても 上限を こえない
create table if not exists hoho.club_members (
  user_id uuid primary key references hoho.app_users (id) on delete cascade,
  club_id uuid not null references hoho.clubs (id) on delete cascade,
  seat integer not null,
  -- 入った日。この 次の日の 歩数から 使う
  joined_on date not null,
  -- この人の分として 会の合計に もう 足した 歩数
  counted_steps bigint not null default 0,
  constraint club_members_seat_max check (seat between 1 and hoho.social_rule('clubPeopleMax')),
  constraint club_members_seat_once unique (club_id, seat)
);

-- 運営者へ 知らせた 記録（自由な 文章は ない）
create table if not exists hoho.social_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references hoho.app_users (id) on delete set null,
  person_id uuid references hoho.app_users (id) on delete cascade,
  reason text not null check (reason in ('name', 'often', 'stranger', 'pretend', 'other')),
  -- 知らせた人に 見えていた 呼び名
  name text not null,
  sent_at timestamptz not null default now(),
  handled_at timestamptz
);

alter table hoho.social_profiles enable row level security;
alter table hoho.social_refs enable row level security;
alter table hoho.friend_links enable row level security;
alter table hoho.friend_requests enable row level security;
alter table hoho.social_blocks enable row level security;
alter table hoho.thanks enable row level security;
alter table hoho.social_usage enable row level security;
alter table hoho.clubs enable row level security;
alter table hoho.club_members enable row level security;
alter table hoho.social_reports enable row level security;

-- ---------- 補助の関数（schema hoho。ブラウザからは 呼べない） ----------

create or replace function hoho.tokyo_today()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Tokyo')::date $$;

-- 番号の たしかめ（Damm の方法）。1けたの まちがいと、となりどうしの 入れかわりを すべて 見つける。
-- p_start を かえると 別の 種類の 番号に なる（0：ともだち番号、5：会の番号。取りちがえも 見つかる）
create or replace function hoho.social_check(p_digits text, p_start integer)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  t constant text := '0317598642709215486342068713591750983426612304597836742095815869720134894536201794386172052581436790';
  v integer := p_start;
  i integer;
begin
  for i in 1..char_length(p_digits) loop
    v := substr(t, v * 10 + substr(p_digits, i, 1)::integer + 1, 1)::integer;
  end loop;
  return v;
end;
$$;

create or replace function hoho.social_code_ok(p_code text, p_start integer)
returns boolean
language sql
immutable
set search_path = ''
as $$ select case when p_code ~ '^[0-9]{9}$' then hoho.social_check(p_code, p_start) = 0 else false end $$;

-- 新しい番号：8けたの 乱数＋たしかめ番号
create or replace function hoho.social_new_code(p_start integer)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v text;
begin
  v := lpad(((('x' || encode(extensions.gen_random_bytes(7), 'hex'))::bit(56)::bigint) % 100000000)::text, 8, '0');
  return v || hoho.social_check(v, p_start)::text;
end;
$$;

-- 相手に 出す 呼び名：見えない文字を 取り、画面で 入れられる 8文字までに する（長い 呼び名で 文章や 電話番号を 送れないように）
create or replace function hoho.social_name(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(nullif(left(btrim(regexp_replace(p, '[[:cntrl:]\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]', '', 'g')), 8), ''), 'だれか')
$$;

-- 着がえ：ものの id の 形だけを 通す
create or replace function hoho.social_look(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'hat', case when p ->> 'hat' ~ '^hat-[a-z0-9]{1,16}$' then p ->> 'hat' end,
    'cloth', case when p ->> 'cloth' ~ '^cloth-[a-z0-9]{1,16}$' then p ->> 'cloth' end,
    'tool', case when p ->> 'tool' ~ '^tool-[a-z0-9]{1,16}$' then p ->> 'tool' end
  )
$$;

-- 相手に 見せる いまの すがた。見せてよいものは ここだけで 決まる
create or replace function hoho.social_card(p_person uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'nickname', hoho.social_name(u.nickname),
    'level', coalesce(g.level, 1),
    'look', hoho.social_look(s.look)
  )
  from hoho.app_users u
  left join hoho.game_records g on g.user_id = u.id
  left join hoho.social_profiles s on s.user_id = u.id
  where u.id = p_person
$$;

-- viewer から 見える person の すがた。person が viewer と つながるのを やめたあとは、その時の すがたの まま
-- （ともだちの一覧と 会の 一覧で ちがって 見えると やめたことが 分かるので、どこでも これを 使う）
create or replace function hoho.social_seen(p_viewer uuid, p_person uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(
    (select b.shown from hoho.social_blocks b where b.owner_id = p_person and b.person_id = p_viewer),
    (select l.kept from hoho.friend_links l where l.owner_id = p_viewer and l.friend_id = p_person),
    hoho.social_card(p_person)
  )
$$;

create or replace function hoho.social_ref(p_viewer uuid, p_person uuid)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v uuid;
begin
  insert into hoho.social_refs (viewer_id, person_id) values (p_viewer, p_person)
  on conflict (viewer_id, person_id) do nothing;
  select r.ref into v from hoho.social_refs r where r.viewer_id = p_viewer and r.person_id = p_person;
  return v;
end;
$$;

-- 端末に 渡す 相手：しるし・呼び名・レベル・着がえ だけ
create or replace function hoho.social_person(p_viewer uuid, p_person uuid)
returns jsonb
language sql
volatile
set search_path = ''
as $$ select jsonb_build_object('id', hoho.social_ref(p_viewer, p_person)) || hoho.social_seen(p_viewer, p_person) $$;

-- しるしから 相手を 引く。自分に 渡された しるし だけが 使える
create or replace function hoho.social_find(p_viewer uuid, p_ref uuid)
returns uuid
language sql
stable
set search_path = ''
as $$ select r.person_id from hoho.social_refs r where r.ref = p_ref and r.viewer_id = p_viewer $$;

-- どちらかが 受け取らない に しているか
create or replace function hoho.social_blocked(a uuid, b uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from hoho.social_blocks x
    where (x.owner_id = a and x.person_id = b) or (x.owner_id = b and x.person_id = a)
  )
$$;

-- 1日の 回数を 1つ 使う。上限に なっていたら false（1つの 文で ふやすので、同時でも 上限を こえない）
create or replace function hoho.social_use(p_user uuid, p_kind text, p_max integer)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  v boolean;
begin
  insert into hoho.social_usage as x (user_id, day, kind, used) values (p_user, hoho.tokyo_today(), p_kind, 1)
  on conflict (user_id, day, kind) do update set used = x.used + 1 where x.used < p_max
  returning true into v;
  return coalesce(v, false);
end;
$$;

create or replace function hoho.social_used(p_user uuid, p_kind text)
returns integer
language sql
stable
set search_path = ''
as $$
  select coalesce((select x.used from hoho.social_usage x where x.user_id = p_user and x.day = hoho.tokyo_today() and x.kind = p_kind), 0)
$$;

-- 2人の ことは 1つずつ 進める。それぞれの 行を いつも 同じ順に 押さえるので、
-- 同時に 申しこみ合っても あとの人が 先の 申しこみを 見つけられ、同時に 承知しても 人数の 上限を こえない。
-- しるしを 持っている 相手は かならず social_profiles に いる（番号を 作った人か、会に 入った人）
create or replace function hoho.social_pair_lock(a uuid, b uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  perform 1 from hoho.social_profiles s where s.user_id in (a, b) order by s.user_id for update;
end;
$$;

-- まだ 答えていない、とどいている 申しこみか
create or replace function hoho.request_waiting(r hoho.friend_requests)
returns boolean
language sql
stable
set search_path = ''
as $$
  select r.to_id is not null and r.declined_at is null
     and r.sent_at > now() - make_interval(days => hoho.social_rule('requestDays'))
     and not hoho.social_blocked(r.from_id, r.to_id)
$$;

-- 2人を つなぐ。のこっている 申しこみは 片づける
create or replace function hoho.friend_connect(a uuid, b uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
begin
  insert into hoho.friend_links (owner_id, friend_id) values (a, b), (b, a)
  on conflict (owner_id, friend_id) do update set kept = null;
  delete from hoho.friend_requests r
   where (r.from_id = a and (r.to_id = b or r.code = (select s.friend_code from hoho.social_profiles s where s.user_id = b)))
      or (r.from_id = b and (r.to_id = a or r.code = (select s.friend_code from hoho.social_profiles s where s.user_id = a)));
end;
$$;

-- p_me の 一覧から p_person を 外す。相手の 一覧には、いま 見えている すがたの まま 残す
create or replace function hoho.friend_part(p_me uuid, p_person uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_shown jsonb := hoho.social_seen(p_person, p_me);
begin
  delete from hoho.friend_links where owner_id = p_me and friend_id = p_person;
  update hoho.friend_links set kept = v_shown where owner_id = p_person and friend_id = p_me and kept is null;
end;
$$;

-- 会の 1人ずつの、まだ 足していない 歩数（入った 次の日から きのうまで）。外には 出さない
create or replace function hoho.club_new_steps(p_club uuid)
returns table (user_id uuid, more bigint)
language sql
stable
set search_path = ''
as $$
  select m.user_id, coalesce(sum(r.steps), 0)::bigint - m.counted_steps
    from hoho.club_members m
    left join hoho.daily_records r on r.user_id = m.user_id and r.day > m.joined_on and r.day < hoho.tokyo_today()
   where m.club_id = p_club
   group by m.user_id, m.counted_steps
$$;

-- 会の 合計に、まだ 足していない分を 足す（きのうまでの分。きょうの分は まだ 足さない）。
-- 新しく 歩いた人が 3人 そろうまでは 足さずに 待つ。そろったら まとめて 足すので、歩いた分は なくならない。
-- おくれて 届いた 歩数も「まだ 足していない分」として 同じように 足される
create or replace function hoho.club_settle(p_club uuid)
returns void
language plpgsql
volatile
set search_path = ''
as $$
declare
  c hoho.clubs%rowtype;
  v_ids uuid[];
  v_steps bigint;
begin
  select * into c from hoho.clubs where id = p_club for update;
  if not found then
    return;
  end if;
  select coalesce(array_agg(d.user_id), '{}'), coalesce(sum(d.more), 0)
    into v_ids, v_steps
    from hoho.club_new_steps(p_club) d
   where d.more > 0;
  if (select count(distinct x) from unnest(v_ids || c.left_ids) x) < hoho.social_rule('clubPeopleMin') then
    return;
  end if;
  update hoho.club_members m
     set counted_steps = m.counted_steps + d.more
    from hoho.club_new_steps(p_club) d
   where m.user_id = d.user_id and d.more > 0;
  update hoho.clubs
     set total_steps = total_steps + v_steps + left_steps, left_steps = 0, left_ids = '{}'
   where id = p_club;
end;
$$;

-- 会に 入る。空いている いちばん 小さい 席に つく
create or replace function hoho.club_enter(p_user uuid, p_club uuid)
returns boolean
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_seat integer;
begin
  -- 同じ会に 入る人を 1人ずつに する（席の 重なりは 表の 決まりでも ふせいでいる）
  perform 1 from hoho.clubs where id = p_club for update;
  select min(n) into v_seat
    from generate_series(1, hoho.social_rule('clubPeopleMax')) n
   where not exists (select 1 from hoho.club_members m where m.club_id = p_club and m.seat = n);
  if v_seat is null then
    return false;
  end if;
  insert into hoho.club_members (user_id, club_id, seat, joined_on) values (p_user, p_club, v_seat, hoho.tokyo_today());
  insert into hoho.social_profiles (user_id) values (p_user) on conflict (user_id) do nothing;
  return true;
end;
$$;

-- 会の 画面に 出すもの。合計は 1,000歩ごとに まるめ、1人ずつの 歩数・順番・入った日は 出さない
create or replace function hoho.club_payload(p_viewer uuid, p_club uuid)
returns jsonb
language sql
volatile
set search_path = ''
as $$
  select jsonb_build_object(
    'number', c.code,
    'name', c.name,
    'open', c.open,
    'goal', c.goal_steps,
    'people', (select count(*) from hoho.club_members m where m.club_id = c.id),
    'made', c.total_steps / c.goal_steps,
    'steps', (c.total_steps % c.goal_steps) / hoho.social_rule('clubRoundSteps') * hoho.social_rule('clubRoundSteps'),
    'members', (
      select coalesce(jsonb_agg(p.person order by p.person ->> 'id'), '[]'::jsonb)
      from (
        select hoho.social_person(p_viewer, m.user_id) as person
        from hoho.club_members m
        where m.club_id = c.id and m.user_id <> p_viewer
          and not exists (select 1 from hoho.social_blocks b where b.owner_id = p_viewer and b.person_id = m.user_id)
      ) p
    ),
    -- 本人が 受け取らない に した人の 数（本人だけに 見える）
    'hidden', (
      select count(*) from hoho.club_members m
      join hoho.social_blocks b on b.owner_id = p_viewer and b.person_id = m.user_id
      where m.club_id = c.id
    )
  )
  from hoho.clubs c
  where c.id = p_club
$$;

-- 運営者が SQL Editor で 見る：知らせの一覧（まだ 見ていないものを 新しい順に。同じ人への 知らせの 数も 出す）
create or replace function hoho.social_report_list()
returns table (report_id uuid, sent_at timestamptz, reason text, shown_name text, person_id uuid, now_nickname text, same_person bigint)
language sql
stable
set search_path = ''
as $$
  select r.id, r.sent_at, r.reason, r.name, r.person_id, u.nickname,
         (select count(*) from hoho.social_reports o where o.person_id = r.person_id)
    from hoho.social_reports r
    left join hoho.app_users u on u.id = r.person_id
   where r.handled_at is null
   order by r.sent_at desc
$$;

-- ---------- ブラウザから 呼ぶ関数（public。すべて definer・search_path 空・返り値は jsonb） ----------

-- みんなの 画面に 出すもの すべて。本人の 着がえも ここで 受けとる（相手に 見せるため）
create or replace function public.hoho_social_home(p_token text, p_look jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_club uuid;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;

  if p_look is not null and jsonb_typeof(p_look) = 'object' then
    update hoho.social_profiles s set look = hoho.social_look(p_look)
     where s.user_id = v_me and s.look is distinct from hoho.social_look(p_look);
  end if;

  -- 古い 記録の 片づけ（本人の分だけ）
  delete from hoho.social_usage x where x.user_id = v_me and x.day < hoho.tokyo_today() - 7;
  delete from hoho.thanks t where t.to_id = v_me and t.sent_at < now() - make_interval(days => hoho.social_rule('thanksKeepDays'));
  delete from hoho.friend_requests r where r.from_id = v_me and r.sent_at < now() - interval '60 days';

  select m.club_id into v_club from hoho.club_members m where m.user_id = v_me;
  if v_club is not null then
    perform hoho.club_settle(v_club);
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'number', (select s.friend_code from hoho.social_profiles s where s.user_id = v_me),
    'accepts', coalesce((select s.accepts from hoho.social_profiles s where s.user_id = v_me), true),
    'friends', (
      select coalesce(jsonb_agg(hoho.social_person(v_me, l.friend_id) order by l.created_at, l.friend_id), '[]'::jsonb)
      from hoho.friend_links l where l.owner_id = v_me
    ),
    'incoming', (
      select coalesce(jsonb_agg(hoho.social_person(v_me, q.from_id) order by q.first_at, q.from_id), '[]'::jsonb)
      from (
        select r.from_id, min(r.sent_at) as first_at
        from hoho.friend_requests r
        where r.to_id = v_me and hoho.request_waiting(r)
        group by r.from_id
      ) q
    ),
    -- 自分が 送った 申しこみ。届いたか・ことわられたかは 分からない（番号と 日付だけ）
    'outgoing', (
      select coalesce(jsonb_agg(jsonb_build_object('number', r.code, 'sentAt', r.sent_at) order by r.sent_at desc, r.code), '[]'::jsonb)
      from hoho.friend_requests r
      where r.from_id = v_me
        and r.sent_at > now() - make_interval(days => hoho.social_rule('requestDays'))
        and not exists (select 1 from hoho.friend_links l where l.owner_id = v_me and l.friend_id = r.to_id)
    ),
    'blocked', (
      select coalesce(jsonb_agg(jsonb_build_object('id', hoho.social_ref(v_me, b.person_id), 'nickname', b.name) order by b.created_at desc, b.person_id), '[]'::jsonb)
      from hoho.social_blocks b where b.owner_id = v_me
    ),
    'thanks', (
      select coalesce(jsonb_agg(jsonb_build_object('kind', q.kind, 'at', q.sent_at, 'from', jsonb_build_object('id', hoho.social_ref(v_me, q.from_id)) || q.card) order by q.sent_at desc, q.id), '[]'::jsonb)
      from (
        select t.id, t.kind, t.sent_at, t.from_id, t.card
        from hoho.thanks t
        where t.to_id = v_me
          and not exists (select 1 from hoho.social_blocks b where b.owner_id = v_me and b.person_id = t.from_id)
        order by t.sent_at desc, t.id
        limit hoho.social_rule('thanksShow')
      ) q
    ),
    'thanksLeft', greatest(0, hoho.social_rule('thanksPerDay') - hoho.social_used(v_me, 'thanks')),
    'thanksClubLeft', greatest(0, hoho.social_rule('thanksClubPerDay') - hoho.social_used(v_me, 'thanksClub')),
    'club', case when v_club is null then null else hoho.club_payload(v_me, v_club) end
  );
end;
$$;

-- ともだち番号。create：作る（もう あれば そのまま）、renew：作りなおす（前の番号は 使えなくなる）、open／close：申しこみを 受ける／受けない
create or replace function public.hoho_social_number(p_token text, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  s hoho.social_profiles%rowtype;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_action is null or p_action not in ('create', 'renew', 'open', 'close') then
    return jsonb_build_object('status', 'invalid');
  end if;
  insert into hoho.social_profiles (user_id) values (v_me) on conflict (user_id) do nothing;
  select * into s from hoho.social_profiles x where x.user_id = v_me for update;

  if p_action in ('open', 'close') then
    update hoho.social_profiles x set accepts = (p_action = 'open') where x.user_id = v_me;
  elsif p_action = 'renew' or s.friend_code is null then
    if p_action = 'renew' and not hoho.social_use(v_me, 'renew', hoho.social_rule('renewPerDay')) then
      return jsonb_build_object('status', 'limit');
    end if;
    loop
      begin
        update hoho.social_profiles x set friend_code = hoho.social_new_code(0) where x.user_id = v_me;
        exit;
      exception
        when unique_violation then
          null; -- ほかの人の 番号と 重なったら 引きなおす
      end;
    end loop;
  end if;

  select * into s from hoho.social_profiles x where x.user_id = v_me;
  return jsonb_build_object('status', 'ok', 'number', s.friend_code, 'accepts', s.accepts);
end;
$$;

-- 番号で ともだちを 申しこむ。
-- 返事が ok でなくなるのは、本人が もう 知っていること だけ：自分の番号（self）・自分の 一覧に いる人（friend）・
-- 自分が 受け取らない に した人（blocked）・自分に 申しこんでいた人（connected）・自分の 回数と 人数の 上限。
-- 番号の人が いない・受けない設定・相手が 受け取らない に している・前に ことわった・申しこみが いっぱい は、
-- 届いたときと 同じ ok を 返す
create or replace function public.hoho_social_request(p_token text, p_number text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_my_code text;
  v_to uuid;
  v_accepts boolean;
  v_listed boolean := false;
  v_deliver boolean := false;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  select s.friend_code into v_my_code from hoho.social_profiles s where s.user_id = v_me;
  if v_my_code is null then
    return jsonb_build_object('status', 'setup');
  end if;
  if not coalesce(hoho.social_code_ok(p_number, 0), false) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if p_number = v_my_code then
    return jsonb_build_object('status', 'self');
  end if;
  -- 当たりも はずれも 同じように 数える
  if not hoho.social_use(v_me, 'request', hoho.social_rule('requestsPerDay')) then
    return jsonb_build_object('status', 'limit');
  end if;
  if (select count(*) from hoho.friend_links l where l.owner_id = v_me) >= hoho.social_rule('friendsMax') then
    return jsonb_build_object('status', 'full');
  end if;

  select s.user_id, s.accepts into v_to, v_accepts from hoho.social_profiles s where s.friend_code = p_number;
  if v_to is not null then
    perform hoho.social_pair_lock(v_me, v_to);
    if exists (select 1 from hoho.social_blocks b where b.owner_id = v_me and b.person_id = v_to) then
      return jsonb_build_object('status', 'blocked');
    end if;
    if exists (select 1 from hoho.friend_requests r where r.from_id = v_to and r.to_id = v_me and hoho.request_waiting(r)) then
      perform hoho.friend_connect(v_me, v_to);
      return jsonb_build_object('status', 'connected');
    end if;
    v_listed := exists (select 1 from hoho.friend_links l where l.owner_id = v_me and l.friend_id = v_to);
    v_deliver := v_accepts
      and not hoho.social_blocked(v_me, v_to)
      and not exists (select 1 from hoho.friend_links l where l.owner_id = v_to and l.friend_id = v_me and l.kept is null)
      and (select count(*) from hoho.friend_requests r where r.to_id = v_to and hoho.request_waiting(r)) < hoho.social_rule('requestsWaitingMax');
  end if;

  if v_deliver or not v_listed then
    insert into hoho.friend_requests as r (from_id, code, to_id) values (v_me, p_number, case when v_deliver then v_to end)
    on conflict (from_id, code) do update
      set sent_at = now(),
          -- ことわられてから しばらくは、もう一度 送っても 届けない
          to_id = case when r.declined_at > now() - make_interval(days => hoho.social_rule('declineDays')) then r.to_id else excluded.to_id end,
          declined_at = case when r.declined_at > now() - make_interval(days => hoho.social_rule('declineDays')) then r.declined_at end;
  end if;
  return jsonb_build_object('status', case when v_listed then 'friend' else 'ok' end);
end;
$$;

-- とどいた 申しこみに 答える。ことわったことは 相手に 知らせない
create or replace function public.hoho_social_answer(p_token text, p_person uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_person uuid;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  v_person := hoho.social_find(v_me, p_person);
  if v_person is null or p_accept is null then
    return jsonb_build_object('status', 'gone');
  end if;
  perform hoho.social_pair_lock(v_me, v_person);
  if not exists (select 1 from hoho.friend_requests r where r.from_id = v_person and r.to_id = v_me and hoho.request_waiting(r)) then
    -- 続けて 2回 押したとき・相手が 取り下げたとき
    return jsonb_build_object('status', case when p_accept and exists (
      select 1 from hoho.friend_links l where l.owner_id = v_me and l.friend_id = v_person and l.kept is null
    ) then 'ok' else 'gone' end);
  end if;
  if not p_accept then
    update hoho.friend_requests r set declined_at = now() where r.from_id = v_person and r.to_id = v_me and r.declined_at is null;
    return jsonb_build_object('status', 'ok');
  end if;
  if (select count(*) from hoho.friend_links l where l.owner_id = v_me and l.friend_id <> v_person) >= hoho.social_rule('friendsMax')
     or (select count(*) from hoho.friend_links l where l.owner_id = v_person and l.friend_id <> v_me) >= hoho.social_rule('friendsMax') then
    return jsonb_build_object('status', 'full');
  end if;
  perform hoho.friend_connect(v_me, v_person);
  return jsonb_build_object('status', 'ok');
end;
$$;

-- ともだちを やめる（相手には 知らせない）
create or replace function public.hoho_social_remove(p_token text, p_person uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_person uuid;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  v_person := hoho.social_find(v_me, p_person);
  if v_person is not null then
    perform hoho.social_pair_lock(v_me, v_person);
    perform hoho.friend_part(v_me, v_person);
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- 受け取らない（相手には 知らせない）。p_reason を つけると、運営者にも 知らせる（reported：知らせを 受けつけたか）
create or replace function public.hoho_social_block(p_token text, p_person uuid, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_person uuid;
  v_name text;
  v_reported boolean := false;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_reason is not null and p_reason not in ('name', 'often', 'stranger', 'pretend', 'other') then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_person := hoho.social_find(v_me, p_person);
  if v_person is null then
    return jsonb_build_object('status', 'gone');
  end if;
  perform hoho.social_pair_lock(v_me, v_person);
  v_name := hoho.social_seen(v_me, v_person) ->> 'nickname';
  if p_reason is not null and hoho.social_use(v_me, 'report', hoho.social_rule('reportsPerDay')) then
    insert into hoho.social_reports (reporter_id, person_id, reason, name) values (v_me, v_person, p_reason, v_name);
    v_reported := true;
  end if;
  insert into hoho.social_blocks (owner_id, person_id, name, shown) values (v_me, v_person, v_name, hoho.social_seen(v_person, v_me))
  on conflict (owner_id, person_id) do nothing;
  perform hoho.friend_part(v_me, v_person);
  update hoho.friend_requests r set declined_at = now() where r.from_id = v_person and r.to_id = v_me and r.declined_at is null;
  delete from hoho.friend_requests r where r.from_id = v_me and r.to_id = v_person;
  return jsonb_build_object('status', 'ok', 'reported', v_reported);
end;
$$;

-- 受け取らない のを やめる。ともだちには もどらない（もう一度 申しこむ）
create or replace function public.hoho_social_unblock(p_token text, p_person uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_person uuid;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  v_person := hoho.social_find(v_me, p_person);
  if v_person is not null then
    perform hoho.social_pair_lock(v_me, v_person);
    delete from hoho.social_blocks b where b.owner_id = v_me and b.person_id = v_person;
    -- 次に 申しこまれたら 届くように する（前の 申しこみは 出さない）
    update hoho.friend_requests r set to_id = null, declined_at = null where r.from_id = v_person and r.to_id = v_me;
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;

-- ありがとうを 1人に 送る。相手が やめていても・受け取らない に していても、返事は 同じ
create or replace function public.hoho_social_thank(p_token text, p_person uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_person uuid;
  v_linked boolean;
  v_together boolean;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_kind is null or p_kind not in ('arigatou', 'otsukare', 'ureshii', 'okagesama', 'omedetou', 'yukkuri') then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_person := hoho.social_find(v_me, p_person);
  v_linked := exists (select 1 from hoho.friend_links l where l.owner_id = v_me and l.friend_id = v_person);
  v_together := exists (
    select 1 from hoho.club_members a join hoho.club_members b on b.club_id = a.club_id
    where a.user_id = v_me and b.user_id = v_person
  );
  if v_person is null or not (v_linked or v_together)
     or exists (select 1 from hoho.social_blocks b where b.owner_id = v_me and b.person_id = v_person) then
    return jsonb_build_object('status', 'gone');
  end if;
  if hoho.social_used(v_me, 'thanks') >= hoho.social_rule('thanksPerDay') then
    return jsonb_build_object('status', 'limit');
  end if;
  if not hoho.social_use(v_me, 'to:' || v_person::text, hoho.social_rule('thanksPerPerson')) then
    return jsonb_build_object('status', 'limit_person');
  end if;
  if not hoho.social_use(v_me, 'thanks', hoho.social_rule('thanksPerDay')) then
    return jsonb_build_object('status', 'limit');
  end if;
  if not hoho.social_blocked(v_me, v_person)
     and (v_together or exists (select 1 from hoho.friend_links l where l.owner_id = v_person and l.friend_id = v_me and l.kept is null)) then
    insert into hoho.thanks (from_id, to_id, kind, card) values (v_me, v_person, p_kind, hoho.social_seen(v_person, v_me));
  end if;
  return jsonb_build_object('status', 'ok', 'left', hoho.social_rule('thanksPerDay') - hoho.social_used(v_me, 'thanks'));
end;
$$;

-- ありがとうを 会の みんなに 送る（1日 1回）
create or replace function public.hoho_social_thank_club(p_token text, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_club uuid;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_kind is null or p_kind not in ('arigatou', 'otsukare', 'ureshii', 'okagesama', 'omedetou', 'yukkuri') then
    return jsonb_build_object('status', 'invalid');
  end if;
  select m.club_id into v_club from hoho.club_members m where m.user_id = v_me;
  if v_club is null or not exists (select 1 from hoho.club_members m where m.club_id = v_club and m.user_id <> v_me) then
    return jsonb_build_object('status', 'gone');
  end if;
  if hoho.social_used(v_me, 'thanks') >= hoho.social_rule('thanksPerDay')
     or not hoho.social_use(v_me, 'thanksClub', hoho.social_rule('thanksClubPerDay'))
     or not hoho.social_use(v_me, 'thanks', hoho.social_rule('thanksPerDay')) then
    return jsonb_build_object('status', 'limit');
  end if;
  insert into hoho.thanks (from_id, to_id, kind, card)
  select v_me, m.user_id, p_kind, hoho.social_seen(m.user_id, v_me)
    from hoho.club_members m
   where m.club_id = v_club and m.user_id <> v_me and not hoho.social_blocked(v_me, m.user_id);
  return jsonb_build_object('status', 'ok', 'left', hoho.social_rule('thanksPerDay') - hoho.social_used(v_me, 'thanks'));
end;
$$;

-- だれでも 入れる会の 一覧（まだ 3人に なっていない会を 先に、あとは 新しい順）。だれが いるかは 出さない
create or replace function public.hoho_social_clubs(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  return jsonb_build_object('status', 'ok', 'clubs', (
    select coalesce(jsonb_agg(jsonb_build_object('number', q.code, 'name', q.name, 'people', q.people, 'goal', q.goal_steps) order by q.pos), '[]'::jsonb)
    from (
      select c.code, c.name, c.goal_steps, n.people,
             row_number() over (order by (n.people < hoho.social_rule('clubPeopleMin')) desc, c.created_at desc, c.code) as pos
      from hoho.clubs c
      cross join lateral (select count(*) as people from hoho.club_members m where m.club_id = c.id) n
      where c.open and n.people < hoho.social_rule('clubPeopleMax')
      order by pos
      limit hoho.social_rule('clubListMax')
    ) q
  ));
end;
$$;

-- 会の番号から、入る前に 見せるもの（名前・人数・目標）。本人が 受け取らない に した人が いれば、その数も（hidden）
create or replace function public.hoho_social_club_find(p_token text, p_number text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  c hoho.clubs%rowtype;
  v_people integer;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if not coalesce(hoho.social_code_ok(p_number, 5), false) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if not hoho.social_use(v_me, 'clubLookup', hoho.social_rule('clubLookupPerDay')) then
    return jsonb_build_object('status', 'limit');
  end if;
  select * into c from hoho.clubs x where x.code = p_number;
  if not found then
    return jsonb_build_object('status', 'none');
  end if;
  select count(*) into v_people from hoho.club_members m where m.club_id = c.id;
  if v_people >= hoho.social_rule('clubPeopleMax') then
    return jsonb_build_object('status', 'full');
  end if;
  return jsonb_build_object('status', 'ok', 'club', jsonb_build_object(
    'number', c.code, 'name', c.name, 'people', v_people, 'goal', c.goal_steps,
    'hidden', (select count(*) from hoho.club_members m join hoho.social_blocks b on b.owner_id = v_me and b.person_id = m.user_id where m.club_id = c.id)
  ));
end;
$$;

-- 会を 作る。作った人も ほかの人と 同じ なかまで、特別な 力は ない（ぬけても 会は つづく）
create or replace function public.hoho_social_club_create(p_token text, p_name text, p_goal integer, p_open boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_club uuid;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if p_open is null or p_goal is null or p_goal not in (50000, 150000, 300000) or p_name is null
     or p_name not in ('sakura', 'wakaba', 'nanohana', 'tsubame', 'hotaru', 'asagao', 'himawari', 'suzukaze', 'momiji', 'inaho', 'yukiakari', 'komorebi') then
    return jsonb_build_object('status', 'invalid');
  end if;
  if exists (select 1 from hoho.club_members m where m.user_id = v_me) then
    return jsonb_build_object('status', 'already');
  end if;
  if not hoho.social_use(v_me, 'clubCreate', hoho.social_rule('clubCreatePerDay')) then
    return jsonb_build_object('status', 'limit');
  end if;
  loop
    insert into hoho.clubs (code, name, goal_steps, open) values (hoho.social_new_code(5), p_name, p_goal, p_open)
    on conflict (code) do nothing
    returning id into v_club;
    exit when v_club is not null;
  end loop;
  perform hoho.club_enter(v_me, v_club);
  return jsonb_build_object('status', 'ok');
exception
  when unique_violation then
    -- 同時に 2回 押して、もう 会に 入っていた（作りかけの 会は 残らない）
    return jsonb_build_object('status', 'already');
end;
$$;

-- 会に 入る（1人 1つまで・20人まで）
create or replace function public.hoho_social_club_join(p_token text, p_number text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_club uuid;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  if not coalesce(hoho.social_code_ok(p_number, 5), false) then
    return jsonb_build_object('status', 'invalid');
  end if;
  if exists (select 1 from hoho.club_members m where m.user_id = v_me) then
    return jsonb_build_object('status', 'already');
  end if;
  if not hoho.social_use(v_me, 'clubJoin', hoho.social_rule('clubJoinPerDay')) then
    return jsonb_build_object('status', 'limit');
  end if;
  select c.id into v_club from hoho.clubs c where c.code = p_number for update;
  if v_club is null then
    return jsonb_build_object('status', 'none');
  end if;
  if not hoho.club_enter(v_me, v_club) then
    return jsonb_build_object('status', 'full');
  end if;
  return jsonb_build_object('status', 'ok');
exception
  when unique_violation then
    return jsonb_build_object('status', 'already');
end;
$$;

-- 会を ぬける。きのうまでの 歩数は みんなの 合計に のこる（へると、へった分から その人の 歩数が 分かるため）。だれも いなくなった会は 消す
create or replace function public.hoho_social_club_leave(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid;
  v_club uuid;
  v_more bigint;
begin
  select o.o_user into v_me from hoho.token_owner(p_token) o;
  if v_me is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  select m.club_id into v_club from hoho.club_members m where m.user_id = v_me;
  if v_club is null then
    return jsonb_build_object('status', 'ok');
  end if;
  perform 1 from hoho.clubs c where c.id = v_club for update;
  select d.more into v_more from hoho.club_new_steps(v_club) d where d.user_id = v_me;
  if v_more > 0 then
    update hoho.clubs c set left_steps = c.left_steps + v_more, left_ids = c.left_ids || v_me where c.id = v_club;
  end if;
  delete from hoho.club_members m where m.user_id = v_me and m.club_id = v_club;
  delete from hoho.clubs c where c.id = v_club and not exists (select 1 from hoho.club_members m where m.club_id = c.id);
  return jsonb_build_object('status', 'ok');
end;
$$;

-- ---------- 権限（最後にまとめて） ----------

revoke all on all tables in schema hoho from public, anon, authenticated;
revoke all on all functions in schema hoho from public, anon, authenticated;

revoke all on function public.hoho_social_home(text, jsonb) from public, anon, authenticated;
revoke all on function public.hoho_social_number(text, text) from public, anon, authenticated;
revoke all on function public.hoho_social_request(text, text) from public, anon, authenticated;
revoke all on function public.hoho_social_answer(text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.hoho_social_remove(text, uuid) from public, anon, authenticated;
revoke all on function public.hoho_social_block(text, uuid, text) from public, anon, authenticated;
revoke all on function public.hoho_social_unblock(text, uuid) from public, anon, authenticated;
revoke all on function public.hoho_social_thank(text, uuid, text) from public, anon, authenticated;
revoke all on function public.hoho_social_thank_club(text, text) from public, anon, authenticated;
revoke all on function public.hoho_social_clubs(text) from public, anon, authenticated;
revoke all on function public.hoho_social_club_find(text, text) from public, anon, authenticated;
revoke all on function public.hoho_social_club_create(text, text, integer, boolean) from public, anon, authenticated;
revoke all on function public.hoho_social_club_join(text, text) from public, anon, authenticated;
revoke all on function public.hoho_social_club_leave(text) from public, anon, authenticated;

grant execute on function public.hoho_social_home(text, jsonb) to anon;
grant execute on function public.hoho_social_number(text, text) to anon;
grant execute on function public.hoho_social_request(text, text) to anon;
grant execute on function public.hoho_social_answer(text, uuid, boolean) to anon;
grant execute on function public.hoho_social_remove(text, uuid) to anon;
grant execute on function public.hoho_social_block(text, uuid, text) to anon;
grant execute on function public.hoho_social_unblock(text, uuid) to anon;
grant execute on function public.hoho_social_thank(text, uuid, text) to anon;
grant execute on function public.hoho_social_thank_club(text, text) to anon;
grant execute on function public.hoho_social_clubs(text) to anon;
grant execute on function public.hoho_social_club_find(text, text) to anon;
grant execute on function public.hoho_social_club_create(text, text, integer, boolean) to anon;
grant execute on function public.hoho_social_club_join(text, text) to anon;
grant execute on function public.hoho_social_club_leave(text) to anon;

commit;

notify pgrst, 'reload schema';
