import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEMO_CLUBS, DEMO_FRIEND, DEMO_PEOPLE, demoCall, newDemo, normalizeDemo, type DemoArgs, type DemoState } from './socialDemo.ts';
import { itemDef } from '../data/items.ts';
import { parseClubs, parseHome } from './socialParse.ts';
import { SOCIAL_RULES, codeFrom, codeOk } from './socialRules.ts';

const START = new Date(2026, 11, 25, 10, 0, 0);
/** 見本を 1人分 動かす */
function sample() {
  let state: DemoState = newDemo();
  const me = {
    at: START,
    totalSteps: 1000,
    call(name: string, args: DemoArgs = {}) {
      const r = demoCall(state, name, args, { at: me.at, totalSteps: me.totalSteps });
      // 端末に 保存して 読みなおしても 同じに 動く
      state = normalizeDemo(JSON.parse(JSON.stringify(r.state)));
      return r.reply;
    },
    home() {
      const h = parseHome(me.call('home'));
      assert.ok(h);
      return h;
    },
  };
  return me;
}

test('見本の人・会は、読める 形で、着ている ものは ある ものだけ', () => {
  assert.equal(new Set(DEMO_PEOPLE.map((p) => p.id)).size, DEMO_PEOPLE.length);
  for (const p of DEMO_PEOPLE) for (const id of Object.values(p.look)) if (id !== null) assert.ok(itemDef(id), id);
  for (const c of DEMO_CLUBS) {
    assert.ok(codeOk(c.number, 'club'));
    assert.ok(c.base < c.goal);
    for (const id of c.people) assert.ok(DEMO_PEOPLE.some((p) => p.id === id), id);
  }
  assert.ok(codeOk(DEMO_FRIEND.number, 'friend'));
});

test('はじめは 空。番号を 作ると 見本の ともだち・申しこみ・ありがとうが 入る。作りなおすと 番号だけ かわる', () => {
  const me = sample();
  let h = me.home();
  assert.deepEqual([h.number, h.friends, h.incoming, h.thanks, h.club], [null, [], [], [], null]);
  assert.equal(me.call('request', { p_number: DEMO_FRIEND.number }).status, 'setup');
  me.call('number', { p_action: 'create' });
  h = me.home();
  assert.ok(h.number && codeOk(h.number, 'friend'));
  assert.deepEqual([h.friends.length, h.incoming.length, h.thanks.length], [3, 1, 2]);
  me.call('number', { p_action: 'create' });
  assert.equal(me.home().number, h.number);
  me.call('remove', { p_person: h.friends[0].id });
  me.call('number', { p_action: 'renew' });
  const again = me.home();
  assert.ok(again.number && again.number !== h.number && codeOk(again.number, 'friend'));
  assert.equal(again.friends.length, 2);
  me.call('number', { p_action: 'close' });
  assert.equal(me.home().accepts, false);
});

test('見本の 番号に 申しこむと、少し たって つながる。ほかの 番号は「送りました」のまま', () => {
  const me = sample();
  me.call('number', { p_action: 'create' });
  assert.equal(me.call('request', { p_number: '123' }).status, 'invalid');
  assert.equal(me.call('request', { p_number: me.home().number }).status, 'self');
  assert.equal(me.call('request', { p_number: DEMO_FRIEND.number }).status, 'ok');
  assert.equal(me.call('request', { p_number: codeFrom('00000000', 'friend') }).status, 'ok');
  let h = me.home();
  assert.deepEqual([h.friends.length, h.outgoing.length], [3, 2]);
  me.at = new Date(START.getTime() + 5000);
  h = me.home();
  assert.deepEqual([h.friends.length, h.outgoing.length, h.friends.at(-1)?.nickname], [4, 1, 'よしえ']);
  assert.equal(me.call('request', { p_number: DEMO_FRIEND.number }).status, 'friend');
});

