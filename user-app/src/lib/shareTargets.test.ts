import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSampleUsers, OTHER_CARE_MANAGER_ID, SAMPLE_CARE_MANAGER_ID } from './sampleData.ts';
import { SHARED_ITEMS, shareTargetsOf } from './shareTargets.ts';

const careManager = (user: Parameters<typeof shareTargetsOf>[0], serverOn: boolean) => {
  const { name, sub, dialogName, who, registered } = shareTargetsOf(user, serverOn)[1];
  return { name, sub, dialogName, who, registered };
};

test('サンプルの人は、その人の 本当の担当の名前が 出る（吉田さんは 木村さん、山田さんは 佐藤さん・H-01）', () => {
  const users = buildSampleUsers(new Date(2026, 11, 25, 11, 0));
  const named = (name: string) => {
    const user = users.find((u) => u.name === name);
    assert.ok(user);
    return careManager(user, false);
  };
  assert.deepEqual(named('吉田 千代'), { name: 'ケアマネージャー', sub: '木村 和也 さん', dialogName: '木村 和也さん', who: '木村さん', registered: true });
  assert.deepEqual(named('山田 花子'), { name: 'ケアマネージャー', sub: '佐藤 恵子 さん', dialogName: '佐藤 恵子さん', who: '佐藤さん', registered: true });
});

test('担当の方が いないときは、だれの名前も 出さない', () => {
  for (const serverOn of [true, false]) {
    const view = careManager({ careManagerId: null }, serverOn);
    assert.equal(view.registered, false);
    assert.equal(view.sub, '担当の方は まだ 登録されていません');
    assert.doesNotMatch(JSON.stringify(view), /佐藤|木村/);
  }
});

test('サーバーの モード：届いた名前を 出し、届いていなければ 見本の名前を あてない', () => {
  assert.equal(careManager({ careManagerId: SAMPLE_CARE_MANAGER_ID, careManagerName: '山本　一郎' }, true).who, '山本さん');
  for (const careManagerName of [undefined, null, ' ']) {
    const view = careManager({ careManagerId: OTHER_CARE_MANAGER_ID, careManagerName }, true);
    assert.deepEqual(view, { name: 'ケアマネージャー', sub: '担当のケアマネージャー', dialogName: '担当のケアマネージャー', who: '担当の方', registered: true });
  }
});

test('施設の名前は サーバーから 来たもの。来ていなければ 既定の名前', () => {
  const facility = (facilityName?: string | null) => shareTargetsOf({ careManagerId: null, facilityName }, true)[0];
  assert.deepEqual([facility('ひまわり体操室').name, facility('ひまわり体操室').dialogName], ['ひまわり体操室', 'ひまわり体操室']);
  for (const name of [undefined, null, '']) assert.equal(facility(name).name, 'てまりフィットネス');
});

test('見せるものの 文に、管理者に 見える 項目が ぜんぶ ある（M-03）', () => {
  for (const item of ['お名前', '年齢', '介護レベル', '目標歩数', '歩数', '歩いた距離', '消費カロリー']) assert.ok(SHARED_ITEMS.split('・').includes(item), item);
});
