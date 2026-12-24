import hero from '../assets/sprite/hero.svg';
import { HERO_ATTACK, HERO_CHEER } from '../data/heroSprites';
import type { HeroPose } from '../lib/battle';
import type { Look } from '../lib/play';
import { ItemSprite } from './ItemSprite';
import s from './Hero.module.css';

/**
 * 主人公（85×110）。立つ・てまりを ぽんと出す・両手を上げる（勝ちのポーズ）の 3つの 絵を 重ねて置き、
 * いまの ポーズの 絵だけを 見せる（切りかえの たびに 絵を 読みなおさない）。
 * てまり・勝ちの コマが まだ無いときは 立った 絵（hero.svg）を使い、勝ちのときは 1回だけ 小さく はねる。
 * look：着ている もの。渡さなければ はじめの すがた（着けた 絵は 仮。絵の 担当の ものが 来たら 置きかえる）
 */
export function Hero({ pose, forward = false, look }: { pose: HeroPose; forward?: boolean; look?: Look }) {
  return (
    <span className={s.hero} data-pose={pose} data-forward={forward || undefined} data-cheer-art={HERO_CHEER ? 'true' : 'false'}>
      <img className={s.stand} src={hero} alt="" />
      <img className={s.attack} src={HERO_ATTACK ?? hero} alt="" />
      <img className={s.cheer} src={HERO_CHEER ?? hero} alt="" />
      {look?.hat && <Worn id={look.hat} size={34} left={24} top={-12} />}
      {look?.cloth && <Worn id={look.cloth} size={40} left={20} top={60} />}
      {look?.tool && <Worn id={look.tool} size={44} left={56} top={56} />}
    </span>
  );
}

function Worn({ id, size, left, top }: { id: string; size: number; left: number; top: number }) {
  return (
    <span style={{ position: 'absolute', left, top }}>
      <ItemSprite id={id} size={size} />
    </span>
  );
}
