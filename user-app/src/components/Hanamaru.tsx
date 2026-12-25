/** 花びら 8まいの ふち（まん中 20,20・半径 13 の 点を つなぐ） */
const PETALS = Array.from({ length: 9 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
  const point = `${(20 + 13 * Math.cos(a)).toFixed(1)} ${(20 + 13 * Math.sin(a)).toFixed(1)}`;
  return i === 0 ? `M${point}` : `A5.2 5.2 0 0 1 ${point}`;
}).join('');

/** 花まる：目標を 達成した日の スタンプ。意味は となりの 文字で 伝える */
export function Hanamaru({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" stroke="var(--color-vermilion)" strokeWidth={2.4} strokeLinecap="round" aria-hidden="true">
      <path d={PETALS} fill="var(--color-gold-pale)" />
      <path d="M20 20A2 2 0 0 1 24 20A4 4 0 0 1 16 20A6 6 0 0 1 28 20A8 8 0 0 1 12 20A8 8 0 0 1 20 12" />
    </svg>
  );
}
