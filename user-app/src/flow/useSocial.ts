import { useEffect, useSyncExternalStore } from 'react';
import { getSocial, isDemoSocial, loadSocial, subscribeSocial, type SocialView } from '../lib/social';
import { NOTHING_SEEN } from '../lib/socialSeen';
import { useUser } from './AppState';

/**
 * ともだち・歩く会・ありがとうの 記録。画面を 開いたとき・画面に もどったとき・つながったときに 受けとりなおす。
 * 見本の 会は 歩いた分を すぐ 足すので、歩数が ふえたときも 受けとりなおす
 */
export function useSocial(): SocialView {
  const user = useUser();
  const view = useSyncExternalStore(subscribeSocial, getSocial);
  const demo = isDemoSocial(user);
  const demoSteps = demo ? user.game.totalSteps : 0;

  useEffect(() => {
    void loadSocial(user.id);
  }, [user.id, demoSteps]);

  useEffect(() => {
    const reload = () => {
      if (document.visibilityState !== 'hidden') void loadSocial(user.id);
    };
    window.addEventListener('online', reload);
    document.addEventListener('visibilitychange', reload);
    return () => {
      window.removeEventListener('online', reload);
      document.removeEventListener('visibilitychange', reload);
    };
  }, [user.id]);

  return view.userId === user.id ? view : { userId: user.id, demo, phase: 'loading', home: null, seen: NOTHING_SEEN, busy: false };
}
