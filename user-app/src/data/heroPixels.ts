// 主人公が ぼうし・きもの・つえを 身に つけた ときの 絵の もと。文字の マス目（1マス 5px）。
// - HERO_FRAMES：今の hero.svg・hero-*.svg を そのまま マス目に 写した もの（SVG と 同じ ことは heroLook.test.ts で 確かめる）
// - HERO_HATS・HERO_CLOTHS・HERO_TOOLS：data/items.ts の id ごとの 着がえの 絵。立った 絵の 位置で 書く
// 重ねかたは lib/heroLook.ts。着がえが 無い ときは ここを 使わず、今の SVG を そのまま 出す。
// 色の 文字は data/itemPixels.ts の ITEM_COLORS と 同じ（コマの 中の 文字だけ HERO_COLORS）。

import type { ItemId } from './items.ts';

export type HeroFrame = 'stand' | 'attack' | 'cheer' | 'walk1' | 'walk2' | 'walk3' | 'walk4';

/** コマの 文字の 色と 役目（今の hero.svg の 13色） */
export const HERO_COLORS: Readonly<Record<string, string>> = {
  a: '#1E1B18', // りんかく・目
  b: '#2F8F55', // ぼうし
  c: '#1F6E43', // ぼうしの つば
  d: '#FFC53D', // ぼうしの 帯（てまりを 出す コマでは てまりにも）
  e: '#7A4A26', // かみ・くつ
  f: '#F7CDA4', // はだ
  g: '#F2998A', // ほお（てまりにも）
  h: '#FFFFFF', // えり・ぼうしの ひかり
  i: '#E8732C', // 上着
  j: '#B9531A', // 上着の かげ
  k: '#34477A', // ズボン
  l: '#B87736', // つえ
  m: '#7F4F22', // つえの かげ
};

