import { useState, useSyncExternalStore } from 'react';
import checkIcon from '../../assets/icon/check.svg';
import pointIcon from '../../assets/icon/point-small.svg';
import { Button } from '../../components/Button';
import { ProgressBar } from '../../components/ProgressBar';
import { Heading, Lead, Note, Screen } from '../../components/Screen';
import { itemDef } from '../../data/items';
import { useAppState, useUser } from '../../flow/AppState';
import { dayKey, now } from '../../lib/dates';
import { formatSteps } from '../../lib/health';
import { playOf } from '../../lib/play';
import { claimQuest, getProvidedQuests, questBoard, questPeriod, questProgress, subscribeQuests, type Quest } from '../../lib/quests';
import { updatePlay } from '../../lib/store';
import { RewardDialog, type Reward } from './RewardDialog';
import s from './quest.module.css';

/** 目標の 言い方（例：歩いた日が 6日 で 達成） */
function goalText({ goal }: Quest): string {
  if (goal.kind === 'steps') return `合わせて ${formatSteps(goal.steps)}歩で 達成`;
  return goal.min ? `1日 ${formatSteps(goal.min)}歩を ${goal.days}日で 達成` : `歩いた日が ${goal.days}日で 達成`;
}

function rewardText({ reward }: Quest): string {
  const item = reward.item ? itemDef(reward.item)?.name : undefined;
  return [reward.points > 0 && `${reward.points}ポイント`, item].filter(Boolean).join(' と ');
}

/** おだいの 中身。運営者が 公開する前に 確かめる 画面（AP-04）でも 同じ ものを 出す */
export function QuestInfo({ quest, value, target }: { quest: Quest; value: number; target: number }) {
  const now = `${formatSteps(value)}${quest.goal.kind === 'days' ? '日' : '歩'}`;
  return (
    <>
      <div>
        <h3 className={s.cardTitle}>{quest.title}</h3>
        <p className={s.text}>{questPeriod(quest)}</p>
      </div>
      {quest.note && <p className={s.text}>{quest.note}</p>}
      <div>
        <p className={s.count}>{goalText(quest)}</p>
        <p className={s.text}>いま {now}</p>
      </div>
      <ProgressBar value={value / target} variant="card" label={`${goalText(quest)}。いま ${now}`} />
      <p className={s.rewardLine}>
        <img src={pointIcon} alt="" />
        ごほうび {rewardText(quest)}
      </p>
    </>
  );
}

function QuestCard({ quest, onClaim }: { quest: Quest; onClaim: (q: Quest) => void }) {
  const user = useUser();
  const { value, target, done } = questProgress(quest, user.days);
  const got = quest.id in playOf(user).quests;
  return (
    <li className={done && !got ? `${s.card} ${s.cardGold}` : s.card} data-quest={quest.id}>
      <QuestInfo quest={quest} value={value} target={target} />
      {got ? (
        <p className={s.done}>
          <img src={checkIcon} alt="" />
          受け取りました
        </p>
      ) : (
        done && (
          <Button className={s.claim} aria-label={`${quest.title}の ごほうびを 受け取る`} onClick={() => onClaim(quest)}>
            ごほうびを 受け取る
          </Button>
        )
      )}
    </li>
  );
}

/**
 * G-02 季節の おだい（S-02）。月と 行事に 合わせて 中身が かわる。
 * 達成は 歩いた記録から 計算し、ごほうびは 自分で 受け取る。達成しないまま おわった おだいは 出さない（N-11）
 */
export function QuestsScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const extra = useSyncExternalStore(subscribeQuests, getProvidedQuests);
  const [reward, setReward] = useState<Reward | null>(null);
  const board = questBoard({ days: user.days, play: playOf(user) }, dayKey(now()), extra);

  const claim = (quest: Quest) => {
    const at = now();
    updatePlay(user.id, (play, u) => claimQuest(play, quest, u.days, at));
    // 表に 無い もの（あとの版で 消えた ものなど）は 名前が 出せないので 見せない
    setReward({ title: quest.title, points: quest.reward.points, item: quest.reward.item && itemDef(quest.reward.item) ? quest.reward.item : undefined });
  };

  return (
    <Screen title="季節の おだい" onBack={() => navigate('together')} overlay={reward && <RewardDialog reward={reward} onClose={() => setReward(null)} />}>
      <Heading className={s.heading}>季節の おだい</Heading>
      <Lead className={s.lead}>いつもどおり 歩くだけで 進みます。休む日が あっても だいじょうぶです</Lead>

      {board.waiting.length > 0 && (
        <section className={s.section} aria-label="ごほうびが あります">
          <h2 className={s.sectionTitle}>ごほうびが あります</h2>
          <ul className={s.list}>
            {board.waiting.map((q) => (
              <QuestCard key={q.id} quest={q} onClaim={claim} />
            ))}
          </ul>
        </section>
      )}

      <section className={s.section} aria-label="いまの おだい">
        <h2 className={s.sectionTitle}>いまの おだい</h2>
        <ul className={s.list}>
          {board.active.map((q) => (
            <QuestCard key={q.id} quest={q} onClaim={claim} />
          ))}
        </ul>
        <Note className={s.note}>期間が おわった あとも、達成した おだいの ごほうびは 3か月 受け取れます</Note>
      </section>

      {board.next && (
        <section className={s.section} aria-label="つぎの おだい">
          <h2 className={s.sectionTitle}>つぎの おだい</h2>
          <div className={`${s.card} ${s.list}`}>
            <h3 className={s.cardTitle}>{board.next.title}</h3>
            <p className={s.text}>{questPeriod(board.next)}</p>
          </div>
        </section>
      )}

      {board.finished.length > 0 && (
        <section className={s.section} aria-label="これまでの おだい">
          <h2 className={s.sectionTitle}>これまでの おだい</h2>
          <ul className={s.list}>
            {board.finished.map((q) => (
              <li key={q.id} className={s.card} data-quest={q.id}>
                <h3 className={s.sectionTitle}>{q.title}</h3>
                <p className={s.done}>
                  <img src={checkIcon} alt="" />
                  受け取りました
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Screen>
  );
}
