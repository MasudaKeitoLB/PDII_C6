import pointIcon from '../../assets/icon/point.svg';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { ItemSprite } from '../../components/ItemSprite';
import { itemDef } from '../../data/items';
import s from './quest.module.css';

export interface Reward {
  /** 例：冬至の ゆず湯 */
  title: string;
  points?: number;
  item?: string;
  /** 表に まだ 無い ものの 名前 */
  itemName?: string;
}

/** ごほうびを 受け取った ことを 見せる 窓（おだい・図鑑） */
export function RewardDialog({ reward, onClose }: { reward: Reward; onClose: () => void }) {
  const { title, points = 0, item, itemName } = reward;
  return (
    <Dialog label="受け取った ごほうび" onClose={onClose}>
      <div className={s.reward}>
        <p className={s.text}>{title}</p>
        <p className={s.rewardTitle}>ごほうびを 受け取りました</p>
        {item && (
          <>
            <ItemSprite id={item} size={96} />
            <p className={s.rewardTitle}>{itemDef(item)?.name ?? itemName}</p>
          </>
        )}
        {points > 0 && (
          <p className={s.rewardPoints}>
            <img src={pointIcon} alt="" />＋{points} ポイント
          </p>
        )}
        <Button onClick={onClose}>とじる</Button>
      </div>
    </Dialog>
  );
}
