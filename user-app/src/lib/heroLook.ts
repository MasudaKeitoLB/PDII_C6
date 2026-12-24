// 主人公の 着がえ（S-09）を 1枚の 絵に する 計算。今の コマの マス目に、ぼうし・きもの・つえを 重ねて SVG を 作る。
// このファイルは React・絵の ファイルを 知らない（node --test で そのまま 読む）。

import { HERO_CLOTHS, HERO_COLORS, HERO_DIP, HERO_FRAMES, HERO_HATS, HERO_TOOLS, type HeroFrame } from '../data/heroPixels.ts';
import { ITEM_COLORS } from '../data/itemPixels.ts';
import type { Look } from './play.ts';

/** 着がえの 中身だけ（いつ 変えたかは 絵に かかわらない） */
export type LookItems = Pick<Look, 'hat' | 'cloth' | 'tool'>;

const CELL = 5;
/** 今の コマの はば（マス）と、つえの 先が 右へ 出る ぶんを 足した はば */
const BASE_WIDTH = 17;
const TOOL_WIDTH = 19;

const own = <T>(table: Readonly<Record<string, T>>, id: string | null | undefined): T | null => (id && Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null);

/** 絵に かかわる 着がえが あるか（何も 着ていない・知らない id だけの ときは false＝今の 絵の まま） */
export function isDressed(look: LookItems | null | undefined): boolean {
  return !!look && (own(HERO_HATS, look.hat) !== null || own(HERO_CLOTHS, look.cloth) !== null || own(HERO_TOOLS, look.tool) !== null);
}

/** 着がえた コマの 色の マス目（null は すきとおる） */
export function dressedCells(frame: HeroFrame, look: LookItems): (string | null)[][] {
  const base = HERO_FRAMES[frame];
  const dip = HERO_DIP[frame];
  const hat = own(HERO_HATS, look.hat);
  const cloth = own(HERO_CLOTHS, look.cloth);
  const tool = own(HERO_TOOLS, look.tool);
  const width = tool ? TOOL_WIDTH : BASE_WIDTH;
  const out: (string | null)[][] = base.map((row) => Array.from({ length: width }, (_, x) => HERO_COLORS[row[x]] ?? null));
  const put = (x: number, y: number, ch: string | undefined) => {
    if (ch && ITEM_COLORS[ch] && y >= 0 && y < out.length && x >= 0 && x < width) out[y][x] = ITEM_COLORS[ch];
  };

  if (cloth) {
    const swap: Partial<Record<string, string>> = { i: cloth.main, j: cloth.shade, h: cloth.collar, k: cloth.bottom };
    for (let y = 12 + dip; y < base.length; y += 1) {
      for (let x = 0; x < BASE_WIDTH; x += 1) {
        const part = base[y][x];
        if (!swap[part]) continue;
        // えりが 'f' の 上着は 首もとの はだを 見せる
        if (part === 'h' && cloth.collar === 'f') out[y][x] = HERO_COLORS.f;
        else put(x, y, swap[part]);
        put(x, y, cloth.pattern[y - 13 - dip]?.[x - 3]);
      }
    }
    // 上げた うで（勝ちの コマ）は そでの 色
    if (frame === 'cheer') {
      for (let y = 10; y <= 13; y += 1) for (const x of [1, 2, 14, 15]) if (base[y][x] === 'i') put(x, y, cloth.sleeve ?? cloth.main);
    }
  }

  // つえは ぼうしより 先に 描く（広い つばが 前に なる）
  if (tool) {
    for (let y = 0; y < base.length; y += 1) for (let x = 0; x < BASE_WIDTH; x += 1) if (base[y][x] === 'l' || base[y][x] === 'm') out[y][x] = null;
    tool.forEach((row, r) => {
      [...row].forEach((ch, c) => {
        if (ch === '.') return;
        if (frame === 'attack') {
          // 左手に 持つ：先の かざりは 体の 前、え は 手の うしろ
          const y = r + 8;
          // 顔には かからない（かみの 所まで）
          const onFace = y <= 12 && c - 1 >= 4;
          if (y <= 16 && !onFace) put(c - 1, y, ch);
        } else if (frame === 'cheer') {
          // 上げた 右手に 持つ：手（7行目）より 上だけ
          if (r <= 7) put(c + 13, r, ch);
        } else {
          const y = r + 7;
          const x = c + 13;
          // 手より 上は 体の 前（顔の りんかくは そのまま）、下は 手と 足の うしろ
          const free = (base[y][x] ?? '.') === '.' || base[y][x] === 'l' || base[y][x] === 'm';
          if (free) put(x, y, ch);
        }
      });
    });
    if (frame === 'attack') {
      // つえを にぎる 左手
      for (const [x, y] of [[0, 17], [1, 17], [0, 18], [1, 18]]) out[y][x] = HERO_COLORS.f;
      for (const [x, y] of [[0, 19], [1, 19], [2, 18]]) out[y][x] = HERO_COLORS.a;
    }
  }

  if (hat && 'band' in hat) {
    const y = 4 + dip;
    for (let x = 0; x < BASE_WIDTH; x += 1) if (base[y][x] === 'd') put(x, y, hat.band[x % 2]);
    hat.sign.forEach((row, r) => [...row].forEach((ch, c) => put(c + 10, r + 2 + dip, ch)));
  } else if (hat) {
    // 今の ぼうし（つばの 下の かげまで）を 外して、新しい ぼうしを のせる
    for (let y = 0; y <= 5 + dip; y += 1) for (let x = 0; x < 14; x += 1) if ((base[y][x] ?? '.') !== '.') out[y][x] = null;
    if (frame === 'stand') for (const x of [14, 15, 16]) out[5][x] = tool ? out[5][x] : null;
    const brow = 6 + dip;
    out[brow][1] = null;
    if (frame === 'stand') out[brow][14] = null;
    hat.rows.forEach((row, r) => [...row].forEach((ch, c) => (ch === 'f' ? (out[r + dip][c] = HERO_COLORS.f) : put(c, r + dip, ch))));
  }
  return out;
}

/** 色の マス目 → SVG（色ごとに 1本の 道） */
function toSvg(cells: (string | null)[][]): string {
  const width = cells[0].length;
  const paths = new Map<string, string>();
  cells.forEach((row, y) => {
    let x = 0;
    while (x < width) {
      const color = row[x];
      let end = x + 1;
      while (end < width && row[end] === color) end += 1;
      if (color) {
        const w = (end - x) * CELL;
        paths.set(color, `${paths.get(color) ?? ''}M${x * CELL} ${y * CELL}h${w}v${CELL}h-${w}z`);
      }
      x = end;
    }
  });
  const w = width * CELL;
  const h = cells.length * CELL;
  const body = [...paths].map(([color, d]) => `<path d="${d}" fill="${color}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${body}</svg>`;
}

const cache = new Map<string, string>();

/** 着がえた 主人公の 絵（img の src に そのまま 入れる）。着がえが 無い ときは null（今の SVG を 使う） */
export function dressedHero(frame: HeroFrame, look: LookItems | null | undefined): string | null {
  if (!look || !isDressed(look)) return null;
  const key = `${frame}|${look.hat ?? ''}|${look.cloth ?? ''}|${look.tool ?? ''}`;
  let src = cache.get(key);
  if (!src) {
    src = `data:image/svg+xml,${encodeURIComponent(toSvg(dressedCells(frame, look)))}`;
    if (cache.size > 200) cache.clear();
    cache.set(key, src);
  }
  return src;
}
