// おだい・広告・特典の 決まりの テスト（npm test）

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkContent, cleanText, contentStatus, forUsers, hasUnpublished, inPeriod, isDay, parseLive, parseRedemption, periodText, pickAd, safeUrl, toQuests, type LiveContent } from './content.ts';
import { readQuest } from './quests.ts';

const AD = { title: '冬の 花', text: '玄関に 1本 いかがですか。', shop: '見本の 花屋', mark: 'flower', url: null, startsOn: null, endsOn: null, sample: true };
const COUPON = { title: 'お茶', text: 'ひと休み', shop: '見本の 喫茶店', mark: 'tea', how: '', cost: 100, stock: null, startsOn: null, endsOn: null, sample: true };
const QUEST = { title: '梅の 道', text: 'さがしましょう', goal: 'steps', count: 7000, points: 30, item: null, startsOn: '2026-02-01', endsOn: '2026-02-07', sample: true };

test('safeUrl：https だけを 通す', () => {
  for (const url of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'data:text/html,x', 'http://example.com', '//example.com', 'https://', 'https://localhost', 'https://127.0.0.1/', 'https://a@example.com/', 'https://example.com\\@evil.example', 'https://example.com/"x', 'https://例え.jp', '', null, 5, {}]) {
    assert.equal(safeUrl(url), null, String(url));
  }
  assert.equal(safeUrl(' https://www.example.co.jp/a?b=1#c '), 'https://www.example.co.jp/a?b=1#c');
});

test('cleanText：前後の 空きを 取り、文字数は 見た目の 数で 数える', () => {
  assert.equal(cleanText(' 　花 ', 1, 5), '花');
  assert.equal(cleanText('😀'.repeat(5), 1, 5), '😀'.repeat(5));
  assert.equal(cleanText('あ'.repeat(6), 1, 5), null);
  assert.equal(cleanText('a\u202eb', 1, 5), null);
  assert.equal(cleanText('a\nb', 1, 5), null);
  assert.equal(cleanText('a\nb', 1, 5, true), 'a\nb');
  assert.equal(cleanText(null, 0, 5), '');
  assert.equal(cleanText(12, 0, 5), null);
});

test('isDay：本当に ある 日だけ', () => {
  assert.equal(isDay('2028-02-29'), true);
  for (const day of ['2026-02-29', '2026-2-1', '2025-12-31', '2100-01-01', '', null]) assert.equal(isDay(day), false, String(day));
});

test('checkContent：正しい 中身は 決まった 項目だけに そろえる', () => {
  assert.deepEqual(checkContent('ad', { ...AD, title: ' 冬の 花 ', html: '<script>' }), { ok: true, body: AD });
  assert.deepEqual(checkContent('coupon', COUPON), { ok: true, body: COUPON });
  assert.deepEqual(checkContent('quest', QUEST), { ok: true, body: QUEST });
});

test('checkContent：どの 項目が だめかを 返す', () => {
  const errors = (kind: 'ad' | 'coupon' | 'quest', raw: unknown) => {
    const r = checkContent(kind, raw);
    return r.ok ? [] : Object.keys(r.errors).sort();
  };
  assert.deepEqual(errors('ad', { ...AD, title: '', url: 'http://example.com' }), ['title', 'url']);
  assert.deepEqual(errors('ad', { ...AD, startsOn: '2026-02-02', endsOn: '2026-02-01' }), ['endsOn']);
  assert.deepEqual(errors('coupon', { ...COUPON, cost: 0, stock: 0 }), ['cost', 'stock']);
  assert.deepEqual(errors('coupon', { ...COUPON, cost: Number.NaN }), ['cost']);
  assert.deepEqual(errors('quest', { ...QUEST, startsOn: null }), ['startsOn']);
  // 期間（7日）より 長い 日数は 達成できない
  assert.deepEqual(errors('quest', { ...QUEST, goal: 'days', count: 8 }), ['count']);
  assert.deepEqual(errors('quest', { ...QUEST, goal: 'days', count: 7 }), []);
  assert.deepEqual(errors('quest', { ...QUEST, points: 0 }), ['points']);
  assert.deepEqual(errors('ad', null), ['mark', 'sample', 'shop', 'text', 'title']);
});

test('parseLive：形の おかしい もの・あぶない リンクの ものは 出さない', () => {
  const ok = { id: 'a', kind: 'ad', body: AD, limited: false, soldOut: false };
  assert.deepEqual(
    parseLive([ok, { ...ok, id: 'b', body: { ...AD, url: 'javascript:alert(1)' } }, { ...ok, kind: 'news' }, null, 'x']).map((c) => c.id),
    ['a'],
  );
  assert.deepEqual(parseLive('x'), []);
});

