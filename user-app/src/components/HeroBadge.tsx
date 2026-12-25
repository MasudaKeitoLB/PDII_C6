import hero from '../assets/sprite/hero.svg';
import { dressedHero, type LookItems } from '../lib/heroLook';

interface HeroBadgeProps {
  /** 着ている もの。渡さない ときは はじめの すがた */
  look?: LookItems | null;
  /** 四角の 1辺（px）。48〜64 くらいで 使う */
  size?: number;
  /** 顔だけ（ぼうし・顔・えりもとまで）を 大きく 見せる */
  face?: boolean;
}

/** 主人公の 絵の 高さ（マス）と、顔だけの ときに 見せる マス */
const ROWS = 22;
const FACE_CELLS = 16;

/** 小さな 主人公（ともだちの 一覧など）。かざりなので 読み上げない（名前は まわりの文で 伝える） */
export function HeroBadge({ look, size = 56, face = false }: HeroBadgeProps) {
  // 顔だけの ときは、とちゅうで 切れて 見える つえは 出さない
  const wear = face && look ? { ...look, tool: null } : look;
  const height = face ? (size * ROWS) / FACE_CELLS : size;
  return (
    <span
      aria-hidden="true"
      data-hero-badge
      style={{ display: 'flex', flex: 'none', justifyContent: face ? 'flex-start' : 'center', alignItems: 'flex-start', width: size, height: size, overflow: 'hidden' }}
    >
      <img src={dressedHero('stand', wear) ?? hero} alt="" style={{ flex: 'none', height }} />
    </span>
  );
}
