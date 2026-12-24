// 季節の おだい（S-02）の 1年分の 表。月ごとの おだい 12こ と、行事の おだい 12こ。
// 日にちは「月-日」で 書き、毎年 くり返す（年を つけた 本当の 期間は lib/quests.ts で 作る）。
// to が from より 前の ときは、次の年まで つづく（年こし）。月に 無い日（02-29 など）は その月の さいごの日に なる。
//
// 決まり：
//   - つづけて 歩くことを 条件に しない。休んだ日が あっても 達成できる（N-11）
//   - 目標は ひかえめに する（1日 1,000歩ほどの 人でも 届く）。数と ポイントは「案」。チームで 変えるときは この表だけ 直す
//   - 暑い月・雨の月・寒い月は 目標を さげ、休んでよいことを 書く

/** おだいの 目標 */
export type QuestGoal =
  /** 期間の 中で 歩いた日が days日。min が あれば、その歩数 以上 歩いた日だけ 数える */
  | { kind: 'days'; days: number; min?: number }
  /** 期間の 中で 合わせて steps歩 */
  | { kind: 'steps'; steps: number };

/** おだいの ごほうび。item は data/items.ts の id */
export interface QuestReward {
  points: number;
  item?: string;
}

export interface YearlyQuest {
  /** 英小文字と「-」だけ。あとから 変えない（受け取った 記録の id に なる） */
  id: string;
  title: string;
  /** おだいの 一言（世界観の 言葉で） */
  note: string;
  /** はじまりと おわり（MM-DD。どちらの日も ふくむ） */
  from: string;
  to: string;
  goal: QuestGoal;
  reward: QuestReward;
}

/** 月の おだい・行事の おだいの ポイント（案。ガチャは 1回 30ポイント） */
const MONTH_POINTS = 60;
const EVENT_POINTS = 30;

