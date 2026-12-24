import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getSocial, loadSocial, markTemariSeen, markThanksSeen, socialAct, subscribeSocial } from './social.ts';
import { DEMO_CLUBS } from './socialDemo.ts';
import type { Club, ReceivedThanks, SocialHome } from './socialParse.ts';
import { newTemari, NOTHING_SEEN, readSeen, seenAfterLoad, seenThanks, unseenThanks } from './socialSeen.ts';
import { loginAs, recordSteps, resetAll } from './store.ts';

const ID = 's-yamada';
const club = (over: Partial<Club> = {}): Club => ({ number: '123456789', name: 'sakura', open: true, goal: 50_000, people: 3, made: 0, steps: 0, members: [], hidden: 0, ...over });
const thanks = (at: string): ReceivedThanks => ({ kind: 'arigatou', at, from: { id: 'a', nickname: 'あ', level: 1, look: { hat: null, cloth: null, tool: null } } });
const home = (over: Partial<SocialHome> = {}): SocialHome => ({
  number: null, accepts: true, friends: [], incoming: [], outgoing: [], blocked: [], thanks: [], thanksLeft: 10, thanksClubLeft: 1, club: null, ...over,
});

test('見たしるし：入る前に できていた てまりは お祝いせず、入ったあとに できた分だけ お祝いする', () => {
  assert.equal(newTemari(NOTHING_SEEN, club({ made: 4 })), 0);
  const seen = seenAfterLoad(NOTHING_SEEN, home({ club: club({ made: 4 }) }));
  assert.equal(newTemari(seen, club({ made: 4 })), 0);
  assert.equal(newTemari(seen, club({ made: 6 })), 2);
  assert.equal(seenAfterLoad(seen, home({ club: club({ made: 6 }) })), seen, 'お祝いを 見るまで しるしは 進まない');
  assert.equal(newTemari(seen, club({ number: '987654321', made: 9 })), 0, 'べつの 会に 入りなおした');
  assert.equal(seenAfterLoad(seen, home()).club, null);
});

test('見たしるし：ありがとうは さいごに 見た 日時より あとのものだけ あたらしい', () => {
  const [a, b, c] = ['2026-12-01T00:00:00Z', '2026-12-02T00:00:00+09:00', '2026-12-03T00:00:00Z'].map(thanks);
  assert.equal(unseenThanks(NOTHING_SEEN, [a, b]).length, 2);
  const seen = seenThanks(NOTHING_SEEN, [b, a]);
  assert.equal(seen.thanksAt, b.at);
  assert.deepEqual(unseenThanks(seen, [c, b, a]), [c]);
  assert.equal(seenThanks(seen, []), seen);
});

test('つながらない 設定では 見本で 動き、押したあとは 記録が 新しくなる。はじめからに すると 消える', async () => {
  resetAll();
  loginAs(ID);
  let told = 0;
  const stop = subscribeSocial(() => (told += 1));
  await loadSocial(ID);
  assert.deepEqual([getSocial().demo, getSocial().phase, getSocial().home?.number], [true, 'ready', null]);
  assert.equal((await socialAct(ID, 'number', { p_action: 'create' })).status, 'ok');
  assert.equal(getSocial().home?.friends.length, 3);
  assert.ok(told > 0);

  // 返事を 待つ間に もう一度 押しても、2回は 送らない
  const [first, second] = await Promise.all([socialAct(ID, 'number', { p_action: 'renew' }), socialAct(ID, 'number', { p_action: 'renew' })]);
  assert.deepEqual([first.status, second.status, getSocial().busy], ['ok', 'busy', false]);

  markThanksSeen(ID);
  assert.equal(unseenThanks(getSocial().seen, getSocial().home?.thanks ?? []).length, 0);
  assert.equal(unseenThanks(readSeen(ID), getSocial().home?.thanks ?? []).length, 0, '端末に 残る');

  await socialAct(ID, 'club_join', { p_number: DEMO_CLUBS[0].number });
  assert.equal(newTemari(getSocial().seen, getSocial().home?.club ?? null), 0);
  recordSteps(ID, 2345);
  await loadSocial(ID);
  assert.equal(newTemari(getSocial().seen, getSocial().home?.club ?? null), 1);
  markTemariSeen(ID);
  assert.equal(newTemari(getSocial().seen, getSocial().home?.club ?? null), 0);
  assert.equal(readSeen(ID).club?.made, 1);
  stop();

  resetAll();
  assert.deepEqual(readSeen(ID), NOTHING_SEEN);
  await loadSocial(ID);
  assert.equal(getSocial().home?.number, null);
});
