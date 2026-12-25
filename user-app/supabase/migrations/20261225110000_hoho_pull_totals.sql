-- 歩歩〜HoHo〜：監査指摘 H-03（ほかの端末で 歩いた分・変えたことが 届かない）と H-02（同じ人が 2回 登録して 歩数が 分かれる）への
-- サーバー側の 対応
--
-- これまでの問題
-- ・2台の端末で 歩くと、日ごとの歩数は 足されるのに、冒険（ゲーム）は 1台分しか 進まなかった。
--   端末が「すべての端末で 歩いた 合計」を 知れば 追いつけるが、hoho_pull_user が 返す days は 400日分だけなので、
--   それより 長く 使っている人の 合計が わからなかった。
-- ・同じ お名前・誕生日・文字で もう一度 登録すると、つぎに 入ったとき 先に 登録した 記録に つながり、それまで 歩いた分が 見えなくなった。
--
-- この SQL で かえること
-- ・public.hoho_pull_user の 返事に 3つ 足す（user の 中身は かえない）
--     stepsTotal：その人の すべての端末・すべての日の 歩数の 合計
--     now：サーバーの いまの日時（端末の時計の ずれを 知るため。M-05）
--     hasOlder：お名前・誕生日・文字が 同じで、先に 登録した 記録が あるか（H-02。アプリが「つづきから はじめますか」と 聞く）
--
-- 登録の 返事で「もう います」と 知らせないのは、合言葉の文字を 1つずつ かえて 登録し、当たるかを ためせる 穴に なるため。
-- hasOlder も 同じ使いかたが できないよう、登録した 本人の 合言葉で 聞いたときだけ 返し、同じ名前の 登録が 1日に 5人を こえたら
-- いつも「ない」と 答える（ログインで ためせる 回数よりも ずっと 少ない）。
--
-- 20261204120000_hoho_user_sync.sql の あとに 流す。それを 流しなおしたときは、この SQL も もう一度 流す。
-- 何度流しても 同じ結果になる。1つの begin〜commit なので、途中で失敗したら 何も入らない。

begin;

-- つぎに 入りなおすと、先に 登録した べつの記録に つながる人か。くらべかたは public.hoho_login_user と 同じ
create or replace function hoho.has_older_self(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((
    select (select count(*) from hoho.app_users n where n.name_key = me.name_key and n.created_at > now() - interval '1 day') <= 5
       and exists (
         select 1
           from hoho.app_users u
          where u.name_key = me.name_key
            and u.birthday = me.birthday
            and (u.letter is null or u.letter = me.letter)
            and (u.created_at, u.id) < (me.created_at, me.id)
       )
      from hoho.app_users me
     where me.id = p_user
  ), false)
$$;
revoke all on function hoho.has_older_self(uuid) from public, anon, authenticated;

-- 合言葉の 持ち主の 記録を 返す（アプリを 開いたとき・画面に もどったとき・60秒ごと）
create or replace function public.hoho_pull_user(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_device uuid;
begin
  select o.o_user, o.o_device into v_user, v_device from hoho.token_owner(p_token) o;
  if v_user is null then
    return jsonb_build_object('status', 'invalid_token');
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'user', hoho.user_payload(v_user, v_device),
    'stepsTotal', (select coalesce(sum(r.steps), 0) from hoho.daily_records r where r.user_id = v_user),
    'now', now(),
    'hasOlder', hoho.has_older_self(v_user)
  );
end;
$$;

-- create or replace は 前の 権限を 引きつぐが、Supabase は 新しい関数に anon・authenticated の EXECUTE を 自動で付けるので 付けなおす
revoke all on function public.hoho_pull_user(text) from public, anon, authenticated;
grant execute on function public.hoho_pull_user(text) to anon;

commit;

notify pgrst, 'reload schema';
