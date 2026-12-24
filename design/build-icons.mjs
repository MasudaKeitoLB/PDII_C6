// 下のタブの「たから」「みんな」と、入口の 行に つかう アイコンを 作る。14×14マス・1マス 2px（28×28）。
// 使い方： node design/build-icons.mjs   → user-app/src/assets/icon/tab-treasure.svg・tab-together.svg・menu-*.svg
// 色は 今の tab-*.svg と 同じ（墨の りんかく、緑、茶、はだ、白、金）。白黒でも 形で 見分けられるように、中の 線も 墨で 描く。
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '..', 'user-app', 'src', 'assets', 'icon');
const SIZE = 14;
const CELL = 2;
export const COLORS = { k: '#1E1B18', G: '#1F6E43', T: '#7A4A26', z: '#F7CDA4', w: '#FFFFFF', y: '#FFC53D' };

export const ICONS = {
  'tab-treasure': ['たから（たからばこ）', [
    '..............',
    '..kkkkkkkkkk..',
    '.kGGGGGGGGGGk.',
    'kGGGGGGGGGGGGk',
    'kGGGGkkkkGGGGk',
    'kkkkkkyykkkkkk',
    'kTTTTkyykTTTTk',
    'kTTTTkkkkTTTTk',
    'kTTTTTTTTTTTTk',
    'kTTTTTTTTTTTTk',
    'kkkkkkkkkkkkkk',
    '..............',
  ]],
  'tab-together': ['みんな（3人）', [
    '.....kkkk.....',
    '....kzzzzk....',
    '.kkkkzzzzkkkk.',
    'kzzzkzzzzkzzzk',
    'kzzzkkkkkkzzzk',
    'kzzzkGGGGkzzzk',
    '.kkkGGGGGGkkk.',
    'kyykGGGGGGkyyk',
    'kyykGGGGGGkyyk',
    'kyykGGGGGGkyyk',
    'kyykGGGGGGkyyk',
    'kkkkkkkkkkkkkk',
  ]],
  'menu-gacha': ['ガチャ（まるい たまが 出る 機械）', [
    '....kkkkkk....',
    '..kkwwwwwwkk..',
    '.kwwwkkwwwwwk.',
    '.kwkkGGkkkwwk.',
    '.kwkkGGkyykwk.',
    '.kwkykkkyykwk.',
    '.kkkkkkkkkkkk.',
    '.kGGGGGGGGGGk.',
    '.kGGGkkkkGGGk.',
    '.kGGGkyykGGGk.',
    '.kGGGkkkkGGGk.',
    '.kGGGGGGGGGGk.',
    '.kGGkkkkkkGGk.',
    '.kkkkkkkkkkkk.',
  ]],
  'menu-dress': ['着がえ（きもの）', [
    '....kkkkkk....',
    '.kkkGwwwwGkkk.',
    'kGGGGGwwGGGGGk',
    'kGGGGGGwGGGGGk',
    'kGGkGGGwGGkGGk',
    'kGGkGGwGGGkGGk',
    'kkkkyyyyyykkkk',
    '...kyyyyyyk...',
    '...kGGGwGGk...',
    '...kGGGwGGk...',
    '...kGGGwGGk...',
    '..kGGGGwGGGk..',
    '..kGGGGwGGGk..',
    '..kkkkkkkkkk..',
  ]],
  'menu-zukan': ['図鑑（葉の 絵の 本）', [
    '..kkkkkkkkkkk.',
    '.kTkGGGGGGGGk.',
    '.kTkGGGGkkGGk.',
    '.kTkGGkkwwkGk.',
    '.kTkGkwwkwkGk.',
    '.kTkGkwkwwkGk.',
    '.kTkGkkwwkGGk.',
    '.kTkGkGkkGGGk.',
    '.kTkkGGGGGGGk.',
    '.kTkGGGGGGGGk.',
    '.kkkkkkkkkkkk.',
    '.kTkwwwwwwwwk.',
    '..kkkkkkkkkkk.',
  ]],
  'menu-coupon': ['特典（切りとりの ふだ）', [
    'kkkkkkkkkkkkkk',
    'kyyykyyyyyyyyk',
    'kyyyyykkykkyyk',
    '.kyykykkkkkyk.',
    '.kyyyykkkkkyk.',
    '.kyykyykkkyyk.',
    '.kyyyyyykyyyk.',
    'kyyykyyyyyyyyk',
    'kyyyyyyyyyyyyk',
    'kkkkkkkkkkkkkk',
  ]],
  'menu-quest': ['おだい（しるしを つける 紙）', [
    '....kkkkkk....',
    '.kkkkyyyykkkk.',
    '.kwwkkkkkkwwk.',
    '.kwwwwwwwwwwk.',
    '.kwwwwwwwGGwk.',
    '.kwGwwwwGGwwk.',
    '.kwGGwwGGwwwk.',
    '.kwwGGGGwwwwk.',
    '.kwwwGGwwwwwk.',
    '.kwwwwwwwwwwk.',
    '.kwkkkkkkkkwk.',
    '.kwwwwwwwwwwk.',
    '.kkkkkkkkkkkk.',
  ]],
  'menu-friends': ['ともだち（手を つなぐ 2人）', [
    '..kkk....kkk..',
    '.kzzzk..kzzzk.',
    '.kzzzk..kzzzk.',
    '.kzzzk..kzzzk.',
    '..kkk....kkk..',
    '.kGGGkkkkyyyk.',
    'kGGGGGkkyyyyyk',
    'kGkGGGzzyyykyk',
    'kGkGGGkkyyykyk',
    'kzkGGGk.kyykzk',
    '.kkTkTk.kTkTk.',
    '..kTkTk.kTkTk.',
    '..kkkkk.kkkkk.',
  ]],
  'menu-community': ['歩く会（2人ぶんの 足あと）', [
    '.kkkk.........',
    'kGGGGk........',
    'kGGGGk..kkkk..',
    'kGGGGk.kyyyyk.',
    'kGGGGk.kyyyyk.',
    'kGGGGk.kyyyyk.',
    '.kGGGk.kyyyyk.',
    '.kkkkk.kyyyk..',
    '.kGGGk.kkkkk..',
    '.kGGGk.kyyyk..',
    '.kGGk..kyyyk..',
    '..kk....kyyk..',
    '.........kk...',
    '..............',
  ]],
  'menu-thanks': ['ありがとう（ハートの 手紙）', [
    '..............',
    'kkkkkkkkkkkkkk',
    'kkwwwwwwwwwwkk',
    'kwkkwwwwwwkkwk',
    'kwwwkkwwkkwwwk',
    'kwwkkkkkkkkwwk',
    'kwkyyykkyyykwk',
    'kwkyyyyyyyykwk',
    'kwkyyyyyyyykwk',
    'kwwkyyyyyykwwk',
    'kwwwkyyyykwwwk',
    'kwwwwkyykwwwwk',
    'kkkkkkkkkkkkkk',
  ]],
  'menu-stamp': ['スタンプ（はんこ）', [
    '.....kkkk.....',
    '....kTTTTk....',
    '....kTTTTk....',
    '....kTTTTk....',
    '.....kTTk.....',
    '.....kTTk.....',
    '...kkkTTkkk...',
    '..kTTTTTTTTk..',
    '.kTTTTTTTTTTk.',
    '.kkkkkkkkkkkk.',
    '..kGGGGGGGGk..',
    '..kkkkkkkkkk..',
    '..............',
    '.GG.GG.GG.GGG.',
  ]],
  'menu-title': ['称号（リボンの しるし）', [
    '....kkkkkk....',
    '..kkyyyyyykk..',
    '..kyykkkkyyk..',
    '.kyykwwwwkyyk.',
    '.kykwwGGwwkyk.',
    '.kykwGGGGwkyk.',
    '.kykwwGGwwkyk.',
    '.kyykwwwwkyyk.',
    '..kyykkkkyyk..',
    '..kkyyyyyykk..',
    '..kGkkkkkkGk..',
    '.kGGGk..kGGGk.',
    '.kGGkk..kkGGk.',
    '.kkk......kkk.',
  ]],
  'menu-walktest': ['歩く力（ストップウォッチ）', [
    '.....kkkk.....',
    '.....kyyk.....',
    '......kk..kk..',
    '...kkkkkkkkkk.',
    '..kGGGGGGGGkk.',
    '.kGGwwwwwwGGk.',
    '.kGwwwkkwwwGk.',
    '.kGwwwkkwwwGk.',
    '.kGwwwkkkkwGk.',
    '.kGwwwkkkkwGk.',
    '.kGwwwwwwwwGk.',
    '.kGGwwwwwwGGk.',
    '..kGGGGGGGGk..',
    '...kkkkkkkk...',
  ]],
  'menu-notice': ['お知らせ（すず）', [
    '......kk......',
    '.....kyyk.....',
    '....kkkkkk....',
    '...kyyyyyyk...',
    '..kyywyyyyyk..',
    '..kywyyyyyyk..',
    '..kywyyyyyyk..',
    '..kyyyyyyyyk..',
    '..kyyyyyyyyk..',
    '.kyyyyyyyyyyk.',
    'kyyyyyyyyyyyyk',
    'kkkkkkkkkkkkkk',
    '.....kTTk.....',
    '......kk......',
  ]],
  'menu-tutorial': ['使い方（ひらいた 本と「？」）', [
    '....kkkkkk....',
    '...kyyyyyyk...',
    '...kyykkyyk...',
    '...kkk.kyyk...',
    '......kyyk....',
    '......kkkk....',
    '......kyyk....',
    'kkkkk.kkkk.kkk',
    'kwwwwkkkkwwwwk',
    'kwkkwwkkwwkkwk',
    'kwwwwwkkwwwwwk',
    'kwkkkwkkwkkkwk',
    'kwwwwwkkwwwwwk',
    'kkkkkkkkkkkkkk',
  ]],
};

