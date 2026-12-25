// 本番用のビルド（vite.config.ts）で使う 小さな部品（M-08）。
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { parseServerConfig } from '../src/lib/serverConfig.ts';

// ---------- フォント ----------

/** フォントの CSS から 古い形（.woff）の 指定を 外す。どのスマホも woff2 を 読めるので、配るファイルを 半分にする */
export function woff2Only(): Plugin {
  return {
    name: 'hoho:woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!/@fontsource[\\/].+\.css$/.test(id)) return null;
      return { code: code.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, ''), map: null };
    },
  };
}

/** 画面の文に 出る文字を 集める（コメントと テストは 除く）。名前の入力で よく使う かな・記号は いつも 入れる */
function appCharacters(root: string): Set<number> {
  const chars = new Set<number>();
  const addRange = (from: number, to: number) => {
    for (let c = from; c <= to; c++) chars.add(c);
  };
  addRange(0x20, 0x7e); // 英数字
  addRange(0x3000, 0x3015); // 句読点・かっこ
  addRange(0x3041, 0x3096); // ひらがな
  addRange(0x30a1, 0x30fc); // カタカナ
  addRange(0xff01, 0xff5e); // 全角の英数字・記号

  const read = (file: string) => {
    const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, '$1');
    for (const c of text) chars.add(c.codePointAt(0)!);
  };
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (/\.tsx?$/.test(entry.name) && !/\.test\.ts$/.test(entry.name)) read(file);
    }
  };
  walk(path.join(root, 'src'));
  read(path.join(root, 'index.html'));
  return chars;
}

/** unicode-range（例：U+3041-3096,U+30fc）に chars の 文字が 1つでも あるか */
function rangeHits(range: string, chars: Set<number>): boolean {
  return range.split(',').some((part) => {
    const [from, to] = part.trim().slice(2).split('-');
    const low = parseInt(from, 16);
    const high = to ? parseInt(to, 16) : low;
    for (const c of chars) if (c >= low && c <= high) return true;
    return false;
  });
}

/** src/styles/fonts.ts が 読む 小分けのうち、画面の文に 使うものの ファイル名（拡張子なし） */
function neededFonts(root: string): Set<string> {
  const chars = appCharacters(root);
  const needed = new Set<string>();
  const imports = readFileSync(path.join(root, 'src/styles/fonts.ts'), 'utf8').matchAll(/^import '(@fontsource\/[^']+\.css)';/gm);
  for (const [, id] of imports) {
    const css = readFileSync(path.join(root, 'node_modules', id), 'utf8');
    for (const [, name, range] of css.matchAll(/url\(\.\/files\/([^)]+)\.woff2\)[^}]*?unicode-range:\s*([^;]+);/g)) {
      if (rangeHits(range, chars)) needed.add(name);
    }
  }
  return needed;
}

/**
 * Service Worker が 先に 貯めるファイルから、画面の文に 使わない フォントの 小分けを 外す
 * （全部 貯めると 約6MB。使う分だけなら 約1.6MB）。外した分は、その文字（むずかしい漢字の お名前など）が
 * 画面に 出たときに 読みこんで 貯める。貯まっていなくて 通信も できないときは、端末の文字で 出る。
 */
export function precacheOnlyNeededFonts(root: string) {
  return async <T extends { url: string }>(entries: T[]) => {
    const needed = neededFonts(root);
    if (needed.size === 0) throw new Error('先に貯める フォントが 見つかりません（src/styles/fonts.ts を 確かめてください）');
    const manifest = entries.filter((entry) => {
      // 出力の名前は assets/<元の名前>-<8文字の しるし>.woff2
      const font = entry.url.match(/^assets\/(.+)-[\w-]{8}\.woff2$/);
      return !font || needed.has(font[1]);
    });
    return { manifest, warnings: [] };
  };
}

// ---------- Content-Security-Policy ----------

/**
 * ページが 読みこめるもの・通信できる先を しぼる きまり（CSP）。
 * 万一 よそのコードが まぎれても、ログインの しるしを 外へ 送れないようにする。
 * 通信できる先は 自分の場所と、ビルドのときの 接続先（VITE_SUPABASE_URL）だけ
 */
export function contentSecurityPolicy(env: Record<string, string>): Plugin {
  const server = parseServerConfig(env);
  const connect = server.status === 'on' ? `'self' ${server.url}` : "'self'";
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect}`,
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
  const charset = '<meta charset="UTF-8" />';
  return {
    name: 'hoho:csp',
    // 開発サーバーは 書きかえの しくみ（HMR）で インラインの コードを 使うので、ビルドのときだけ
    apply: 'build',
    transformIndexHtml(html) {
      if (!html.includes(charset)) throw new Error('index.html に CSP を 入れる場所が ありません');
      return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  };
}
