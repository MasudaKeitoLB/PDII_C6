import couponIcon from '../../assets/icon/menu-coupon.svg';
import dressIcon from '../../assets/icon/menu-dress.svg';
import gachaIcon from '../../assets/icon/menu-gacha.svg';
import zukanIcon from '../../assets/icon/menu-zukan.svg';
import pointIcon from '../../assets/icon/point.svg';
import { GameWindow } from '../../components/GameWindow';
import { NewsMark } from '../../components/NewsMark';
import { RowButton } from '../../components/RowButton';
import { Heading, Note, Screen } from '../../components/Screen';
import { useAppState, useUser } from '../../flow/AppState';
import { useNews } from '../../flow/useNews';
import { formatSteps } from '../../lib/health';
import { pointBalance } from '../../lib/play';
import s from './play.module.css';

/** T-01 たから：使える ポイントと、ガチャ・着がえ・図鑑・お店の 特典への 入口（S-06） */
export function TreasureScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const news = useNews();
  return (
    <Screen title="たから" onBack={() => navigate('home')} tab="treasure">
      <Heading className={s.heading}>たから</Heading>
      <GameWindow className={s.points}>
        <img src={pointIcon} alt="" />
        <p className={s.pointsLabel}>いまの ポイント</p>
        <p className={s.pointsValue}>{formatSteps(pointBalance(user))}</p>
      </GameWindow>
      <div className={s.rows}>
        <RowButton icon={<img src={gachaIcon} alt="" />} label="ガチャ" onClick={() => navigate('treasure-gacha')} />
        <RowButton icon={<img src={dressIcon} alt="" />} label="着がえ" onClick={() => navigate('treasure-dress')} />
        {/* しるしだけでは 何の ことか わからないので、ことばも そえる */}
        <RowButton
          icon={
            <NewsMark show={news.treasure}>
              <img src={zukanIcon} alt="" />
            </NewsMark>
          }
          label="図鑑"
          value={news.treasure ? 'もらえます' : undefined}
          onClick={() => navigate('treasure-zukan')}
        />
        <RowButton icon={<img src={couponIcon} alt="" />} label="お店の 特典" onClick={() => navigate('treasure-coupons')} />
      </div>
      <Note className={s.pointsNote}>ポイントは、歩いて 敵を たおすと たまります</Note>
    </Screen>
  );
}
