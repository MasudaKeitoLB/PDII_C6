import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canApplyUpdate, FRESH_MS, type UpdateMoment } from './swUpdate.ts';

const opened: UpdateMoment = { hash: '', touched: false, locked: false, freshForMs: 500 };

test('開いたばかりで さわっていない ホームや はじめの画面なら 新しい版に 切りかえる', () => {
  for (const hash of ['', '#home', '#start', '#records', '#records-month', '#me']) {
    assert.equal(canApplyUpdate({ ...opened, hash }), true, hash);
  }
});

test('登録・ログイン・変更・管理者・成果の画面では 切りかえない', () => {
  const screens = ['#register-name', '#register-height', '#login-birthday', '#me-goal', '#me-profile-name', '#me-share-stop', '#adventure-result', '#level-up', '#admin-login', '#admin-pc-user', '#check-steps'];
  for (const hash of screens) assert.equal(canApplyUpdate({ ...opened, hash }), false, hash);
});

test('歩いている間は 切りかえない', () => {
  assert.equal(canApplyUpdate({ ...opened, locked: true }), false);
});

test('一度でも さわったら 切りかえない', () => {
  assert.equal(canApplyUpdate({ ...opened, touched: true }), false);
});

test('開いてから 時間が たったら 切りかえない', () => {
  assert.equal(canApplyUpdate({ ...opened, freshForMs: FRESH_MS }), true);
  assert.equal(canApplyUpdate({ ...opened, freshForMs: FRESH_MS + 1 }), false);
});
