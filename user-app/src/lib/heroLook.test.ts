// 着がえの 絵（heroPixels.ts・heroLook.ts）と ものの 絵（itemPixels.ts）の テスト（npm test）。

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { HERO_CLOTHS, HERO_COLORS, HERO_DIP, HERO_FRAMES, HERO_HATS, HERO_TOOLS, type HeroFrame } from '../data/heroPixels.ts';
import { ITEM_ART, ITEM_COLORS, UNKNOWN_ART, hiddenArt, itemArt } from '../data/itemPixels.ts';
import { ITEMS, ZUKAN_STAFF, ZUKAN_THREADS, itemDef, type ItemDef } from '../data/items.ts';
import { dressedCells, dressedHero, isDressed } from './heroLook.ts';

const FILES: Record<HeroFrame, string> = {
  stand: 'hero',
  attack: 'hero-attack',
  cheer: 'hero-cheer',
  walk1: 'hero-walk-1',
  walk2: 'hero-walk-2',
  walk3: 'hero-walk-3',
  walk4: 'hero-walk-4',
};
const FRAMES = Object.keys(FILES) as HeroFrame[];
const NONE = { hat: null, cloth: null, tool: null };
const all: readonly ItemDef[] = ITEMS;
const worn = all.filter((i) => i.slot !== 'charm');

/** SVG を 5px の マス目に 読む（Figma の 「M x y H x V y」と、design の 「M x y h w v h」の 両方） */
function svgCells(name: string): (string | null)[][] {
  const svg = readFileSync(new URL(`../assets/sprite/${name}.svg`, import.meta.url), 'utf8');
  const cells = Array.from({ length: 22 }, () => Array<string | null>(17).fill(null));
  for (const [, d, fill] of svg.matchAll(/ d="([^"]+)"[^>]*? fill="([^"]+)"/g)) {
    const color = fill === 'white' ? '#FFFFFF' : fill.toUpperCase();
    for (const part of d.split(/z/i).filter(Boolean)) {
      const rel = /^M(\S+) (\S+?)h(\S+?)v(\S+?)h/.exec(part)?.slice(1).map(Number);
      const abs = [...part.matchAll(/-?[\d.]+/g)].map(Number);
      const [x0, y0, x1, y1] = rel ? [rel[0], rel[1], rel[0] + rel[2], rel[1] + rel[3]] : abs;
      for (let y = y0 / 5; y < y1 / 5; y += 1) for (let x = x0 / 5; x < x1 / 5; x += 1) cells[y][x] = color;
    }
  }
  return cells;
}

test('コマの マス目が 今の hero*.svg と 1マスずつ 同じ', () => {
  for (const frame of FRAMES) {
    const grid = HERO_FRAMES[frame].map((row) => [...row].map((ch) => HERO_COLORS[ch] ?? null));
    assert.deepEqual(grid, svgCells(FILES[frame]), FILES[frame]);
  }
});

test('着がえが 無い・知らない id だけの ときは null（今の SVG を そのまま 使う）', () => {
  for (const look of [null, undefined, NONE, { ...NONE, hat: 'hat-shiranai' }, { ...NONE, tool: 'toString' }]) {
    assert.equal(isDressed(look), false);
    assert.equal(dressedHero('stand', look), null);
  }
});

test('身に つける ものは、どの コマでも 見た目が かわり、顔（目・ほお）と 足もとは うごかない', () => {
  for (const item of worn) {
    for (const frame of FRAMES) {
      const before = dressedCells(frame, NONE);
      const after = dressedCells(frame, { ...NONE, [item.slot]: item.id });
      const name = `${item.id} ${frame}`;
      let changed = 0;
      before.forEach((row, y) =>
        after[y].forEach((c, x) => {
          if (c !== (row[x] ?? null)) changed += 1;
        }),
      );
      assert.ok(changed >= 4, `${name}：かわった マスが ${changed}`);
      const dip = HERO_DIP[frame];
      for (let y = 8 + dip; y <= 10 + dip; y += 1) assert.deepEqual(after[y].slice(4, 12), before[y].slice(4, 12), `${name}：顔`);
      assert.deepEqual(after[21].slice(2, 13), before[21].slice(2, 13), `${name}：足もと`);
    }
  }
});

test('頭が 下がる コマでは ぼうしも 同じだけ 下がる', () => {
  for (const id of Object.keys(HERO_HATS)) {
    const look = { ...NONE, hat: id };
    const up = dressedCells('walk2', look);
    const down = dressedCells('walk1', look);
    for (let y = 0; y <= 6; y += 1) assert.deepEqual(down[y + 1], up[y], `${id} ${y}行目`);
  }
});

test('ぼうしと つえを いっしょに 着けても、ぼうしの 形は かわらない（前の つばが のこらない）', () => {
  for (const hat of Object.keys(HERO_HATS)) {
    for (const tool of Object.keys(HERO_TOOLS)) {
      for (const frame of ['stand', 'walk1', 'walk2', 'walk3', 'walk4'] as const) {
        const alone = dressedCells(frame, { ...NONE, hat });
        const both = dressedCells(frame, { ...NONE, hat, tool });
        for (let y = 0; y <= 6; y += 1) assert.deepEqual(both[y].slice(0, 17), alone[y], `${hat} と ${tool} ${frame} ${y}行目`);
      }
    }
  }
});

test('ものの表と 絵が そろっている', () => {
  assert.equal(new Set(all.map((i) => i.id)).size, all.length, 'id の 重なり');
  assert.equal(new Set(all.map((i) => i.name)).size, all.length, '名前の 重なり');
  for (const i of all) {
    assert.ok(i.id.startsWith(`${i.slot}-`), i.id);
    const { rows } = ITEM_ART[i.id as keyof typeof ITEM_ART];
    assert.equal(rows.length, 16, `${i.id} の 行の 数`);
    rows.forEach((r, y) => {
      assert.equal(r.length, 16, `${i.id} ${y}行目の はば`);
      for (const ch of r) assert.ok(ch === '.' || ITEM_COLORS[ch], `${i.id} ${y}行目の「${ch}」`);
    });
    if (i.slot === 'hat') assert.ok(i.id in HERO_HATS, i.id);
    if (i.slot === 'cloth') assert.ok(i.id in HERO_CLOTHS, i.id);
    if (i.slot === 'tool') assert.ok(i.id in HERO_TOOLS, i.id);
    assert.equal(i.from.includes('drop'), i.area !== undefined, `${i.id}：落としものだけに 道が ある`);
  }
  for (let area = 1; area <= 7; area += 1) assert.equal(all.filter((i) => i.area === area).length, 3, `道${area}の 落としもの`);
  for (const rarity of [1, 2, 3]) assert.ok(all.some((i) => i.rarity === rarity && i.from.includes('gacha')), `ガチャの めずらしさ ${rarity}`);
  assert.equal(ZUKAN_THREADS.length, 7);
  for (const id of [...ZUKAN_THREADS, ZUKAN_STAFF]) assert.ok(itemDef(id)?.from.includes('zukan'), id);
});

test('知らない id の 絵は ふくろ。うすい形は 同じ 形で 色だけ ちがう', () => {
  assert.equal(itemArt('mada-nai'), UNKNOWN_ART);
  assert.equal(itemArt('constructor'), UNKNOWN_ART);
  const art = itemArt('tool-temari');
  assert.equal(hiddenArt(art).rows, art.rows);
  assert.notEqual(hiddenArt(art).palette.k, art.palette.k);
});
