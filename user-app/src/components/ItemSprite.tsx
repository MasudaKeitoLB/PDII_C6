import { itemDef, type ItemSlot } from '../data/items';

const COLOR: Record<ItemSlot, string> = { hat: '#F2A7B8', cloth: '#2D3A6B', tool: '#D9822B', charm: '#8FD0F2' };

/** 仮の 部品：art 担当の ItemSprite が 来たら 置きかえる（props の 形は 同じ） */
export function ItemSprite({ id, size, hidden = false }: { id: string; size: number; hidden?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: 'block', opacity: hidden ? 0.3 : 1 }} data-item={id}>
      <path d="M3 3H13V13H3Z" fill="#1E1B18" />
      <path d="M4 4H12V12H4Z" fill={COLOR[itemDef(id)?.slot ?? 'charm']} />
      <path d="M5 5H7V7H5Z" fill="#FFFFFF" />
    </svg>
  );
}