export const HERO_FRAMES: Readonly<Record<HeroFrame, readonly string[]>> = {
  // hero.svg
  stand: [
    '.....aaaaaa......',
    '...aabbbbbbaa....',
    '..abbhbbbbbbba...',
    '..abhbbbbbbbba...',
    '.adddddddddddda..',
    'accccccccccccccaa',
    '.aaeeffffffffaa..',
    '..aefffffffffa...',
    '..aeffafffaffa...',
    '..aeffafffaffa...',
    '..aefggffffgga...',
    '...affffffffa....',
    '....aaaaaaaa..ll.',
    '...aiihhhhiia.lm.',
    '..aiiiihhiiiialm.',
    '..ajiiiiiiiiffam.',
    '..ajiiiiiiiiffam.',
    '...ajjjjjjjjja.m.',
    '...akkkkkkkkka.m.',
    '...akkka.akkka.m.',
    '..aeeeea.aeeeeam.',
    '..aaaaaa.aaaaaam.',
  ],
  // hero-attack.svg
  attack: [
    '.................',
    '.....aaaaaa......',
    '...aabbbbbbaa....',
    '..abbhbbbbbbba...',
    '..abhbbbbbbbba...',
    '.adddddddddddd...',
    'accccccccccccc...',
    '.aaeeffffffffa...',
    '..aefffffffffa...',
    '..aeffafffaffa...',
    '..aeffafffaffa...',
    '..aefggffffgga...',
    '...affffffff....d',
    '....aaaaaaaa....d',
    '...aiihhhhiiaaaaa',
    '..aiiiihhiiiagdga',
    '..ajiiiiiiiiadgda',
    '..ajiiiiiiaffgdga',
    '...ajjjjjjaffaaa.',
    '.akkka....akkka..',
    'aeeeea....aeeeea.',
    'aaaaaa....aaaaaa.',
  ],
  // hero-cheer.svg
  cheer: [
    '.....aaaaaa......',
    '...aabbbbbbaa....',
    '..abbhbbbbbbba...',
    '..abhbbbbbbbba...',
    '.adddddddddddd...',
    'accccccccccccc...',
    '.aaeeffffffffa...',
    '.aaefffffffffa.a.',
    'afaeffafffaffa.fa',
    'afaeffafffaffa.fa',
    'aiaefggaaafgga.ia',
    'ai.affffffffa..ia',
    'aii.aaaaaaaa..iia',
    'aiijiihhhhiiajiia',
    '..aiiiihhiii.....',
    '..ajiiiiiiii.....',
    '..ajiiiiiiii.....',
    '...ajjjjjjjj.....',
    '...akkkkkkkkka...',
    '...akkka.akkka...',
    '..aeeeea.aeeeea..',
    '..aaaaaa.aaaaaa..',
  ],
  // hero-walk-1.svg
  walk1: [
    '.................',
    '.....aaaaaa......',
    '...aabbbbbbaa....',
    '..abbhbbbbbbba...',
    '..abhbbbbbbbba...',
    '.adddddddddddd...',
    'accccccccccccc...',
    '.aaeeffffffffa...',
    '..aefffffffffa...',
    '..aeffafffaffa...',
    '..aeffafffaffa...',
    '..aefggffffgga...',
    '...affffffffa.ll.',
    '....aaaaaaaa..lm.',
    '...aiihhhhiia.lm.',
    '..aiiiihhiiiialm.',
    'aaajiiiiiiiiffam.',
    'ffajiiiiiiiiffam.',
    'ffaajjjjjjjjja.m.',
    'aaakkka..akkka.m.',
    '.aeeeea..aeeeeam.',
    '.aaaaaa..aaaaaam.',
  ],
  // hero-walk-2.svg
  walk2: [
    '.....aaaaaa......',
    '...aabbbbbbaa....',
    '..abbhbbbbbbba...',
    '..abhbbbbbbbba...',
    '.adddddddddddd...',
    'accccccccccccc...',
    '.aaeeffffffffa...',
    '..aefffffffffa...',
    '..aeffafffaffa...',
    '..aeffafffaffa...',
    '..aefggffffgga...',
    '...affffffffa....',
    '....aaaaaaaa..ll.',
    '...aiihhhhiia.lm.',
    '..aiiiihhiiiialm.',
    '..ajiiiiiiiiffam.',
    '..ajiiiiiiiiffam.',
    '...ajjjjjjjjja.m.',
    '...akkkkkkkkka.m.',
    '..aeeeea.akkka.m.',
    '..aaaaaa.aeeeeam.',
    '.........aaaaaam.',
  ],
  // hero-walk-3.svg
  walk3: [
    '.................',
    '.....aaaaaa......',
    '...aabbbbbbaa....',
    '..abbhbbbbbbba...',
    '..abhbbbbbbbba...',
    '.adddddddddddd...',
    'accccccccccccc...',
    '.aaeeffffffffa...',
    '..aefffffffffa...',
    '..aeffafffaffa...',
    '..aeffafffaffa...',
    '..aefggffffgga...',
    '...affffffffa.ll.',
    '....aaaaaaaa..lm.',
    '...aiihhhhiia.lm.',
    '..aiiiihhiiiialm.',
    '..ajiiiiiiiiffam.',
    '..ajiiiiiiiiffam.',
    '...ajjjjjjjjff.m.',
    '...akkka.akkaa.m.',
    '..aeeeea.aeeeeam.',
    '..aaaaaa.aaaaaam.',
  ],
  // hero-walk-4.svg
  walk4: [
    '.....aaaaaa......',
    '...aabbbbbbaa....',
    '..abbhbbbbbbba...',
    '..abhbbbbbbbba...',
    '.adddddddddddd...',
    'accccccccccccc...',
    '.aaeeffffffffa...',
    '..aefffffffffa...',
    '..aeffafffaffa...',
    '..aeffafffaffa...',
    '..aefggffffgga...',
    '...affffffffa....',
    '....aaaaaaaa..ll.',
    '...aiihhhhiia.lm.',
    '..aiiiihhiiiialm.',
    '..ajiiiiiiiiffam.',
    '..ajiiiiiiiiffam.',
    '...ajjjjjjjjja.m.',
    '...akkkkkkkkka.m.',
    '...akkka.aeeeeam.',
    '..aeeeea.aaaaaam.',
    '..aaaaaa......am.',
  ],
};

/** 頭と 体が 1マス 下がる コマ（歩く 1・3 と てまりを 出す コマ） */
export const HERO_DIP: Readonly<Record<HeroFrame, 0 | 1>> = { stand: 0, attack: 1, cheer: 0, walk1: 1, walk2: 0, walk3: 1, walk4: 0 };

type IdOf<P extends string> = Extract<ItemId, `${P}-${string}`>;

