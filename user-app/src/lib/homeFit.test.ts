import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKY_CROP, homeFit, homeSceneHeight, numberEm } from './homeFit.ts';

test('デザインの 大きさ（393×852）では つめない', () => {
  assert.equal(homeFit(393, 852, 'normal'), 'full');
});

test('少し 短い 画面では 上の 空だけ 切る', () => {
  assert.equal(homeFit(412, 780, 'normal'), 'crop');
});

test('ブラウザの 帯で 短くなった スマホでは 絵と 台も つめる', () => {
  for (const [w, h] of [
    [390, 664],
    [360, 640],
    [375, 553],
  ] as const) {
    assert.equal(homeFit(w, h, 'normal'), 'tight', `${w}×${h}`);
    assert.equal(homeFit(w, h, 'xlarge'), 'tight', `${w}×${h} とても大きい`);
  }
});

test('画面が 短くなるほど つめる（とちゅうで ゆるく もどらない）', () => {
  const order = { full: 0, crop: 1, tight: 2 };
  for (const size of ['normal', 'large', 'xlarge'] as const) {
    let before = 0;
    for (let h = 1000; h >= 500; h -= 5) {
      const now = order[homeFit(390, h, size)];
      assert.ok(now >= before, `${size} 高さ ${h}`);
      before = now;
    }
  }
});

test('つめた 場面は もとより 高くならず、切る 空は まど・札（y=61）に かからない', () => {
  for (const size of ['normal', 'large', 'xlarge'] as const) {
    assert.ok(homeSceneHeight('tight', size) <= homeSceneHeight('full', size));
    assert.equal(homeSceneHeight('crop', size), homeSceneHeight('full', size));
  }
  assert.ok(SKY_CROP < 61);
});

test('数字の はばは けたが ふえると 広くなる', () => {
  assert.ok(numberEm('1,790') < numberEm('12,345'));
  assert.ok(numberEm('790') < numberEm('1,790'));
});
