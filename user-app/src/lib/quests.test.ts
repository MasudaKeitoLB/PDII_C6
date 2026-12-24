import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { YEARLY_QUESTS } from '../data/quests.ts';
import { mergePlay, newPlay, pointBalance } from './play.ts';
import { newGame } from './game.ts';
import { allQuests, claimableQuests, claimQuest, questBoard, questInYear, questPeriod, questProgress, readQuest, shiftDay, type Quest } from './quests.ts';

const AT = new Date(2027, 0, 5, 10, 0);
const yearly = (id: string) => YEARLY_QUESTS.find((q) => q.id === id)!;
const active = (today: string) => questBoard({ days: {}, play: newPlay() }, today).active.map((q) => q.id);

describe('季節の おだいの 表', () => {
  it('id が 重ならず、日にちの 形が 正しく、目標は 期間の 中で とどく', () => {
    assert.equal(new Set(YEARLY_QUESTS.map((q) => q.id)).size, YEARLY_QUESTS.length);
    for (const q of YEARLY_QUESTS) {
      assert.match(q.from, /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, q.id);
      assert.match(q.to, /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, q.id);
      const year = questInYear(q, 2027);
      // 運営者の おだいと 同じ 検査を 通る（形が そろっている）
      assert.deepEqual(readQuest(year), year, q.id);
    }
  });

  it('休みながらでも とどく：期間の 半分より 少ない 日数・1日 1,000歩ほどまでの 合計', () => {
    for (const q of YEARLY_QUESTS) {
      const { start, end, goal } = questInYear(q, 2027);
      let length = 1;
      while (shiftDay(start, length) <= end) length += 1;
      if (goal.kind === 'days') assert.ok(goal.days <= length / 2, `${q.id}：${length}日の うち ${goal.days}日`);
      else assert.ok(goal.steps / length <= 1000, `${q.id}：1日 ${Math.round(goal.steps / length)}歩`);
    }
  });

  it('1年の どの日にも おだいが あり、同時に 出るのは 3つまで', () => {
    // うるう年（2028年）も ふくめて 2年分
    for (let day = '2027-01-01'; day < '2029-01-01'; day = shiftDay(day, 1)) {
      const n = active(day).length;
      assert.ok(n >= 1 && n <= 3, `${day}：${n}こ`);
    }
  });
});

describe('期間の またぎ', () => {
  it('年末年始：12月26日から 次の年の 1月7日まで 同じ おだい', () => {
    const q = questInYear(yearly('toshikoshi'), 2026);
    assert.deepEqual([q.id, q.start, q.end], ['toshikoshi-2026', '2026-12-26', '2027-01-07']);
    assert.ok(!active('2026-12-25').includes('toshikoshi-2026'));
    for (const day of ['2026-12-26', '2026-12-31', '2027-01-01', '2027-01-07']) assert.ok(active(day).includes('toshikoshi-2026'), day);
    assert.ok(!active('2027-01-08').some((id) => id.startsWith('toshikoshi')));
    assert.equal(questPeriod(q), '12月26日から 1月7日まで');
  });

  it('年末と 年始の 歩数を 合わせて 数え、期間の 外は 数えない', () => {
    const q = questInYear(yearly('toshikoshi'), 2026);
    const days = { '2026-12-25': 9000, '2026-12-26': 1000, '2026-12-31': 2000, '2027-01-01': 1500, '2027-01-07': 900, '2027-01-08': 9000 };
    assert.deepEqual(questProgress(q, days), { value: 5400, target: 5400, done: true });
  });

  it('月末で 月の おだいが 入れかわる', () => {
    assert.ok(active('2026-12-31').includes('m12-2026') && !active('2026-12-31').includes('m01-2027'));
    assert.ok(active('2027-01-01').includes('m01-2027') && !active('2027-01-01').includes('m12-2026'));
  });

  it('2月の おわり：うるう年は 29日、ほかの 年は 28日まで', () => {
    assert.equal(questInYear(yearly('m02'), 2027).end, '2027-02-28');
    assert.equal(questInYear(yearly('m02'), 2028).end, '2028-02-29');
    assert.ok(active('2028-02-29').includes('m02-2028'));
    assert.ok(active('2027-03-01').includes('m03-2027') && !active('2027-03-01').includes('m02-2027'));
  });
});

