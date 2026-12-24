import pointSmall from '../../assets/icon/point-small.svg';
import pointIcon from '../../assets/icon/point.svg';
import starIcon from '../../assets/icon/star.svg';
import treasureIcon from '../../assets/icon/tab-treasure.svg';
import heroSmall from '../../assets/sprite/hero-small.svg';
import { GameWindow } from '../../components/GameWindow';
import { RowButton } from '../../components/RowButton';
import { Heading, Note, Screen } from '../../components/Screen';
import { useAppState, useUser } from '../../flow/AppState';
import { formatSteps } from '../../lib/health';
import { pointBalance } from '../../lib/play';
import s from './play.module.css';

/** T-01 たから：使える ポイントと、ガチャ・着がえ・図鑑・お店の 特典への 入口（S-06） */
export function TreasureScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  return (
    <Screen title="たから" onBack={() => navigate('home')} tab="treasure">
      <Heading className={s.heading}>たから</Heading>
      <GameWindow className={s.points}>
        <img src={pointIcon} alt="" />
        <p className={s.pointsLabel}>いまの ポイント</p>
        <p className={s.pointsValue}>{formatSteps(pointBalance(user))}</p>
      </GameWindow>
      <div className={s.rows}>
        <RowButton icon={<img src={treasureIcon} alt="" />} label="ガチャ" onClick={() => navigate('treasure-gacha')} />
        <RowButton icon={<img src={heroSmall} height={34} alt="" />} label="着がえ" onClick={() => navigate('treasure-dress')} />
        <RowButton icon={<img src={starIcon} alt="" />} label="図鑑" onClick={() => navigate('treasure-zukan')} />
        <RowButton icon={<img src={pointSmall} alt="" />} label="お店の 特典" onClick={() => navigate('treasure-coupons')} />
      </div>
      <Note className={s.pointsNote}>ポイントは、歩いて 敵を たおすと たまります</Note>
    </Screen>
  );
}