/** 下の あいている マスを 上に よせず、まん中に おく */
function grid(rows) {
  const top = Math.floor((SIZE - rows.length) / 2);
  return Array.from({ length: SIZE }, (_, y) => rows[y - top] ?? '.'.repeat(SIZE));
}

function toSvg(title, rows) {
  const paths = [];
  for (const [ch, color] of Object.entries(COLORS)) {
    let d = '';
    rows.forEach((row, y) => {
      for (let x = 0; x < SIZE; x += 1) {
        if (row[x] !== ch) continue;
        let end = x;
        while (end < SIZE && row[end] === ch) end += 1;
        const w = (end - x) * CELL;
        d += `M${x * CELL} ${y * CELL}h${w}v${CELL}h-${w}z`;
        x = end;
      }
    });
    if (d) paths.push(`<path d="${d}" fill="${color}"/>`);
  }
  const s = SIZE * CELL;
  return `<svg width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" fill="none" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">\n<title>アイコン：${title}</title>\n${paths.join('\n')}\n</svg>\n`;
}

let bad = 0;
for (const [name, [title, rows]] of Object.entries(ICONS)) {
  const g = grid(rows);
  g.forEach((r, y) => {
    if (r.length !== SIZE || /[^.kGTzwy]/.test(r)) {
      bad += 1;
      console.log(`NG ${name} ${y}行目：${r.length}マス ${r}`);
    }
  });
  writeFileSync(join(OUT, `${name}.svg`), toSvg(title, g), 'utf8');
}
console.log(`${Object.keys(ICONS).length}こ 作りました（合わない 行 ${bad}）`);
process.exit(bad ? 1 : 0);
