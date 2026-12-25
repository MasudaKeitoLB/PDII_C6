// 使い方（S-01）を いつ 案内するか。このファイルは React・保存を 知らない（node --test で そのまま 読む）。

import { playOf, type PlayState } from './play.ts';
import type { AppUser } from './types.ts';

/**
 * ホームで 1回だけ 使い方を 案内するか。
 * まだ 一度も 歩いていない 人（はじめて 登録した人）にだけ 出す。前から 使っている人は 歩いた記録が あるので 出ない。
 * 見た・とばした・「あとで」を 押した ときは tutorialAt が 入り、それからは 出ない
 */
export function needsTutorial(user: Pick<AppUser, 'play' | 'days' | 'game' | 'sample'>): boolean {
  return !user.sample && playOf(user).tutorialAt === null && user.game.totalSteps === 0 && !Object.values(user.days).some((n) => n > 0);
}

/** 使い方を 見おわった（とばした）。前に 見た日時が あれば 変えない */
export function keepTutorial(play: PlayState, at: Date): PlayState {
  return play.tutorialAt === null ? { ...play, tutorialAt: at.toISOString() } : play;
}
