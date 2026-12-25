// 記録を見せる相手（U-08・M-03・M-04）の 名前と、見せるもの。
// 相手の名前は その人の データから 決める。ほかの人の名前を 出さない（監査指摘 H-01）。
// このファイルも 単体テスト（node --test）で動かすので、値の import には .ts を付ける。

import { careManagerName } from './admin.ts';
import type { AppUser, ShareTarget } from './types.ts';

export const SHARE_TARGETS = {
  /** name は サーバーから 施設の名前が 来る前・ブラウザの中だけの モードで 出す 名前 */
  facility: { name: 'てまりフィットネス', role: '施設のスタッフ' },
  careManager: { role: 'ケアマネージャー' },
} as const;

/**
 * 見せるもの。管理者に 見える 項目（サーバーの SQL の hoho.admin_user_json）と そろえる（M-03）。
 * 短いスマホでも ボタンを 押す前に 読めるように、2行に おさまる 長さに する（e2e の 57）
 */
export const SHARED_ITEMS = 'お名前・年齢・介護レベル・歩数・目標・歩いた距離・カロリー';

export interface ShareTargetView {
  id: ShareTarget;
  /** 台の 見出し */
  name: string;
  /** 見出しの下の 小さい文 */
  sub: string;
  /** やめる確認の「◯◯に 記録を見せるのを やめますか？」 */
  dialogName: string;
  /** やめる確認の「やめると、◯◯は あなたの歩数を 見られなくなります」 */
  who: string;
  /** 見る人が いるか。担当の方が 登録されていないときは false（同意していても まだ だれも 見ていない） */
  registered: boolean;
}

type ShareUser = Pick<AppUser, 'careManagerId' | 'careManagerName'> & {
  /** サーバーから来た 施設の名前。まだ 来ていないときは ない */
  facilityName?: string | null;
};

/**
 * その人が 記録を見せる相手。
 * serverOn：サーバーの モードか。サーバーの モードで 担当の名前が まだ 届いていないときは、見本の名前を あてずに
 * 「担当のケアマネージャー」とだけ 書く
 */
export function shareTargetsOf(user: ShareUser, serverOn: boolean): ShareTargetView[] {
  const facility = user.facilityName?.trim() || SHARE_TARGETS.facility.name;
  const { role } = SHARE_TARGETS.careManager;
  const registered = user.careManagerId !== null;
  const cm = registered ? (serverOn ? user.careManagerName?.trim() : careManagerName(user.careManagerId, user.careManagerName)) : null;
  return [
    { id: 'facility', name: facility, sub: SHARE_TARGETS.facility.role, dialogName: facility, who: SHARE_TARGETS.facility.role, registered: true },
    {
      id: 'careManager',
      name: role,
      sub: !registered ? '担当の方は まだ 登録されていません' : cm ? `${cm} さん` : `担当の${role}`,
      dialogName: cm ? `${cm}さん` : `担当の${role}`,
      who: cm ? `${cm.split(/\s/)[0]}さん` : '担当の方',
      registered,
    },
  ];
}
