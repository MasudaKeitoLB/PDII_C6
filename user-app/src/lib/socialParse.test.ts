import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseClubs, parseHome, replyStatus } from './socialParse.ts';

const person = (over = {}) => ({ id: 'a', nickname: 'はなこ', level: 3, look: { hat: null, cloth: 'cloth-kon', tool: null }, ...over });
const home = (over = {}) => ({
  status: 'ok', number: '123456789', accepts: true, friends: [], incoming: [], outgoing: [], blocked: [], thanks: [], thanksLeft: 10, thanksClubLeft: 1, club: null, ...over,
});

test('ok でない 返事・形の ちがう 返事は 使わない', () => {
  for (const bad of [null, undefined, '', [], {}, { status: 'invalid_token' }, { status: 5 }]) assert.equal(parseHome(bad), null);
  assert.equal(replyStatus({ status: 'limit' }), 'limit');
  assert.equal(replyStatus({ status: 5 }), null);
  assert.equal(replyStatus([]), null);
});

test('決めた 項目だけを 取りだす（サーバーが よぶんな ものを 返しても 画面に 入れない）', () => {
  const h = parseHome(home({ friends: [person({ steps: 9999, name: '本名' })], secret: 1 }));
  assert.deepEqual(h?.friends, [person()]);
  assert.ok(h && !('secret' in h));
});

test('こわれた 1件・知らない 種類だけを 捨てて、ほかは 残す', () => {
  const at = '2026-12-25T00:00:00Z';
  const h = parseHome(
    home({
      number: 'abc',
      friends: [person(), null, { id: 'b' }, person({ id: 'c', nickname: '' }), person({ id: 'd', level: -4, look: 'x' })],
      outgoing: [{ number: '123456789', sentAt: at }, { number: '12', sentAt: at }, { number: '123456789', sentAt: 'きのう' }],
      thanks: [{ kind: 'arigatou', at, from: person() }, { kind: 'shiranai', at, from: person() }, { kind: 'arigatou', at, from: null }],
      thanksLeft: -1,
      club: { number: '123456789', name: 'shiranai', goal: 50_000 },
    }),
  );
  assert.equal(h?.number, null);
  assert.deepEqual(h?.friends.map((f) => [f.id, f.level]), [['a', 3], ['d', 1]]);
  assert.deepEqual([h?.outgoing.length, h?.thanks.length, h?.thanksLeft, h?.club], [1, 1, 0, null]);
});

test('会の 一覧は、読めるものだけ', () => {
  const ok = { number: '123456789', name: 'sakura', people: 2, goal: 50_000 };
  assert.deepEqual(parseClubs({ status: 'ok', clubs: [ok, { ...ok, goal: 0 }, 'x'] }), [{ ...ok, hidden: 0 }]);
  assert.deepEqual(parseClubs(null), []);
});
