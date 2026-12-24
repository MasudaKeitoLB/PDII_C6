import { useEffect, useState } from 'react';
import checkIcon from '../../assets/icon/check.svg';
import { Button } from '../../components/Button';
import { ItemSprite } from '../../components/ItemSprite';
import { ProgressBar } from '../../components/ProgressBar';
import { Heading, Lead, Screen } from '../../components/Screen';
import { itemDef } from '../../data/items';
import { useAppState, useUser } from '../../flow/AppState';
import { formatMonthDay, now } from '../../lib/dates';
import { updatePlay } from '../../lib/store';
import { keepTitles, newTitles, titleProgressText, titleStates, type TitleState } from '../../lib/titles';
import s from './quest.module.css';

/** まだの 称号は、はじめは 近いほうから この数だけ 出す（一度に たくさん ならべない N-06） */
const FIRST_COUNT = 3;

/** 称号と いっしょに もらえる もの（表に まだ 無い ものは 出さない） */
function TitleItem({ id, yet = false }: { id?: string; yet?: boolean }) {
  const item = id ? itemDef(id) : null;
  if (!item) return null;
  return (
    <div className={s.rewardLine}>
      <ItemSprite id={item.id} size={48} hidden={yet} />
      <p>{item.name}</p>
    </div>
  );
}

function Got({ title, fresh }: { title: TitleState; fresh: boolean }) {
  return (
    <li className={fresh ? `${s.card} ${s.cardGold}` : s.card} data-title={title.def.id}>
      <h3 className={`${s.cardTitle} ${s.gotTitle}`}>
        <img src={checkIcon} alt="" />
        {title.def.name}
      </h3>
      <p className={s.text}>{title.def.how}</p>
      <TitleItem id={title.def.item} />
      {title.at && !fresh && <p className={s.text}>{formatMonthDay(new Date(title.at))}に もらいました</p>}
    </li>
  );
}

/**
 * R-04 称号（S-17）。もらえるかは 歩いた記録から 計算し、開いた ときに もらったことを 残す（一度 もらったものは 消えない）。
 * ほかの 人と くらべる 表示は しない
 */
export function TitlesScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  /** いま 開いている 間に 新しく もらった 称号 */
  const [fresh, setFresh] = useState<readonly string[]>([]);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    const ids = newTitles(user).map((t) => t.id);
    if (ids.length === 0) return;
    setFresh((prev) => [...new Set([...prev, ...ids])]);
    updatePlay(user.id, (play) => keepTitles(play, ids, now()));
  }, [user]);

  const states = titleStates(user);
  const got = states.filter((t) => t.earned);
  const isFresh = (t: TitleState) => t.at === null || fresh.includes(t.def.id);
  const news = got.filter(isFresh);
  const before = got.filter((t) => !isFresh(t));
  const yet = states.filter((t) => !t.earned);
  const shown = showAll ? yet : yet.slice(0, FIRST_COUNT);

  return (
    <Screen title="称号" onBack={() => navigate('records')}>
      <Heading className={s.heading}>称号</Heading>
      <Lead className={s.lead}>
        {got.length > 0 ? (
          <>
            もらった 称号は <strong>{got.length}こ</strong> です。 ずっと 消えません
          </>
        ) : (
          '歩いた その日に、 はじめの 称号が もらえます'
        )}
      </Lead>

      {news.length > 0 && (
        <section className={s.section} aria-label="新しく もらった 称号">
          <h2 className={s.sectionTitle}>新しく もらった 称号</h2>
          <ul className={s.list}>
            {news.map((t) => (
              <Got key={t.def.id} title={t} fresh />
            ))}
          </ul>
        </section>
      )}

      {yet.length > 0 && (
        <section className={s.section} aria-label="これからの 称号">
          <h2 className={s.sectionTitle}>これからの 称号</h2>
          <ul className={s.list}>
            {shown.map((t) => (
              <li key={t.def.id} className={s.card} data-title={t.def.id}>
                <h3 className={s.cardTitle}>{t.def.name}</h3>
                <p className={s.text}>{t.def.how}</p>
                <TitleItem id={t.def.item} yet />
                <ProgressBar value={t.value / t.target} variant="card" label={titleProgressText(t)} />
                <p className={s.count} aria-hidden="true">
                  {titleProgressText(t)}
                </p>
              </li>
            ))}
            {yet.length > FIRST_COUNT && !showAll && (
              <li>
                <Button variant="secondary" className={s.claim} onClick={() => setShowAll(true)}>
                  ほかの 称号も 見る
                </Button>
              </li>
            )}
          </ul>
        </section>
      )}

      {before.length > 0 && (
        <section className={s.section} aria-label="もらった 称号">
          <h2 className={s.sectionTitle}>もらった 称号</h2>
          <ul className={s.list}>
            {before.map((t) => (
              <Got key={t.def.id} title={t} fresh={false} />
            ))}
          </ul>
        </section>
      )}
    </Screen>
  );
}