test('parseRedemption：こわれた ものは null', () => {
  const r = { id: 'c', code: '0123', cost: 100, body: COUPON, redeemedAt: '2026-12-25T01:00:00Z', usedAt: null };
  assert.deepEqual(parseRedemption(r), r);
  assert.equal(parseRedemption({ ...r, redeemedAt: 'x' }), null);
  assert.equal(parseRedemption({ ...r, cost: -1 }), null);
});

test('pickAd：無ければ null。同じ日は 同じ 広告、日が かわると ほかの 広告も 出る', () => {
  const ads = ['x', 'y', 'z'].map((id) => ({ id, kind: 'ad', body: AD, limited: false, soldOut: false }) as LiveContent);
  assert.equal(pickAd([], '2026-12-25'), null);
  assert.equal(pickAd(ads, '2026-12-25')?.id, pickAd([...ads].reverse(), '2026-12-25')?.id);
  const seen = new Set(Array.from({ length: 28 }, (_, i) => pickAd(ads, `2026-02-${String(i + 1).padStart(2, '0')}`)?.id));
  assert.equal(seen.size, 3);
});

test('状態と 期間', () => {
  const live = checkContent('quest', QUEST);
  assert.ok(live.ok);
  const item = { live: live.body, stoppedAt: null };
  assert.equal(contentStatus({ live: null, stoppedAt: null }, '2026-02-01'), 'draft');
  assert.deepEqual(['2026-01-31', '2026-02-01', '2026-02-07', '2026-02-08'].map((d) => contentStatus(item, d)), ['waiting', 'live', 'live', 'over']);
  assert.equal(contentStatus({ ...item, stoppedAt: '2026-02-02T00:00:00Z' }, '2026-02-03'), 'stopped');
  assert.equal(hasUnpublished({ live: live.body, rev: 2, liveRev: 1 }), true);
  assert.equal(hasUnpublished({ live: null, rev: 2, liveRev: null }), false);
  assert.equal(inPeriod({ startsOn: null, endsOn: null }, '2026-01-01'), true);
  assert.equal(periodText({ startsOn: '2026-02-01', endsOn: '2026-02-07' }), '2月1日から 2月7日まで');
  assert.equal(periodText({ startsOn: null, endsOn: null }), null);
});

test('toQuests：おだいだけを、おだいの 画面の 形に する。知らない ものの ごほうびは 外す', () => {
  const quest = (id: string, body: object) => ({ id, kind: 'quest', body: { ...QUEST, ...body }, limited: false, soldOut: false }) as LiveContent;
  assert.deepEqual(toQuests([quest('q1', { item: 'nai-mono' }), quest('q2', { goal: 'days', count: 3, item: 'hat-sakura' }), { id: 'a', kind: 'ad', body: AD, limited: false, soldOut: false } as LiveContent]), [
    { id: 'q1', title: '梅の 道', note: 'さがしましょう', start: '2026-02-01', end: '2026-02-07', goal: { kind: 'steps', steps: 7000 }, reward: { points: 30 } },
    { id: 'q2', title: '梅の 道', note: 'さがしましょう', start: '2026-02-01', end: '2026-02-07', goal: { kind: 'days', days: 3 }, reward: { points: 30, item: 'hat-sakura' } },
  ]);
});

test('forUsers：おわった おだいは 90日 わたす。広告と 特典は すぐ 消える', () => {
  const body = { startsOn: '2026-02-01', endsOn: '2026-02-07' };
  assert.deepEqual(['2026-01-31', '2026-02-01', '2026-02-08', '2026-05-08', '2026-05-09'].map((d) => forUsers('quest', body, d)), [false, true, true, true, false]);
  assert.deepEqual(['2026-02-07', '2026-02-08'].map((d) => forUsers('ad', body, d)), [true, false]);
});

test('登録で 受けつけた おだいは、おだいの 画面でも ぜんぶ 受けつける', () => {
  const bodies = [
    { goal: 'steps', count: 100, points: 1 },
    { goal: 'steps', count: 1_000_000, points: 300 },
    { goal: 'days', count: 7, points: 0, item: 'hat-sakura' },
    { goal: 'days', count: 1, points: 300, startsOn: '2026-02-07' },
  ];
  for (const b of bodies) {
    const checked = checkContent('quest', { ...QUEST, ...b });
    assert.ok(checked.ok, JSON.stringify(b));
    const [quest] = toQuests([{ id: 'q', kind: 'quest', body: checked.body, limited: false, soldOut: false }]);
    assert.deepEqual(readQuest(quest), { ...quest, reward: { ...quest.reward } });
  }
});