/** かざり糸：今の ぼうしの まま、帯の 2色と、右に つける 小さな しるし（列 10〜13、行 2〜） */
export interface HatThread {
  band: readonly [string, string];
  sign: readonly string[];
}
/** ぼうし：今の ぼうしを 外して 重ねる 絵（列 0〜、行 0〜6） */
export interface HatShape {
  rows: readonly string[];
}
export const HERO_HATS: Readonly<Record<IdOf<'hat'>, HatThread | HatShape>> = {
  'hat-sakura': { band: ['p', 'q'], sign: ['q.q', 'pyp', 'q.q'] },
  'hat-wakakusa': { band: ['h', 'm'], sign: ['h.h', 'hhh', '.h.'] },
  'hat-akane': { band: ['r', 'o'], sign: ['rrr', 'yyy', 'rrr', '.y.'] },
  'hat-sora': { band: ['b', 'B'], sign: ['.b.', 'bwb', 'bbb'] },
  'hat-kogane': { band: ['y', 'T'], sign: ['yyy', 'yly', '.Y.', '.Y.'] },
  'hat-ai': { band: ['n', 'w'], sign: ['w.w', '.w.', 'w.w'] },
  'hat-fuji': { band: ['f', 'u'], sign: ['fuf', 'ufu', '.f.', '.u.'] },
  'hat-tenugui': {
    rows: [
      '.....kkkkkk......',
      '...kkTTTTTTkk....',
      '..kTccTTTTTTTk...',
      '..kkkkkkkkkkkkkk.',
      '..kwBwwBwwBwwkwBk',
      '..kwwBwwBwwBvkBwk',
      '..kkkkkkkkkkkkkk.',
    ],
  },
  'hat-mugiwara': {
    rows: [
      '.....kkkkkk......',
      '...kkeeeeeekk....',
      '..kelleeEeeeEk...',
      '..keleEeeEeeEk...',
      '..krrrrrrrrrRk...',
      'kkeeeEeeEeeEeekk.',
      'kEeEeeEeeEeeEeEk.',
    ],
  },
  'hat-keito': {
    rows: [
      '.....kwwvk.......',
      '...kkkwvvkkk.....',
      '...krrrrrrrRk....',
      '..krwrwrwrwrRk...',
      '..kkkkkkkkkkkk...',
      '.kwvwvwvwvwvwvk..',
      '.kkkkkkkkkkkkkk..',
    ],
  },
  'hat-toriuchi': {
    rows: [
      '.................',
      '.....kkkkkkk.....',
      '..kkkcTcccTckk...',
      '.kcTceccTceccTk..',
      '.kccTccTccTccTk..',
      '.kTTTTTTTTTTTTk..',
      '..kkcccccccckk...',
    ],
  },
  'hat-sugegasa': {
    rows: [
      '......kkkk.......',
      '.....keeeEk......',
      '...kkeeEeeEkk....',
      '..keeEeeeEeeEk...',
      '.keeEeeeeeEeeEk..',
      'keeEeeeeeeeEeeEk.',
      'kkkkkkkkkkkkkkkk.',
    ],
  },
  'hat-shirotsume': {
    rows: [
      '.....kkkkkk......',
      '...kkTTTTTTkk....',
      '..kTccTTTTTTTk...',
      '.kwwkwwkkwwkwwk..',
      '.kwvgwvggwvgwvk..',
      '..kgkkgkkgkkgk...',
      '..kTTffffffffk...',
    ],
  },
  'hat-hanagasa': {
    rows: [
      '......kkkk.......',
      '...kkkeeeekkk....',
      '.kkeeekrrkeeekk..',
      'krrkekrllrkekrrk.',
      'rllrkkrllrkkrllr.',
      'krrkeekrrkeekrrk.',
      'kkkkkkkkkkkkkkkk.',
    ],
  },
};

/**
 * きもの：上着・ズボンの 色を 置きかえ、もようを 体の マスに だけ 重ねる（足が 動いても、手を 上げても はみ出さない）。
 * pattern は 列 3〜12、行 13〜18。'.' は 地の 色の まま
 */