export const YEARLY_QUESTS: readonly YearlyQuest[] = [
  // ---- 月の おだい（1日〜 月の さいごの日） ----
  { id: 'm01', title: '初春の 歩きぞめ', note: '新しい 年の 糸を、ひと巻き。寒い日は こたつで お休みを。', from: '01-01', to: '01-31', goal: { kind: 'days', days: 6 }, reward: { points: MONTH_POINTS } },
  { id: 'm02', title: '春を まつ 道', note: '雪の 下で 春が したくを しています。あたたかい日を えらんで どうぞ。', from: '02-01', to: '02-29', goal: { kind: 'days', days: 6 }, reward: { points: MONTH_POINTS } },
  { id: 'm03', title: 'つくし さがし', note: '土手から つくしが 顔を 出すころ。足もとの 春を さがしましょう。', from: '03-01', to: '03-31', goal: { kind: 'days', days: 8 }, reward: { points: MONTH_POINTS } },
  { id: 'm04', title: '花あかりの 散歩', note: '歩くたびに、さくら色の 花あかりが ともります。', from: '04-01', to: '04-30', goal: { kind: 'days', days: 10 }, reward: { points: MONTH_POINTS } },
  { id: 'm05', title: 'わかばの 風', note: '田んぼに 水が 入り、わかくさ色の 風が ふいています。', from: '05-01', to: '05-31', goal: { kind: 'days', days: 10 }, reward: { points: MONTH_POINTS } },
  { id: 'm06', title: '雨の はれ間に', note: '雨の日は 糸を なじませる日。はれ間に 少しだけ 歩きましょう。', from: '06-01', to: '06-30', goal: { kind: 'days', days: 6 }, reward: { points: MONTH_POINTS } },
  { id: 'm07', title: '夕すずみの 道', note: 'ちょうちんに 灯りが ともるころ、すずしい 風の 中を どうぞ。', from: '07-01', to: '07-31', goal: { kind: 'days', days: 6 }, reward: { points: MONTH_POINTS } },
  { id: 'm08', title: '朝の うみかぜ', note: '暑い日は お休みが いちばん。すずしい 朝だけ 歩きましょう。', from: '08-01', to: '08-31', goal: { kind: 'days', days: 5 }, reward: { points: MONTH_POINTS } },
  { id: 'm09', title: '赤とんぼと いっしょに', note: '夕やけの 空を、赤とんぼが すいすい とんでいます。', from: '09-01', to: '09-30', goal: { kind: 'days', days: 8 }, reward: { points: MONTH_POINTS } },
  { id: 'm10', title: 'みのりの 里山', note: '柿も くりも 色づくころ。こがね色の 糸が 光っています。', from: '10-01', to: '10-31', goal: { kind: 'days', days: 10 }, reward: { points: MONTH_POINTS } },
  { id: 'm11', title: '落ち葉の じゅうたん', note: 'かさかさ 鳴る 落ち葉の 音を 聞きながら。', from: '11-01', to: '11-30', goal: { kind: 'days', days: 10 }, reward: { points: MONTH_POINTS } },
  { id: 'm12', title: '雪あかりの 道', note: '外は 雪、中は こたつ。休み休み 行くのが ちょうど いい 月です。', from: '12-01', to: '12-31', goal: { kind: 'days', days: 6 }, reward: { points: MONTH_POINTS } },

  // ---- 行事の おだい（10日〜3週間ほど） ----
  { id: 'setsubun', title: '節分の 豆まき', note: '福は うち。春の はじまりを、歩いて むかえましょう。', from: '01-28', to: '02-10', goal: { kind: 'steps', steps: 7000 }, reward: { points: EVENT_POINTS } },
  { id: 'hinamatsuri', title: 'ひなまつりの 道', note: 'ももの 花が さくころ。川上から 何か ながれてくるかも しれません。', from: '02-22', to: '03-05', goal: { kind: 'steps', steps: 7000 }, reward: { points: EVENT_POINTS } },
  { id: 'hanami', title: 'お花見 さんぽ', note: 'さくらを 見上げて、ひと休み。だんごも わすれずに。', from: '03-25', to: '04-10', goal: { kind: 'steps', steps: 10000 }, reward: { points: EVENT_POINTS, item: 'tool-sakura' } },
  { id: 'koinobori', title: 'こいのぼりの 空', note: '五月の 風を おなかに 入れて、こいのぼりが およいでいます。', from: '04-29', to: '05-10', goal: { kind: 'steps', steps: 8000 }, reward: { points: EVENT_POINTS, item: 'hat-shirotsume' } },
  { id: 'ajisai', title: 'あじさいの 色がわり', note: '雨に ぬれて、てまりの ような 花が 色を かえます。', from: '06-10', to: '06-30', goal: { kind: 'steps', steps: 8000 }, reward: { points: EVENT_POINTS } },
  { id: 'tanabata', title: '七夕の ねがい糸', note: 'ささの葉に、ねがいの 糸を 1本 むすびましょう。', from: '07-01', to: '07-14', goal: { kind: 'steps', steps: 7000 }, reward: { points: EVENT_POINTS, item: 'cloth-yukata' } },
  { id: 'bonodori', title: '盆おどりの 輪', note: 'たいこの 音が 聞こえます。夜風の 中を、ひと回り。', from: '08-08', to: '08-22', goal: { kind: 'steps', steps: 6000 }, reward: { points: EVENT_POINTS } },
  // 十五夜は 年に よって 9月の なかばから 10月の はじめに なるので、どの年でも 入る 期間に する
  { id: 'tsukimi', title: 'お月見の 夜', note: 'すすきが ゆれて、月の うさぎが もちを ついています。', from: '09-10', to: '10-08', goal: { kind: 'steps', steps: 15000 }, reward: { points: EVENT_POINTS } },
  { id: 'yakiimo', title: 'やきいもの におい', note: 'ほくほくの いもで 手を あたためながら 帰りましょう。', from: '10-20', to: '11-05', goal: { kind: 'steps', steps: 10000 }, reward: { points: EVENT_POINTS } },
  { id: 'momiji', title: 'もみじ がり', note: '山を 赤く そめて まわる、もみじの 手を おいかけて。', from: '11-10', to: '11-30', goal: { kind: 'steps', steps: 12000 }, reward: { points: EVENT_POINTS } },
  { id: 'yuzuyu', title: '冬至の ゆず湯', note: '歩いて あたたまったら、ゆずの お風呂で ひと休み。', from: '12-12', to: '12-25', goal: { kind: 'steps', steps: 6000 }, reward: { points: EVENT_POINTS } },
  // 百八つの かねに ちなむ 数（世界観.md 6章の おおみそか 10,800歩の 半分）
  { id: 'toshikoshi', title: '年こしの かね', note: '一年ぶんの「おつかれさま」を 鳴らす かね。ゆっくり 年を こしましょう。', from: '12-26', to: '01-07', goal: { kind: 'steps', steps: 5400 }, reward: { points: EVENT_POINTS } },
];