test('承知する・ことわる・受け取らない・もとに もどす', () => {
  const me = sample();
  me.call('number', { p_action: 'create' });
  const [asker] = me.home().incoming;
  assert.equal(me.call('answer', { p_person: asker.id, p_accept: true }).status, 'ok');
  assert.equal(me.call('answer', { p_person: asker.id, p_accept: true }).status, 'gone');
  assert.deepEqual([me.home().friends.length, me.home().incoming.length], [4, 0]);
  assert.deepEqual(me.call('block', { p_person: asker.id, p_reason: 'name' }), { status: 'ok', reported: true });
  assert.deepEqual([me.home().friends.length, me.home().blocked.map((b) => b.nickname)], [3, ['とみこ']]);
  assert.equal(me.call('thank', { p_person: asker.id, p_kind: 'arigatou' }).status, 'gone');
  me.call('unblock', { p_person: asker.id });
  assert.deepEqual([me.home().friends.length, me.home().blocked.length], [3, 0]);
});

test('ありがとうの 1日の 数は サーバーと 同じ。つぎの日は もどる', () => {
  const me = sample();
  me.call('number', { p_action: 'create' });
  const [a, b, c] = me.home().friends;
  const send = (id: string) => me.call('thank', { p_person: id, p_kind: 'arigatou' }).status;
  for (let i = 0; i < SOCIAL_RULES.thanksPerPerson; i++) assert.equal(send(a.id), 'ok');
  assert.equal(send(a.id), 'limit_person');
  for (const p of [b, c]) for (let i = 0; i < 3; i++) send(p.id);
  assert.equal(me.home().thanksLeft, 1);
  assert.equal(me.call('thank_club', { p_kind: 'arigatou' }).status, 'gone');
  me.call('club_join', { p_number: DEMO_CLUBS[0].number });
  assert.deepEqual(me.call('thank_club', { p_kind: 'arigatou' }), { status: 'ok', left: 0 });
  assert.equal(me.call('thank_club', { p_kind: 'arigatou' }).status, 'limit');
  assert.equal(me.call('thank', { p_person: a.id, p_kind: 'x' }).status, 'invalid');
  me.at = new Date(2026, 11, 26, 9, 0, 0);
  assert.equal(send(a.id), 'ok');
  assert.deepEqual([me.home().thanksLeft, me.home().thanksClubLeft], [9, 1]);
});

test('会：入ったあとに 歩いた分だけが 足され、2,345歩で てまりが 1つ できる', () => {
  const me = sample();
  const clubs = parseClubs(me.call('clubs'));
  assert.deepEqual(clubs.map((c) => [c.name, c.people]), [['sakura', 2], ['wakaba', 6]]);
  assert.equal(parseClubs({ clubs: [me.call('club_find', { p_number: clubs[0].number }).club] }).length, 1);
  assert.equal(me.call('club_find', { p_number: codeFrom('00000000', 'club') }).status, 'none');
  assert.equal(me.call('club_join', { p_number: clubs[0].number }).status, 'ok');
  assert.equal(me.call('club_join', { p_number: clubs[1].number }).status, 'already');
  let club = me.home().club;
  assert.deepEqual([club?.people, club?.members.length, club?.made, club?.steps], [3, 2, 0, 47_000]);
  me.totalSteps += 2345;
  club = me.home().club;
  assert.deepEqual([club?.made, club?.steps], [1, 0]);
  me.call('club_leave');
  assert.equal(me.home().club, null);
});

test('会：作ったばかりの 1人の 会では、歩いても 合計を 出さない', () => {
  const me = sample();
  assert.equal(me.call('club_create', { p_name: 'momiji', p_goal: 5, p_open: true }).status, 'invalid');
  assert.equal(me.call('club_create', { p_name: 'momiji', p_goal: 150_000, p_open: false }).status, 'ok');
  me.totalSteps += 30_000;
  const club = me.home().club;
  assert.ok(club && codeOk(club.number, 'club'));
  assert.deepEqual([club.people, club.made, club.steps, club.open], [1, 0, 0, false]);
});

test('保存した 見本が こわれていたら はじめから', () => {
  for (const bad of [null, 3, {}, { v: 2 }, { ...newDemo(), friends: 'x' }, { ...newDemo(), sent: null }, { ...newDemo(), club: 5 }]) assert.deepEqual(normalizeDemo(bad), newDemo());
  assert.equal(demoCall(newDemo(), 'shiranai', {}, { at: START, totalSteps: 0 }).reply.status, 'invalid');
});
