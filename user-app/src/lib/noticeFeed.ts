// いま お知らせに できる こと（S-12）：おだいの ごほうび・おだいの はじまり・今日の 目標。
// 1日 1回しか 出ないので、めったに 無い ものから 先に ならべる。出すか どうかは notices.ts の notifyOnce が 決める。

import { formatSteps } from './health.ts';
import type { NoticeKind } from './notices.ts';
import { playOf } from './play.ts';
import { questBoard, questProgress, shiftDay, type Quest } from './quests.ts';
import type { AppUser } from './types.ts';

/** はじまってから この日数の 間だけ「はじまりました」と 知らせる（終わりごろに 入に した人へ 古い お知らせを 出さない） */
const NEW_DAYS = 7;

export interface NoticeRequest {
  kind: NoticeKind;
  key: string;
  text: string;
}

export function noticesFor(user: Pick<AppUser, 'days' | 'dailyGoalSteps' | 'play'>, today: string, provided: readonly Quest[]): NoticeRequest[] {
  const play = playOf(user);
  const board = questBoard({ days: user.days, play }, today, provided);
  const open = board.active.filter((q) => !(q.id in play.quests));
  const done = open.filter((q) => questProgress(q, user.days).done);
  const started = open.filter((q) => !done.includes(q) && q.start > shiftDay(today, -NEW_DAYS));
  const list: NoticeRequest[] = [
    ...[...board.waiting, ...done].map((q) => ({ kind: 'quest' as const, key: `gohobi:${q.id}`, text: `おだい「${q.title}」の ごほうびを 受け取れます` })),
    ...started.map((q) => ({ kind: 'quest' as const, key: q.id, text: `新しい おだい「${q.title}」が はじまりました` })),
  ];
  if ((user.days[today] ?? 0) >= user.dailyGoalSteps) list.push({ kind: 'goal', key: today, text: `今日の 目標 ${formatSteps(user.dailyGoalSteps)}歩に とどきました` });
  return list;
}
