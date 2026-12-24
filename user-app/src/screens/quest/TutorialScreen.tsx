import { useState, type ReactNode } from 'react';
import pauseIcon from '../../assets/icon/pause.svg';
import treasureIcon from '../../assets/icon/tab-treasure.svg';
import scenery from '../../assets/scene/adventure-bg-preview.svg';
import hero from '../../assets/sprite/hero.svg';
import heroCheer from '../../assets/sprite/hero-cheer.svg';
import heroSmall from '../../assets/sprite/hero-small.svg';
import heroWalk from '../../assets/sprite/hero-walk-1.svg';
import starMedium from '../../assets/sprite/star-medium.svg';
import { Button } from '../../components/Button';
import { EnemySprite } from '../../components/EnemySprite';
import { FitScene, Place } from '../../components/FitScene';
import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState, useUser } from '../../flow/AppState';
import { now } from '../../lib/dates';
import { updatePlay } from '../../lib/store';
import { keepTutorial, needsTutorial } from '../../lib/tutorial';
import s from './quest.module.css';

interface Card {
  id: string;
  title: string;
  text: string;
  picture: ReactNode;
  /** 「準備ができました」（U-10）で 見たばかりの こと。はじめての 案内では くり返さない */
  shownInReady?: boolean;
}

const Scenery = () => (
  <Place x={0} y={0}>
    <img src={scenery} alt="" />
  </Place>
);

/** 1枚に 1つの ことだけ（N-04） */
const CARDS: readonly Card[] = [
  {
    id: 'walk',
    title: '歩くと 進みます',
    text: 'スマホを 持って 歩くと、主人公も いっしょに 歩きます',
    shownInReady: true,
    picture: (
      <>
        <Scenery />
        <Place x={134} y={74}>
          <img src={heroWalk} alt="" />
        </Place>
      </>
    ),
  },
  {
    id: 'lock',
    title: '歩く間は さわれません',
    text: 'あぶなくないように、歩いている間は 画面を 操作できません',
    shownInReady: true,
    picture: (
      <>
        <div className={s.navy} />
        <Place x={161} y={44}>
          <img src={pauseIcon} alt="" />
        </Place>
        <Place x={0} y={96}>
          <p className={s.lockText}>
            立ち止まってから
            <br />
            操作してください
          </p>
        </Place>
      </>
    ),
  },
  {
    id: 'result',
    title: '止まると 成果が 出ます',
    text: '会った 敵や もらった ポイントを、まとめて 見られます',
    picture: (
      <>
        <Scenery />
        <Place x={70} y={74}>
          <img src={heroCheer} alt="" />
        </Place>
        <Place x={214} y={104}>
          <EnemySprite id="happappa" />
        </Place>
        <Place x={178} y={26}>
          <p className={s.balloon}>＋10 ポイント</p>
        </Place>
      </>
    ),
  },
  {
    id: 'open',
    title: '開いている間 数えます',
    text: '歩くときは、この アプリを 開いたままに してください',
    picture: (
      <>
        <Place x={52} y={32}>
          <div className={s.phone}>
            <span className={s.phoneArt}>
              <img src={heroSmall} alt="" />
            </span>
            数えます
          </div>
        </Place>
        <Place x={197} y={32}>
          <div className={`${s.phone} ${s.phoneOff}`}>
            <span className={s.phoneArt}>
              画面が
              <br />
              消える
            </span>
            お休み
          </div>
        </Place>
      </>
    ),
  },
  {
    id: 'treasure',
    title: 'たからを 集めます',
    text: 'たまった ポイントの 使い道や、図鑑は、下の「たから」に あります',
    picture: (
      <>
        <Scenery />
        <Place x={56} y={74}>
          <img src={hero} alt="" />
        </Place>
        <Place x={186} y={80}>
          <img src={treasureIcon} width={104} height={104} alt="" />
        </Place>
        <Place x={286} y={46}>
          <img src={starMedium} alt="" />
        </Place>
      </>
    ),
  },
  {
    id: 'together',
    title: 'みんなの 場所も あります',
    text: '季節の おだいや ともだちは、下の「みんな」に あります',
    picture: (
      <>
        <Scenery />
        <Place x={56} y={74}>
          <img src={hero} alt="" />
        </Place>
        <Place x={212} y={74}>
          <img className={s.friend} src={hero} alt="" />
        </Place>
        <Place x={112} y={22}>
          <p className={s.balloon}>ありがとう</p>
        </Place>
      </>
    ),
  },
];

/**
 * H-05 使い方（S-01）。いつでも とばせて、「わたし」から 何度でも 見直せる。
 * ホームの 案内から 来た はじめての 人には、「準備ができました」で 見たばかりの 2枚を のぞいて 見せる
 */
export function TutorialScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const [first] = useState(() => needsTutorial(user));
  const [index, setIndex] = useState(0);
  const cards = first ? CARDS.filter((c) => !c.shownInReady) : CARDS;
  const card = cards[index];
  const last = index === cards.length - 1;

  const leave = () => {
    updatePlay(user.id, (play) => keepTutorial(play, now()));
    navigate(first ? 'home' : 'me');
  };

  return (
    <Screen
      title="使い方"
      onBack={index === 0 ? leave : () => setIndex(index - 1)}
      progress={{ current: index + 1, total: cards.length }}
      footerRow={!last}
      footer={
        last ? (
          <Button onClick={leave}>{first ? '冒険を はじめる' : 'おわる'}</Button>
        ) : (
          <>
            <Button onClick={() => setIndex(index + 1)}>つぎへ</Button>
            <Button variant="secondary" onClick={leave}>
              とばす
            </Button>
          </>
        )
      }
    >
      {/* 1枚 かわるたびに 読み上げる */}
      <div aria-live="polite" data-card={card.id}>
        <FitScene key={card.id} width={353} height={216} cropTop={16} className={s.picBox}>
          {card.picture}
        </FitScene>
        <Heading className={s.tutorialHeading}>{card.title}</Heading>
        <Lead className={s.lead}>{card.text}</Lead>
      </div>
    </Screen>
  );
}
