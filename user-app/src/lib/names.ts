// 名前の くらべかた。ログイン（M-02）と 管理者の「名前でさがす」（AP-02）で 使う。

import type { AppUser } from './types.ts';

/** 全角・半角のちがいと 姓と名のあいだの空白を そろえる（U-01「あけても あけなくても 大丈夫」） */
export function normalizeName(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, '');
}

/** 空白と 全角・半角に くわえて、カタカナも ひらがなに そろえる（「ヤマダ」「ﾔﾏﾀﾞ」「やまだ」を 同じに あつかう） */
function searchKey(text: string): string {
  return normalizeName(text).replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

/**
 * 名前でさがす（AP-02）。漢字・ひらがな・カタカナのどれでも、空白は気にしない。
 * 登録では よみがなを 聞かないので、よみがなが 無い人は 呼び名でも さがせるようにする。
 * さがす言葉だけでなく、くらべる名前のほうも 同じ形に そろえる（片方だけだと カタカナの名前が 見つからない）
 */
export function matchesName(user: Pick<AppUser, 'name' | 'kana' | 'nickname'>, query: string): boolean {
  const q = searchKey(query);
  return [user.name, user.kana, user.nickname].some((text) => text !== null && searchKey(text).includes(q));
}
