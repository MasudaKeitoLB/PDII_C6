import { useMemo, useSyncExternalStore } from 'react';
import { dayKey, now } from '../lib/dates';
import { newsOf, NO_NEWS, type News } from '../lib/news';
import { getProvidedQuests, subscribeQuests } from '../lib/quests';
import { useAppState } from './AppState';

/** もらえるものが ふえた しるし（下のタブの 小さな 丸）。開いて 見る・受け取ると 消える */
export function useNews(): News {
  const { user } = useAppState();
  const extra = useSyncExternalStore(subscribeQuests, getProvidedQuests);
  const today = dayKey(now());
  return useMemo(() => (user ? newsOf(user, today, extra) : NO_NEWS), [user, today, extra]);
}
