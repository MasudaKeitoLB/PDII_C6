// お知らせに する こと（目標・おだい）の テスト（npm test）

import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { noticesFor } from './noticeFeed.ts';
import { getNoticeLog, notifyOnce, setNoticePref } from './notices.ts';
import { newPlay } from './play.ts';
import type { Quest } from './quests.ts';
import { resetAll } from './store.ts';

const TODAY = '2027-06-20'; // 毎年の おだい：m06（1日〜）と ajisai（10日〜）は はじまって 7日より 前
const QUEST: Quest = { id: 'op-1', title: '川ぞいの 道', note: '', start: '2027-06-18', end: '2027-06-30', goal: { kind: 'steps', steps: 3000 }, reward: { points: 30 } };
const user = (days: Record<string, number>, quests: Record<string, string> = {}) => ({ days, dailyGoalSteps: 5000, play: { ...newPlay(), quests } });
const keys = (u: ReturnType<typeof user>, today = TODAY, list = [QUEST]) => noticesFor(u, today, list).map((n) => `${n.kind}:${n.key}`);

beforeEach(() => resetAll());

test('はじまった ばかりの おだいだけ「はじまりました」と 知らせる', () => {
  assert.deepEqual(keys(user({})), ['quest:op-1']);
  assert.deepEqual(keys(user({}), '2027-06-24'), ['quest:op-1']);
  assert.deepEqual(keys(user({}), '2027-06-25'), []);
  // 運営者の おだいが 無くても、毎年の おだいの はじまりは 知らせる
  assert.deepEqual(keys(user({}), '2027-07-01', []), ['quest:tanabata-2027', 'quest:m07-2027']);
});

test('達成したら「ごほうびを 受け取れます」。受け取ったら もう 出さない。おわった あとでも 受け取れる 間は 知らせる', () => {
  const days = { '2027-06-19': 3000 };
  assert.deepEqual(keys(user(days)), ['quest:gohobi:op-1']);
  assert.deepEqual(noticesFor(user(days), TODAY, [QUEST])[0].text, 'おだい「川ぞいの 道」の ごほうびを 受け取れます');
  assert.deepEqual(keys(user(days, { 'op-1': '2027-06-19T03:00:00Z' })), []);
  assert.ok(keys(user(days), '2027-07-20').includes('quest:gohobi:op-1'));
});

test('目標に とどいた 日だけ。1日 1回なので、めったに 無い おだいの ほうを 先に 出す', () => {
  assert.deepEqual(keys(user({ [TODAY]: 4999 }), TODAY, []), []);
  assert.deepEqual(keys(user({ [TODAY]: 5000 }), TODAY, []), [`goal:${TODAY}`]);
  assert.deepEqual(keys(user({ [TODAY]: 5000 })), ['quest:gohobi:op-1', `goal:${TODAY}`]);
});

test('notifyOnce に 渡すと、その日は 1つだけ、つぎの 日に 次の ものが 出る', (t) => {
  setNoticePref('s-yamada', 'goal', true);
  setNoticePref('s-yamada', 'quest', true);
  const texts = () => getNoticeLog('s-yamada').list.map((n) => n.text);
  const feed = (today: string, days: Record<string, number>) => noticesFor(user(days), today, [{ ...QUEST, goal: { kind: 'steps', steps: 1000 } }]).forEach((n) => notifyOnce('s-yamada', n.kind, n.key, n.text));
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 5, 20, 12) });
  feed(TODAY, { [TODAY]: 1000 });
  feed(TODAY, { [TODAY]: 1000 });
  assert.deepEqual(texts(), ['おだい「川ぞいの 道」の ごほうびを 受け取れます']);
  t.mock.timers.setTime(new Date(2027, 5, 21, 12).getTime());
  feed('2027-06-21', { [TODAY]: 1000, '2027-06-21': 5000 });
  assert.equal(texts()[0], '今日の 目標 5,000歩に とどきました');
});
