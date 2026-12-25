import { hiddenArt, itemArt } from '../data/itemPixels';
import { PixelSprite } from './StageGimmicks';

interface ItemSpriteProps {
  /** ものの id（data/items.ts）。知らない id は 小さな ふくろの 絵に なる */
  id: string;
  /** はばと 高さ（px） */
  size: number;
  /** まだ 持っていない とき：黒い 影では なく、うすい 色の 形だけ 見せる */
  hidden?: boolean;
}

/** 手に入る ものの ドット絵。かざりなので 読み上げない（名前は まわりの文で 伝える） */
export function ItemSprite({ id, size, hidden = false }: ItemSpriteProps) {
  const art = itemArt(id);
  return (
    <span aria-hidden="true" data-item={id} data-hidden={hidden || undefined} style={{ display: 'block', flex: 'none', width: size, height: size }}>
      <PixelSprite art={hidden ? hiddenArt(art) : art} style={{ width: size, height: size }} />
    </span>
  );
}
