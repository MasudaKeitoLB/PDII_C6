import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { TabId } from '../flow/routes';
import { BackButton } from './BackButton';
import { StepProgress } from './StepProgress';
import { TabBar } from './TabBar';
import styles from './Screen.module.css';

export type ScreenBackground = 'white' | 'kinari' | 'paper' | 'navy';

interface ScreenProps {
  /** 画面の名前（読み上げ用）。例：「登録① お名前」 */
  title: string;
  background?: ScreenBackground;
  onBack?: () => void;
  /** 戻るボタンの文字（「一覧」など 行き先を書いてもよい） */
  backLabel?: string;
  progress?: { current: number; total: number };
  /** 画面のいちばん上から始まる絵（はじめの画面・準備ができました） */
  scene?: ReactNode;
  /** 画面の下に固定するボタン */
  footer?: ReactNode;
  /** 下のボタンが2つのときの すきま（デザインでは 20 か 24） */
  footerGap?: number;
  /** 短いスマホの画面では 下の2つのボタンを 横に ならべて、中身を 広く 見せる */
  footerRow?: boolean;
  /** いちばん下のボタンと 画面の下（ホームバー）との すきま */
  footerBottom?: number;
  /** 下のタブを出す（冒険・記録・わたし） */
  tab?: TabId;
  /** 画面全体に重ねる部品（大きな一覧など） */
  overlay?: ReactNode;
  children: ReactNode;
}

const BACKGROUNDS: Record<ScreenBackground, string> = {
  white: 'var(--color-white)',
  kinari: 'var(--color-kinari)',
  paper: 'var(--color-paper)',
  navy: 'var(--color-navy)',
};

/** 1画面1アクション（N-04）の画面のわく。主ボタンはいつも画面の下（U-01 注記） */
export function Screen({ title, background = 'white', onBack, backLabel, progress, scene, footer, footerGap, footerRow = false, footerBottom, tab, overlay, children }: ScreenProps) {
  const hasHeader = Boolean(onBack || progress);
  const sectionRef = useRef<HTMLElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // 画面がかわったら、キーボードや読み上げの位置を 新しい画面に移す（入力欄がある画面は 入力欄のまま）
    const section = sectionRef.current;
    if (section && !section.contains(document.activeElement)) section.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    let startY = 0;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        startY = e.touches[0].clientY;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const currentY = e.touches[0].clientY;
      if (el.scrollTop <= 0 && currentY > startY && e.cancelable) {
        e.preventDefault();
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      className={styles.screen}
      style={{ '--screen-bg': BACKGROUNDS[background] } as CSSProperties}
      aria-label={title}
    >
      <div ref={scrollRef} className={styles.scroll}>
        {scene}
        {hasHeader && (
          <header className={styles.header}>
            {onBack && <BackButton onClick={onBack} label={backLabel} />}
            {progress && <StepProgress current={progress.current} total={progress.total} />}
          </header>
        )}
        <div className={styles.body}>{children}</div>
      </div>
      {footer && (
        <footer
          className={footerRow ? `${styles.footer} ${styles.footerRow}` : styles.footer}
          style={{ gap: footerGap, paddingBottom: footerBottom === undefined ? undefined : `calc(var(--safe-bottom) + ${footerBottom}px)` }}
        >
          {footer}
        </footer>
      )}
      {tab && <TabBar active={tab} />}
      {overlay}
    </section>
  );
}

/** 見出し：28px 太字。改行の位置はデザインどおり <br /> で指定する */
export function Heading({ children, className }: { children: ReactNode; className?: string }) {
  return <h1 className={[styles.heading, className].filter(Boolean).join(' ')}>{children}</h1>;
}

/** 見出しの下の説明：20px 墨（うすめ） */
export function Lead({ children, small = false, className }: { children: ReactNode; small?: boolean; className?: string }) {
  return <p className={[small ? styles.leadSmall : styles.lead, className].filter(Boolean).join(' ')}>{children}</p>;
}

/** 部品の下の小さな説明：18px */
export function Note({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={[styles.note, className].filter(Boolean).join(' ')}>{children}</p>;
}
