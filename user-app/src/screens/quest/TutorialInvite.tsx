import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { useAppState, useUser } from '../../flow/AppState';
import { now } from '../../lib/dates';
import { updatePlay } from '../../lib/store';
import { keepTutorial, needsTutorial } from '../../lib/tutorial';
import s from './quest.module.css';

/** ホームに はじめて 来た人に、使い方を 1回だけ 案内する（S-01）。見ても「あとで」でも、次からは 出ない */
export function TutorialInvite() {
  const { navigate } = useAppState();
  const user = useUser();
  if (!needsTutorial(user)) return null;
  const later = () => updatePlay(user.id, (play) => keepTutorial(play, now()));
  return (
    <Dialog label="使い方の 案内" onClose={later}>
      <div className={s.invite}>
        <p className={s.rewardTitle}>
          歩いた あとの
          <br />
          楽しみ方を 見ますか？
        </p>
        <p className={s.text}>
          4枚の 絵で ごあんないします。
          <br />
          「わたし」から いつでも 見られます
        </p>
        <div className={s.inviteButtons}>
          <Button onClick={() => navigate('tutorial')}>使い方を 見る</Button>
          <Button variant="secondary" onClick={later}>
            あとで
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
