import { useEffect, useSyncExternalStore } from 'react';
import { useAppState, useUser } from '../../flow/AppState';
import { toQuests } from '../../lib/content';
import { useUserContents } from '../../lib/contentStore';
import { dayKey, now } from '../../lib/dates';
import { noticesFor } from '../../lib/noticeFeed';
import { notifyOnce } from '../../lib/notices';
import { getProvidedQuests, provideQuests, subscribeQuests } from '../../lib/quests';

/**
 * 利用者が 入っている 間、どの 画面でも うしろで 動く（画面には 何も 出さない）。
 * 運営者が 公開した おだいを おだいの 画面に 渡し（S-14 → S-02）、お知らせを 出す（S-12）。
 */
export function UserFeed() {
  const user = useUser();
  const { walk } = useAppState();
  const { contents } = useUserContents(user.id);
  const provided = useSyncExternalStore(subscribeQuests, getProvidedQuests);
  const today = dayKey(now());
  const idle = walk === 'idle';

  useEffect(() => provideQuests(toQuests(contents)), [contents]);
  useEffect(() => () => provideQuests([]), []);

  useEffect(() => {
    // 歩きおわってから 知らせる（歩いている 間に 画面を 見せない）。何度 呼んでも 1回しか 出ない
    if (idle) for (const n of noticesFor(user, today, provided)) notifyOnce(user.id, n.kind, n.key, n.text);
  }, [idle, user, today, provided]);

  return null;
}
