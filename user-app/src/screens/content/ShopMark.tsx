import type { ShopMark as Mark } from '../../lib/content';

/** 16×16 の ドット絵。1文字が 1つの 四角（「.」は 何も ぬらない） */
const ART: Record<Mark, string[]> = {
  shop: ['................', '.KKKKKKKKKKKKKK.', '.KRRWWRRWWRRWWK.', '.KRRWWRRWWRRWWK.', '.KRRWWRRWWRRWWK.', '.KKKKKKKKKKKKKK.', '..KSSSSSSSSSSK..', '..KSBBBBSNNNSK..', '..KSBBBBSNNNSK..', '..KSBBBBSNNNSK..', '..KSBBBBSNNNSK..', '..KSSSSSSNNYSK..', '..KSSSSSSNNNSK..', '..KSSSSSSNNNSK..', '..KKKKKKKKKKKK..', '................'],
  tea: ['................', '.....D...D......', '....D...D.......', '.....D...D......', '....D...D.......', '................', '..KKKKKKKKKK....', '..KGGGGGGGGKKK..', '..KWWWWWWWWK.K..', '..KWWWWWWWWK.K..', '..KWWWWWWWWKKK..', '..KWWWWWWWWK....', '...KWWWWWWK.....', '....KKKKKK......', '..KSSSSSSSSK....', '..KKKKKKKKKK....'],
  flower: ['................', '.....KKK.KKK....', '....KRRRKRRRK...', '....KRRRKRRRK...', '.....KKYYYKK....', '....KRRYYYRRK...', '....KRRRKRRRK...', '.....KKRRRKK....', '.......KKK......', '.......GK.......', '..KKK..GK..KKK..', '..KGGK.GK.KGGK..', '...KGGKGKKGGK...', '....KKGGGGKK....', '......KGGK......', '.......KK.......'],
  food: ['................', '................', '....KKKKKKKK....', '..KKOOOOOOOOKK..', '.KOOYOOYOOYOOOK.', '.KOOYOOYOOYOOOK.', 'KOOYOOYOOYOOOOOK', 'KOOOOOOOOOOOOOOK', 'KSSSSSSSSSSSSSSK', '.KSSSSSSSSSSSSK.', '..KKKKKKKKKKKK..', '................', '.KKKKKKKKKKKKKK.', '.KWWWWWWWWWWWWK.', '..KKKKKKKKKKKK..', '................'],
  book: ['................', '................', '..KKKKKK.KKKKK..', '.KWWWWWWKWWWWWK.', '.KWDDDDWKWDDDWK.', '.KWWWWWWKWWWWWK.', '.KWDDDDWKWDDDWK.', '.KWWWWWWKWWWWWK.', '.KWDDDDWKWDDDWK.', '.KWWWWWWKWWWWWK.', '.KWDDDDWKWDDDWK.', '.KWWWWWWKWWWWWK.', '.KNNNNNNKNNNNNK.', '..KKKKKKKKKKKK..', '................', '................'],
};
const COLOR: Record<string, string> = {
  K: 'var(--color-sumi)',
  W: 'var(--color-white)',
  S: 'var(--color-sand)',
  D: 'var(--color-line)',
  R: 'var(--color-vermilion)',
  G: 'var(--color-bar)',
  B: 'var(--color-sky)',
  N: 'var(--color-navy-2)',
  Y: 'var(--color-gold)',
  O: 'var(--color-gold-text)',
};

/** お店の 絵（広告・特典）。写真や 外の 絵は 使わない */
export function ShopMark({ mark, size }: { mark: Mark; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      {ART[mark].flatMap((row, y) =>
        // 同じ 色が つづく 所は 1つの 四角に まとめる
        [...row.matchAll(/([^.])\1*/g)].map((m) => <rect key={`${y}-${m.index}`} x={m.index} y={y} width={m[0].length} height={1} fill={COLOR[m[1]]} />),
      )}
    </svg>
  );
}
