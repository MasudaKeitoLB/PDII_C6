import { useEffect, useState } from 'react';
import { homeFit, type HomeFit } from '../lib/homeFit';
import type { TextSize } from '../lib/types';
import { DEMO_BUILD, TABLET_WIDTH, useWideLayout } from './useWideLayout';

/** ホームの 場面を どこまで つめるか。パソコンの スマホの枠（393×852）の中では つめない */
export function useHomeFit(textSize: TextSize): HomeFit {
  const wide = useWideLayout();
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));
  useEffect(() => {
    // 画面の 向きや ブラウザの 帯の 出かたが かわったら 決めなおす
    const update = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  if (wide && DEMO_BUILD) return 'full';
  return homeFit(wide ? Math.min(size.width, TABLET_WIDTH) : size.width, size.height, textSize);
}
