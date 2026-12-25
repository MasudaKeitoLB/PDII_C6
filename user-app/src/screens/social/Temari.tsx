import type { CSSProperties } from 'react';
import s from './social.module.css';

const PETALS = 12;
const COLORS = ['var(--color-vermilion)', 'var(--color-gold)', 'var(--color-green)'];

/** みんなの 歩いた分で 色が つく てまり。ratio 0〜1 の 分だけ 花びらに 色が つく（数字は 画面の 文でも 出す） */
export function Temari({ ratio, size = 200, className }: { ratio: number; size?: number; className?: string }) {
  const filled = Math.min(PETALS, Math.floor(Math.max(0, ratio) * PETALS + 1e-9));
  return (
    <svg className={[s.temari, className].filter(Boolean).join(' ')} width={size} height={size} viewBox="0 0 200 200" aria-hidden="true" data-filled={filled}>
      <circle cx="100" cy="100" r="95" fill="var(--color-white)" stroke="var(--color-sumi)" strokeWidth="4" />
      {/* 地の 糸 */}
      {Array.from({ length: PETALS }, (_, i) => (
        <line key={i} x1="100" y1="100" x2="100" y2="9" stroke="var(--color-track)" strokeWidth="2" transform={`rotate(${i * 30 + 15} 100 100)`} />
      ))}
      {/* 菊の 花びら */}
      {Array.from({ length: PETALS }, (_, i) => {
        const on = i < filled;
        const color = COLORS[i % COLORS.length];
        return (
          <g key={i} transform={`rotate(${i * 30} 100 100)`} className={on ? s.petalOn : undefined} style={{ '--order': i } as CSSProperties}>
            <path d="M100 84 L84 40 L100 14 L116 40 Z" fill={on ? color : 'var(--color-kinari)'} stroke={on ? 'var(--color-sumi)' : 'var(--color-line)'} strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M100 74 L92 42 L100 28 L108 42 Z" fill="var(--color-white)" opacity={on ? 0.85 : 0.5} />
          </g>
        );
      })}
      <circle cx="100" cy="100" r="17" fill={filled === PETALS ? 'var(--color-gold)' : 'var(--color-gold-pale)'} stroke="var(--color-sumi)" strokeWidth="2.5" />
    </svg>
  );
}
