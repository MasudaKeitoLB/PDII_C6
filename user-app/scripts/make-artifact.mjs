// dist-demo/index.html（1ファイルにまとめたビルド）から、デモURL（claude.ai の Artifact）に載せる HTML を作る。
// - Artifact は <html><head><body> を自動でつけるので、中身だけを書き出す
// - React は cdnjs の UMD 版（バージョン固定）を読み込む
// - 手元で開く版（standalone）は React も うめこんで、通信しなくても 開けるようにする
// - 文字（フォント）は 入れず 外にも 取りに行かない。端末に 入っている文字で 出す（M-08）
// - スマホの安全な余白は Artifact 側が :root につけるので、standalone 用の指定は外す
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const REACT_VERSION = '18.3.1';
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs';

const built = readFileSync('dist-demo/index.html', 'utf8');

const pick = (re, label) => {
  const m = built.match(re);
  if (!m) throw new Error(`${label} が見つかりません`);
  return m;
};

const styles = [...built.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]);
const appStyle = styles.filter((css) => !/safe-area-inset-top, 0px\);\s+padding-bottom/.test(css)).join('\n');
const appScript = pick(/<script[^>]*>([\s\S]*?)<\/script>/, 'アプリのスクリプト')[1];

/** <script> の中に そのまま 書けるようにする */
const inline = (code) => code.replace(/<\/script/gi, '<\\/script');

const page = `<title>歩歩 試作デモ</title>
<meta name="description" content="歩歩〜HoHo〜 利用者アプリの はじめての設定とログイン（試作）">
<style>
${appStyle}
</style>
<div id="root"></div>
<script src="${CDN}/react/${REACT_VERSION}/umd/react.production.min.js" crossorigin="anonymous"></script>
<script src="${CDN}/react-dom/${REACT_VERSION}/umd/react-dom.production.min.js" crossorigin="anonymous"></script>
<script>
${inline(appScript)}
</script>
`;

mkdirSync('artifact', { recursive: true });
writeFileSync('artifact/hoho-demo.html', page);

/** 入れてある React（UMD 版）の 中身。CDN と 同じ版で なければ 止める */
const reactUmd = (name) => {
  const { version } = JSON.parse(readFileSync(`node_modules/${name}/package.json`, 'utf8'));
  if (version !== REACT_VERSION) throw new Error(`${name} は ${version}。REACT_VERSION（${REACT_VERSION}）と そろえてください`);
  return `<script>\n${inline(readFileSync(`node_modules/${name}/umd/${name}.production.min.js`, 'utf8'))}\n</script>`;
};
// CDN の 読みこみを、うめこんだ コードに 置きかえる
let local = page;
for (const name of ['react', 'react-dom']) {
  const tag = `<script src="${CDN}/${name}/${REACT_VERSION}/umd/${name}.production.min.js" crossorigin="anonymous"></script>`;
  if (!local.includes(tag)) throw new Error(`${name} の 読みこみが 見つかりません`);
  const code = reactUmd(name);
  // 置きかえる文に $ が あっても そのまま 入るように、関数で 返す
  local = local.replace(tag, () => code);
}

// 手元のブラウザで そのまま開ける版（Artifact の外枠と同じ指定をつける）
writeFileSync(
  'artifact/hoho-demo.standalone.html',
  `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<style>:root{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}</style>
${local.replace('<div id="root"></div>', () => '</head>\n<body>\n<div id="root"></div>')}
</body>
</html>
`,
);

console.log(`artifact/hoho-demo.html ${(page.length / 1024).toFixed(0)} KB`);
