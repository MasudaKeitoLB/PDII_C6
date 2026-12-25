import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTrial } from './stepTrials.ts';

const OK = { at: '2026-11-06T01:00:00.000Z', carry: 'hand', actual: 100, counts: { A: 102, B: 100, C: 90 } };

test('isTrial：いまの形と、端末の ない 前の形を 通す', () => {
  assert.equal(isTrial(OK), true);
  assert.equal(isTrial({ ...OK, env: { os: 'ios', browser: 'safari', rate: null } }), true);
});

test('isTrial：こわれた 行は 除く（画面が 落ちないように）', () => {
  const broken: unknown[] = [
    null,
    'x',
    [],
    {},
    { ...OK, counts: undefined },
    { ...OK, counts: { A: 1, B: 2 } },
    { ...OK, counts: { A: 1, B: '2', C: 3 } },
    { ...OK, carry: 'toString' },
    { ...OK, actual: 0 },
    { ...OK, at: 'きのう' },
    { ...OK, env: { os: 'windows', browser: 'safari', rate: 60 } },
    { ...OK, env: null },
  ];
  for (const v of broken) assert.equal(isTrial(v), false, JSON.stringify(v));
  assert.deepEqual([OK, ...broken].filter(isTrial), [OK]);
});
