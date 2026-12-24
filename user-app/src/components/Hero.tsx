import hero from '../assets/sprite/hero.svg';
import { HERO_ATTACK, HERO_CHEER } from '../data/heroSprites';
import type { HeroPose } from '../lib/battle';
import { dressedHero } from '../lib/heroLook';
import type { Look } from '../lib/play';
import s from './Hero.module.css';

/**
 * 主人公（85×110）。立つ・てまりを ぽんと出す・両手を上げる（勝ちのポーズ）の 3つの 絵を 重ねて置き、
 * いまの ポーズの 絵だけを 見せる（切りかえの たびに 絵を 読みなおさない）。
 * てまり・勝ちの コマが まだ無いときは 立った 絵（hero.svg）を使い、勝ちのときは 1回だけ 小さく はねる。
 * look：着ている もの（ぼうし・きもの・つえ）。渡さない・何も 着ていない ときは 今の 絵の まま
 */
export function Hero({ pose, forward = false, look }: { pose: HeroPose; forward?: boolean; look?: Look }) {
  return (
    <span className={s.hero} data-pose={pose} data-forward={forward || undefined} data-cheer-art={HERO_CHEER ? 'true' : 'false'}>
      <img className={s.stand} src={dressedHero('stand', look) ?? hero} alt="" />
      <img className={s.attack} src={dressedHero('attack', look) ?? HERO_ATTACK ?? hero} alt="" />
      <img className={s.cheer} src={dressedHero('cheer', look) ?? HERO_CHEER ?? hero} alt="" />
    </span>
  );
}