describe('達成と ごほうび', () => {
  const quest = questInYear(yearly('m12'), 2026);
  const walk = (dates: number[]) => Object.fromEntries(dates.map((d) => [`2026-12-${String(d).padStart(2, '0')}`, 500]));

  it('休んだ日が あっても、歩いた日が たまれば 達成', () => {
    assert.deepEqual(questProgress(quest, walk([1, 5, 9, 14, 20])), { value: 5, target: 6, done: false });
    assert.equal(questProgress(quest, walk([1, 5, 9, 14, 20, 28])).done, true);
  });

  it('スマホを 動かしただけの 日（100歩より 少ない）は 数えない', () => {
    assert.equal(questProgress(quest, { '2026-12-01': 99, '2026-12-02': 100 }).value, 1);
  });

  it('min の ある おだいは、その歩数 以上の 日だけ 数える', () => {
    const q: Quest = { ...quest, goal: { kind: 'days', days: 2, min: 3000 } };
    assert.equal(questProgress(q, { '2026-12-01': 2999, '2026-12-02': 3000, '2026-12-03': 8000 }).value, 2);
  });

  it('達成する前は 受け取れない。受け取ると ポイントが ふえ、2回目は 何も 変わらない', () => {
    const play = newPlay();
    assert.equal(claimQuest(play, quest, walk([1]), AT), play);
    const days = walk([1, 2, 3, 4, 5, 6]);
    const got = claimQuest(play, quest, days, AT);
    assert.equal(pointBalance({ play: got, game: newGame(1) }), 60);
    assert.deepEqual(got.quests, { 'm12-2026': AT.toISOString() });
    assert.equal(claimQuest(got, quest, days, AT), got);
  });

  it('2つの 端末で 受け取っても、合わせると 1つ', () => {
    const withItem: Quest = { ...quest, reward: { points: 60, item: 'charm-ishi' } };
    const days = walk([1, 2, 3, 4, 5, 6]);
    const a = claimQuest(newPlay(), withItem, days, AT);
    const b = claimQuest(newPlay(), withItem, days, new Date(AT.getTime() + 60_000));
    const merged = mergePlay(a, b);
    assert.equal(merged.points.length, 1);
    assert.equal(merged.gains.length, 1);
    assert.equal(merged.gains[0].item, 'charm-ishi');
  });

  it('毎年の おだいは、年が かわると また 受け取れる', () => {
    const got = claimQuest(newPlay(), quest, walk([1, 2, 3, 4, 5, 6]), AT);
    assert.ok(!(questInYear(yearly('m12'), 2027).id in got.quests));
  });
});

describe('画面に 出す おだい', () => {
  const done = Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [`2026-12-0${d}`, 500]));

  it('おわった あとも 90日は 受け取れる。達成しなかった おだいは 出さない', () => {
    const user = { days: done, play: newPlay() };
    assert.deepEqual(questBoard(user, '2027-01-10').waiting.map((q) => q.id), ['m12-2026']);
    assert.equal(claimableQuests(user, '2027-01-10'), 1);
    assert.deepEqual(questBoard(user, '2027-03-31').waiting.map((q) => q.id), ['m12-2026']);
    assert.deepEqual(questBoard(user, '2027-04-01').waiting, []);
    assert.deepEqual(questBoard({ days: {}, play: newPlay() }, '2027-01-10').waiting, []);
  });

  it('受け取ると「受け取った」に うつり、しるしの 数が 0に なる', () => {
    const quest = allQuests('2027-01-10').find((q) => q.id === 'm12-2026')!;
    const user = { days: done, play: claimQuest(newPlay(), quest, done, AT) };
    const board = questBoard(user, '2027-01-10');
    assert.deepEqual([board.waiting, board.finished.map((q) => q.id)], [[], ['m12-2026']]);
    assert.equal(claimableQuests(user, '2027-01-10'), 0);
  });

  it('次に はじまる おだいを 1つ 出す（年を またいでも）', () => {
    assert.equal(questBoard({ days: {}, play: newPlay() }, '2026-12-25').next?.id, 'toshikoshi-2026');
    assert.equal(questBoard({ days: {}, play: newPlay() }, '2026-12-31').next?.id, 'm01-2027');
  });
});

describe('運営者が 足した おだい', () => {
  const raw = { id: 'op-1', title: '商店街の 日', note: 'みんなで', start: '2026-12-20', end: '2027-01-15', goal: { kind: 'steps', steps: 3000 }, reward: { points: 50, item: 'charm-ishi' } };

  it('同じ形で 混ざる', () => {
    const q = readQuest(raw)!;
    assert.deepEqual(q, raw);
    const board = questBoard({ days: {}, play: newPlay() }, '2026-12-25', [q]);
    assert.ok(board.active.some((x) => x.id === 'op-1') && board.active.some((x) => x.id === 'm12-2026'));
  });

  it('こわれている ものは 使わない', () => {
    const bad = [
      null,
      'x',
      { ...raw, id: '' },
      { ...raw, title: ' ' },
      { ...raw, start: '2026-02-30' },
      { ...raw, end: '2026-12-01' },
      { ...raw, goal: { kind: 'steps', steps: 0 } },
      { ...raw, goal: { kind: 'days', days: 60 } },
      { ...raw, goal: { kind: 'streak', days: 3 } },
      { ...raw, reward: {} },
      { ...raw, reward: { points: 99999 } },
    ];
    for (const b of bad) assert.equal(readQuest(b), null, JSON.stringify(b));
  });

  it('もとの 表と 同じ id なら、もとの 表を 残す', () => {
    const q = readQuest({ ...raw, id: 'm12-2026' })!;
    assert.equal(allQuests('2026-12-25', [q]).find((x) => x.id === 'm12-2026')!.title, yearly('m12').title);
  });
});
