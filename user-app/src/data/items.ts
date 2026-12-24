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
  // ぼうし：図鑑の ごほうびの かざり糸（道ごとに 1本。順番は ZUKAN_THREADS）
  { id: 'hat-sakura', name: 'さくらの かざり糸', slot: 'hat', rarity: 1, note: 'ぼうしの 帯が さくら色に なります', from: ['gacha', 'zukan'] },
  { id: 'hat-wakakusa', name: 'わかくさの かざり糸', slot: 'hat', rarity: 2, note: '田んぼ道の 若草色。葉っぱの かざりつき', from: ['zukan'] },
  { id: 'hat-akane', name: 'あかねの かざり糸', slot: 'hat', rarity: 2, note: '夕やけの 色。小さな ちょうちんつき', from: ['zukan'] },
  { id: 'hat-sora', name: 'そらの かざり糸', slot: 'hat', rarity: 2, note: '海べの 空の 色。しずくの かざりつき', from: ['zukan'] },
  { id: 'hat-kogane', name: 'こがねの かざり糸', slot: 'hat', rarity: 2, note: 'みのりの 金色。いちょうの かざりつき', from: ['zukan'] },
  { id: 'hat-ai', name: 'あいの かざり糸', slot: 'hat', rarity: 2, note: '雪の 夜の 色。雪の 花の かざりつき', from: ['zukan'] },
  { id: 'hat-fuji', name: 'ふじの かざり糸', slot: 'hat', rarity: 2, note: 'めぐりの丘の 色。ふじの 花の かざりつき', from: ['zukan'] },
  // ぼうし
  { id: 'hat-tenugui', name: 'まめしぼりの 手ぬぐい', slot: 'hat', rarity: 1, note: 'きゅっと 結んで、さあ 出かけましょう', from: ['gacha'] },
  { id: 'hat-mugiwara', name: '麦わらぼうし', slot: 'hat', rarity: 1, note: 'つばが 広くて、日ざしの 中でも すずしい', from: ['gacha'] },
  { id: 'hat-keito', name: '毛糸の ぼうし', slot: 'hat', rarity: 1, note: '手あみの ぼうし。てっぺんに 丸い ふさ', from: ['gacha'] },
  { id: 'hat-toriuchi', name: '鳥打ちぼう', slot: 'hat', rarity: 2, note: '茶の こうし柄。町へ 出かける 日に', from: ['gacha', 'stamp'] },
  { id: 'hat-sugegasa', name: 'すげがさ', slot: 'hat', rarity: 2, note: 'むかしの 旅の 人の かさ。雨も 日も よけます', from: ['gacha'] },
  { id: 'hat-shirotsume', name: 'しろつめ草の かんむり', slot: 'hat', rarity: 3, note: '野原で あんだ 花の わ。なつかしい においです', from: ['gacha', 'quest'] },
  { id: 'hat-hanagasa', name: '花がさ', slot: 'hat', rarity: 3, note: 'おどりの 日の かさ。赤い 花が ならびます', from: ['gacha', 'title'] },
  // きもの
  { id: 'cloth-kasuri', name: 'かすりの きもの', slot: 'cloth', rarity: 1, note: '紺に 白い もよう。ふだん着の きものです', from: ['gacha'] },
  { id: 'cloth-shima', name: 'しまの きもの', slot: 'cloth', rarity: 1, note: '茶の たてじま。すっきり 見えます', from: ['gacha'] },
  { id: 'cloth-kappogi', name: 'かっぽう着', slot: 'cloth', rarity: 1, note: '台所の 白い 上着。よごれを 気にせず 歩けます', from: ['gacha'] },
  { id: 'cloth-kon', name: '紺の はっぴ', slot: 'cloth', rarity: 2, note: 'お祭りの 日の 色です', from: ['gacha'] },
  { id: 'cloth-yukata', name: 'あさがおの ゆかた', slot: 'cloth', rarity: 2, note: '夏の 夕すずみに。青い あさがおの 柄', from: ['gacha', 'quest'] },
  { id: 'cloth-hanten', name: 'わた入れ はんてん', slot: 'cloth', rarity: 2, note: 'ふじ色で ふっくら。寒い 日も ぽかぽか', from: ['gacha', 'stamp'] },
  { id: 'cloth-haori', name: '若草の はおり', slot: 'cloth', rarity: 3, note: '白い ひもを 結んだ、よそゆきの はおり', from: ['gacha', 'title'] },
  { id: 'cloth-chanchanko', name: '赤い ちゃんちゃんこ', slot: 'cloth', rarity: 3, note: 'そでの ない 赤い 上着。おいわいの 色です', from: ['gacha', 'title'] },
  // つえ
  { id: 'tool-take', name: '竹の つえ', slot: 'tool', rarity: 1, note: '青竹の つえ。かるくて 手に なじみます', from: ['gacha'] },
  { id: 'tool-kazaguruma', name: 'かざぐるまの つえ', slot: 'tool', rarity: 1, note: '歩くと くるくる 回りそうです', from: ['gacha'] },
  { id: 'tool-suzu', name: 'すずの つえ', slot: 'tool', rarity: 2, note: '一歩ごとに ちりんと 鳴りそうです', from: ['gacha', 'stamp'] },
  { id: 'tool-kasa', name: '赤い 番がさ', slot: 'tool', rarity: 2, note: 'たたんだ かさを つえの かわりに', from: ['gacha'] },
  { id: 'tool-sakura', name: 'さくらの 枝の つえ', slot: 'tool', rarity: 2, note: '枝の 先に 花が さいています', from: ['gacha', 'quest'] },
  { id: 'tool-temari', name: 'てまりの つえ', slot: 'tool', rarity: 3, note: '先に 小さな てまりが ついています', from: ['gacha', 'zukan'] },
  { id: 'tool-chochin', name: 'ちょうちんの つえ', slot: 'tool', rarity: 3, note: '夕ぐれの 道を やさしく てらします', from: ['gacha', 'title'] },
  // かざり：いたずらものの 落としもの（道ごとに 3つ）
  { id: 'charm-ishi', name: 'まるい 小石', slot: 'charm', rarity: 1, note: '道で ひろった すべすべの 石です', from: ['drop'], area: 1 },
  { id: 'charm-shiori', name: 'おし花の しおり', slot: 'charm', rarity: 2, note: '春の 花を 本に はさんで つくりました', from: ['drop'], area: 1 },
  { id: 'charm-uguisu', name: 'うぐいす笛', slot: 'charm', rarity: 3, note: 'ふくと ホーホケキョと 鳴ります', from: ['drop'], area: 1 },
  { id: 'charm-ume', name: '青い 梅の実', slot: 'charm', rarity: 1, note: '梅ぼしに しようか、梅酒に しようか', from: ['drop'], area: 2 },
  { id: 'charm-sasabune', name: 'ささ舟', slot: 'charm', rarity: 2, note: 'ささの 葉を 折って、小川に うかべます', from: ['drop'], area: 2 },
  { id: 'charm-taketonbo', name: '竹とんぼ', slot: 'charm', rarity: 3, note: '両手で くるっと 回すと、空へ とびます', from: ['drop'], area: 2 },
  { id: 'charm-bidama', name: 'ビー玉', slot: 'charm', rarity: 1, note: '光に かざすと、中の もようが きれいです', from: ['drop'], area: 3 },
  { id: 'charm-senko', name: 'せんこう花火', slot: 'charm', rarity: 2, note: 'ぱちぱちと 小さく ひらく 夏の 花', from: ['drop'], area: 3 },
  { id: 'charm-yoyo', name: '水ヨーヨー', slot: 'charm', rarity: 3, note: '縁日で つった 水ふうせん。ぽんぽん はずみます', from: ['drop'], area: 3 },
  { id: 'charm-sakuragai', name: 'さくら貝', slot: 'charm', rarity: 1, note: '波うちぎわで 見つけた うすべに色の 貝', from: ['drop'], area: 4 },
  { id: 'charm-hoshizuna', name: '星の 砂', slot: 'charm', rarity: 2, note: '小びんの 中に、星の 形の 砂が 入っています', from: ['drop'], area: 4 },
  { id: 'charm-ukidama', name: 'ガラスの うき玉', slot: 'charm', rarity: 3, note: '漁の あみに ついていた 青い 玉です', from: ['drop'], area: 4 },
  { id: 'charm-donguri', name: 'どんぐり', slot: 'charm', rarity: 1, note: 'ぼうしを かぶった まるい 木の実', from: ['drop'], area: 5 },
  { id: 'charm-matsukasa', name: 'まつぼっくり', slot: 'charm', rarity: 2, note: '晴れの 日は ひらき、雨の 日は とじます', from: ['drop'], area: 5 },
  { id: 'charm-mushikago', name: 'すず虫の かご', slot: 'charm', rarity: 3, note: '秋の 夜に リーンリーンと 聞こえます', from: ['drop'], area: 5 },
  { id: 'charm-nanten', name: 'なんてんの 実', slot: 'charm', rarity: 1, note: '「難を 転じる」えんぎの よい 赤い 実', from: ['drop'], area: 6 },
  { id: 'charm-yukiusagi', name: '雪うさぎ', slot: 'charm', rarity: 2, note: '赤い 目と 葉っぱの 耳の、雪の うさぎ', from: ['drop'], area: 6 },
  { id: 'charm-waragutsu', name: 'わらぐつ', slot: 'charm', rarity: 3, note: '雪の 道でも 足が あたたかい、むかしの くつ', from: ['drop'], area: 6 },
  { id: 'charm-otedama', name: 'お手玉', slot: 'charm', rarity: 1, note: '中は あずき。ひとつ ふたつと なげましょう', from: ['drop'], area: 7 },
  { id: 'charm-kamifusen', name: '紙ふうせん', slot: 'charm', rarity: 2, note: '息を ふきこんで、手の ひらで ぽんぽん', from: ['drop'], area: 7 },
  { id: 'charm-dendendaiko', name: 'でんでんだいこ', slot: 'charm', rarity: 3, note: 'くるくる 回すと、てんてんと 鳴ります', from: ['drop'], area: 7 },
] as const satisfies readonly ItemDef[];

export type ItemId = (typeof ITEMS)[number]['id'];

const BY_ID = new Map<string, ItemDef>(ITEMS.map((i) => [i.id, i]));

/** 知らない id（あとの版で 消えた ものなど）は null */
export function itemDef(id: string): ItemDef | null {
  return BY_ID.get(id) ?? null;
}

/** 図鑑の ごほうびの かざり糸。1つ目が 一の道（その道の ふつうの敵 12体を そろえた ときに もらえる） */
export const ZUKAN_THREADS = ['hat-sakura', 'hat-wakakusa', 'hat-akane', 'hat-sora', 'hat-kogane', 'hat-ai', 'hat-fuji'] as const satisfies readonly ItemId[];
/** 七つの道の 98体を そろえた ときの つえ */
export const ZUKAN_STAFF: ItemId = 'tool-temari';