export interface HeroCloth {
  /** 地・かげ・えり */
  main: string;
  shade: string;
  collar: string;
  /** すそ・ズボン */
  bottom: string;
  /** そで（地と ちがう とき） */
  sleeve?: string;
  pattern: readonly string[];
}
export const HERO_CLOTHS: Readonly<Record<IdOf<'cloth'>, HeroCloth>> = {
  'cloth-kasuri': { main: 'n', shade: 'n', collar: 'w', bottom: 'n', pattern: ['..........', '.w......w.', 'w.w....w..', '.w..w...w.', '.yyyyyyyyy', '..w..w..w.'] },
  'cloth-shima': { main: 'e', shade: 'E', collar: 'T', bottom: 'E', pattern: ['..c....c..', '.c.c..c.c.', '.c.cTc.c.c', '.c.cTc.c.c', '.GGGGGGGGG', '.c.cTc.c.c'] },
  'cloth-kappogi': { main: 'w', shade: 'v', collar: 'f', bottom: 'n', pattern: ['..........', '....ww....', '..........', '.bbbbbbbb.', '.wwwwwwwww', '.wvvvwwwwv'] },
  'cloth-kon': { main: 'n', shade: 'N', collar: 'w', bottom: 'v', pattern: ['..........', '....ww....', '....ww....', '.rrrrrrrr.', '.nwnwwnwnw', '..........'] },
  'cloth-yukata': { main: 'w', shade: 'v', collar: 'B', bottom: 'w', pattern: ['..........', '.B.....B..', 'ByB.B.ByB.', '.B.....B..', '.rrrrrrrrr', '..B..B..B.'] },
  'cloth-hanten': { main: 'f', shade: 'F', collar: 'N', bottom: 'n', pattern: ['...NwwN...', '.u..NN..u.', 'uuu.NN.uuu', '.u.wwww.u.', '.fffNNffff', '..........'] },
  'cloth-haori': { main: 'g', shade: 'm', collar: 'w', bottom: 'G', pattern: ['...wGGw...', '.w.wGGw.w.', '...wwww...', '...wGGw...', '.ggwGGwggm', '.ggwGGwggm'] },
  'cloth-chanchanko': { main: 'r', shade: 'R', collar: 'y', bottom: 'n', sleeve: 'v', pattern: ['..ryyyyr..', 'vrrryyrrrv', 'vrlryyrlr.', 'vrrryyrrr.', '.yyyyyyyyy', '..........'] },
};

/**
 * つえ：列 13〜18、行 7〜21。手より 上は 体の 前、下は 手と 足の うしろに 描く。
 * てまりを 出す コマは 左手、勝ちの コマは 上げた 右手に 持ちかえる
 */
export const HERO_TOOLS: Readonly<Record<IdOf<'tool'>, readonly string[]>> = {
  'tool-take': ['.hm.gg', '.hmgG.', '.kk...', '.hmG..', '.hm.gg', '.hm...', '.kk...', '.hm...', '.hm...', '.hm...', '..k...', '..m...', '..m...', '..m...', '..k...'],
  'tool-kazaguruma': ['krrkbk', 'krrbbk', '.kkwkk', 'kyyggk', '.kyggk', '.kckk.', '.cT...', '.cT...', '.cT...', '.cT...', '..T...', '..T...', '..T...', '..T...', '..T...'],
  'tool-suzu': ['..kk..', '.krrk.', '.kyyk.', 'klyyYk', 'kyyyYk', 'kYkkYk', '.kkkk.', '.cTr..', '.cTr..', '.cT...', '..T...', '..T...', '..T...', '..T...', '..T...'],
  'tool-kasa': ['..k...', '.krk..', '.krk..', 'krrRk.', 'krrRk.', 'kwwvk.', 'krrRk.', 'krrRk.', '.krk..', '.cT...', '..T...', '..T...', '..T...', '..T...', '..T...'],
  'tool-sakura': ['.pp.pp', '.pyppy', '.pTpp.', '..Tpp.', '.ppypp', '.pyTp.', '.ppT..', '.cT...', '.cT...', '.cT...', '..T...', '..T...', '..T...', '..T...', '..T...'],
  'tool-temari': ['.kkkk.', 'krygrk', 'kywwyk', 'kywwyk', 'krgyrk', '.kkkk.', '.cT...', '.cT...', '.cT...', '.cT...', '..T...', '..T...', '..T...', '..T...', '..T...'],
  'tool-chochin': ['.cTTTT', '.cT.k.', '.cTkkk', '.cTryr', '.cTyly', '.cTyly', '.cTryr', '.cTkkk', '.cT.y.', '.cT...', '..T...', '..T...', '..T...', '..T...', '..T...'],
};
