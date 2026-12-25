// もらえるものが ふえた ことを 下のタブで 気づける しるし（控えめに。数は 出さない）。
// このファイルは React・絵・保存を 知らない（node --test で そのまま 読む）。

import { playOf } from './play.ts';
import { claimableQuests, type Quest } from './quests.ts';
import { newTitles } from './titles.ts';
import type { AppUser } from './types.ts';
import { claimableZukan } from './zukan.ts';

export interface News {
  /** たから：図鑑の ごほうびを 受け取れる */
  treasure: boolean;
  /** みんな：おだいの ごほうびを 受け取れる */
  together: boolean;
  /** 記録：新しい 称号が ある */
  records: boolean;
}

export const NO_NEWS: News = { treasure: false, together: false, records: false };

export function newsOf(user: Pick<AppUser, 'days' | 'game' | 'play' | 'dailyGoalSteps' | 'dayGoals'>, today: string, extra: readonly Quest[] = []): News {
  const play = playOf(user);
  return {
    treasure: claimableZukan(user.game.seen, play) > 0,
    together: claimableQuests({ days: user.days, play }, today, extra) > 0,
    records: newTitles(user).length > 0,
  };
}
