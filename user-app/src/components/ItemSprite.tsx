import { itemDef, type ItemSlot } from '../data/items';

/** 仮の 形（絵の 担当の ものが 来たら 置きかえる）：着ける所ごとの 形と、出やすさごとの 色 */
const SHAPE: Record<ItemSlot, string> = {
  hat: 'M12 8H28V20H36V28H4V20H12Z',
  cloth: 'M12 8H28L38 16L32 22V34H8V22L2 16Z',
  tool: 'M18 4H26V10H22V36H16V10H18Z',
  charm: 'M14 8H26L34 16V26L26 34H14L6 26V16Z',
};
const COLOR = { 1: 'var(--color-bar)', 2: 'var(--color-navy-2)', 3: 'var(--color-gold)' } as const;

/** 手に入る ものの 絵。hidden は まだ 持っていないときの うすい 形。名前は となりの 文字で 伝える */
export function ItemSprite({ id, size, hidden = false }: { id: string; size: number; hidden?: boolean }) {
  const item = itemDef(id);
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" data-item={id} style={{ display: 'block' }}>
      <path
        d={SHAPE[item?.slot ?? 'charm']}
        fill={hidden ? 'var(--color-track)' : COLOR[item?.rarity ?? 1]}
        stroke={hidden ? 'none' : 'var(--color-sumi)'}
        strokeWidth={2}
      />
    </svg>
  );
}
