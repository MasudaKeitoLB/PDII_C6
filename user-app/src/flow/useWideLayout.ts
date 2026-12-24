import { useEffect, useState } from 'react';

/** 確認用の パネルと 枠を 使う ビルドか（開発・動作テスト・デモ）。公開用（production）では 使わない */
export const DEMO_BUILD = import.meta.env.MODE !== 'production';

/** 公開用を 広い画面で 開いたときの 画面の はば（App.module.css の .tablet と そろえる） */
export const TABLET_WIDTH = 480;

/** パソコンで開いたとき（確認用のパネルと スマホの枠を ならべる広さ）か */
export function useWideLayout() {
  const query = '(min-width: 720px) and (min-height: 560px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setWide(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return wide;
}
