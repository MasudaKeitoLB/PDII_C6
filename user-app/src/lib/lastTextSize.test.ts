import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getLastTextSize, setLastTextSize } from './lastTextSize.ts';
import { writeJson } from './storage.ts';

test('さいごに 使った 文字の大きさを 覚える。無い・こわれた 値は ふつう', () => {
  assert.equal(getLastTextSize(), 'normal');
  setLastTextSize('xlarge');
  assert.equal(getLastTextSize(), 'xlarge');
  setLastTextSize('normal');
  assert.equal(getLastTextSize(), 'normal');
  for (const v of ['huge', 3, null, {}]) {
    writeJson('hoho.lastTextSize', v);
    assert.equal(getLastTextSize(), 'normal');
  }
});
