import { useCallback, useEffect, useRef } from 'react';
import { createWakeKeeper, type WakeKeeper } from '../lib/wakeLock';

function createKeeper(): WakeKeeper {
  return createWakeKeeper({
    // 使えないブラウザ・https でないとき は navigator.wakeLock が ない
    request: 'wakeLock' in navigator && navigator.wakeLock ? () => navigator.wakeLock.request('screen') : null,
    now: () => Date.now(),
    setTimer: (run, ms) => window.setTimeout(run, ms),
    clearTimer: (id) => window.clearTimeout(id),
  });
}

/**
 * active の間、画面が 自動で 消えないようにする（M-07）。10分 歩かず さわらなければ やめる（N-18）。
 * もどり値は「いま 歩いた」を 知らせる 関数。画面を さわったのは ここで 聞く
 */
export function useScreenWakeLock(active: boolean): () => void {
  const keeper = useRef<WakeKeeper | null>(null);
  if (keeper.current === null) keeper.current = createKeeper();

  useEffect(() => {
    const k = keeper.current!;
    k.setActive(active);
    if (!active) return;
    const onTouch = () => k.touch();
    window.addEventListener('pointerdown', onTouch, { capture: true, passive: true });
    window.addEventListener('keydown', onTouch, true);
    return () => {
      window.removeEventListener('pointerdown', onTouch, true);
      window.removeEventListener('keydown', onTouch, true);
      k.setActive(false);
    };
  }, [active]);

  return useCallback(() => keeper.current?.touch(), []);
}
