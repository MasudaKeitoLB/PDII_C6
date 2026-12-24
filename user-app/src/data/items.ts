// 手に入る もの（S-07 ガチャ・S-08 アイテムドロップ・S-09 スキン）の 表。
// 絵は components/ItemSprite.tsx。このファイルは データだけ（node --test で そのまま 読む）。

/** 着ける所。hat：ぼうし、cloth：きもの、tool：つえ、charm：集めるだけの かざり */
export type ItemSlot = 'hat' | 'cloth' | 'tool' | 'charm';
/** 手に入る 所 */
export type ItemSource = 'gacha' | 'drop' | 'quest' | 'stamp' | 'title' | 'zukan';

export interface ItemDef {
  id: string;
  name: string;
  slot: ItemSlot;
  /** 出やすさ。1：よく出る、2：ときどき、3：めずらしい */
  rarity: 1 | 2 | 3;
  /** 図鑑や 着がえで 出す 一言 */
  note: string;
  from: readonly ItemSource[];
  /** 敵が 落とす ものは、どの道（エリア 1〜7）で 出るか */
  area?: 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

export const ITEMS = [
  { id: 'hat-sakura', name: 'さくらの かざり糸', slot: 'hat', rarity: 1, note: 'ぼうしの 帯が さくら色に なります', from: ['gacha', 'zukan'] },
  { id: 'cloth-kon', name: '紺の はっぴ', slot: 'cloth', rarity: 2, note: 'お祭りの 日の 色です', from: ['gacha'] },
  { id: 'tool-temari', name: 'てまりの つえ', slot: 'tool', rarity: 3, note: '先に 小さな てまりが ついています', from: ['gacha', 'zukan'] },
  { id: 'charm-ishi', name: 'まるい 小石', slot: 'charm', rarity: 1, note: '道で ひろった すべすべの 石です', from: ['drop'], area: 1 },
] as const satisfies readonly ItemDef[];

export type ItemId = (typeof ITEMS)[number]['id'];

const BY_ID = new Map<string, ItemDef>(ITEMS.map((i) => [i.id, i]));

/** 知らない id（あとの版で 消えた ものなど）は null */
export function itemDef(id: string): ItemDef | null {
  return BY_ID.get(id) ?? null;
}
