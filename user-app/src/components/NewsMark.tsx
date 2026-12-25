import type { ReactNode } from 'react';
import s from './NewsMark.module.css';

/** アイコンの 右上に つける 控えめな しるし。目で 見る しるしだけなので、読み上げの ことばは 使う所で そえる */
export function NewsMark({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <span className={s.host}>
      {children}
      {show && <span className={s.mark} data-news-mark aria-hidden="true" />}
    </span>
  );
}
