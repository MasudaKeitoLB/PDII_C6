import { useEffect, useState, type CSSProperties } from 'react';
import homeBg from '../../assets/scene/home-bg.svg';
import homeBgXlarge from '../../assets/scene/home-bg-xlarge.svg';
import pointIcon from '../../assets/icon/point.svg';
import starIcon from '../../assets/icon/star.svg';
import hero from '../../assets/sprite/hero.svg';
import { Button } from '../../components/Button';
import { EnemyMotion } from '../../components/EnemyMotion';
import { EnemySprite } from '../../components/EnemySprite';
import { ExpBar } from '../../components/ExpBar';
import { FitScene, Place } from '../../components/FitScene';
import { GameWindow } from '../../components/GameWindow';
import { HpBar } from '../../components/HpBar';
import { ProgressBar } from '../../components/ProgressBar';
import { Screen } from '../../components/Screen';
import { StageScene, stageBackground } from '../../components/StageScene';
import { ThreadDots } from '../../components/ThreadDots';
import { useAppState, useUser } from '../../flow/AppState';
import { useHomeFit } from '../../flow/useHomeFit';
import { motionNoticeKind } from '../../lib/motionNotice';
import { detectOs } from '../../lib/platform';
import { dayKey, formatReceived, now } from '../../lib/dates';
import { enemySprite } from '../../data/enemySprites';
import { stagePlaceAt } from '../../data/stages';
import { ENEMY_NAMES, bossAt, enemyDef, levelProgress, nextEnemyHp, placeName, stepsToNextLevel, upcomingEnemy } from '../../lib/game';
import { formatSteps } from '../../lib/health';
import { dressedHero } from '../../lib/heroLook';
import { SCENE_WIDTH, SKY_CROP, homeSceneHeight, numberEm } from '../../lib/homeFit';
import { playOf, pointBalance } from '../../lib/play';
import type { EnemyId } from '../../lib/types';
import { HomeExtras } from '../content/HomeExtras';
import { TutorialInvite } from '../quest/TutorialInvite';
import s from './app.module.css';

/** 次に会う敵の 場面の中の位置（左はし）。足もとは 道の上 y=254 にそろえる */
const ENEMY_X = 258;
/** 今ある3体（Figma の絵）は 今の位置を そのまま残す */
const OLD_ENEMY_X: Partial<Record<EnemyId, number>> = { amagumo: 258, happappa: 268, ishikoron: 264 };
const ENEMY_FOOT_Y = 254;
/** 次の敵の HPバー：頭の上なら 絵との すきま、足もとの下なら 足もととの すきま */
const HP_GAP = 6;
/** 足もとの下の バーは x=160〜383 の 中に 右を そろえて 出す（主人公 x=67〜152 に 重ねない。長いときは バーが ちぢむ） */
const HP_BELOW_LEFT = 160;
/** 頭の上の バーの まん中は ここより 右に しない（文字が 大きいときも 右はしから はみ出さない） */
const HP_CENTER_MAX = 286;
/** 場面の 地面（道の 上はし）の 高さ。粒は エリア名・ポイントの枠の 高さから 出る */
const GROUND_Y = 250;
const SKY_Y = 60;
/** 水の輪・波を 出す 高さ（道の まん中。地面から） */
const FLOOR_GAP = 22;

/**
 * H-01 ホーム（冒険）／ H-01b（文字：とても大きい）
 * いちばん大きく「今日の目標まで あと何歩」（M-10）。経験値は「次のレベルまで あと○歩」と歩数で表す。
 */
export function HomeScreen() {
  const user = useUser();
  const { motionAccess, allowMotion, motionSignal, recheckMotion, walk } = useAppState();
  // 「値が届かない」は スマホ・タブレット（iPhone・iPad・Android）で開いたときだけ出す（PC のデモには センサーが無い）。
  // 画面の広さでは 決めない（広い Android タブレットでも 出すため）
  const phoneLike = detectOs() !== 'other';
  const [rechecking, setRechecking] = useState(false);
  useEffect(() => {
    if (motionSignal !== 'unknown') setRechecking(false);
  }, [motionSignal]);
  const kind = motionNoticeKind(motionAccess, motionSignal, phoneLike);
  // たしかめている間も 案内を消さない（消えて 3秒後に また出る ちらつきを ふせぐ）
  const notice = rechecking && kind === null && motionAccess === 'granted' ? 'silent' : kind;
  const recheck = () => {
    // iPhone では ボタン操作の中で 最初に 許可を求める
    const pending = recheckMotion();
    setRechecking(true);
    // 許可されなかったときは 値を見なおさないので、ここで「たしかめています…」を もどす
    void pending.then((access) => {
      if (access !== 'granted') setRechecking(false);
    });
  };
  const xl = user.textSize === 'xlarge';
  // 短い スマホの 画面では 空を 切り、絵と まどを 上げて、今日の歩数の 台を スクロールせずに 見せる
  const fit = useHomeFit(user.textSize);
  const tight = fit === 'tight';
  const raised = xl || tight;
  // 更新の 時刻は、題が 2行に 折れて 数字を おし下げないよう、このときだけ 下の 目標の 行に 出す
  const updatedBelow = raised;
  const today = now();
  const todaySteps = user.days[dayKey(today)] ?? 0;
  const goal = user.dailyGoalSteps;
  const left = Math.max(0, goal - todaySteps);
  const reached = todaySteps >= goal;
  const lastSync = user.lastSyncAt ? new Date(user.lastSyncAt) : null;
  const enemy = upcomingEnemy(user.game);
  // ボス（160×160）は ポイントの枠に 重ならないよう 小さくして出す（とても大きいときは さらに小さく）
  const big = enemyDef(enemy).kind === 'boss' || enemyDef(enemy).kind === 'ura';
  const enemyScale = big ? (raised ? 0.6 : 0.75) : 1;
  const enemyHeight = enemySprite(enemy).height * enemyScale;
  // いまいるエリアの名前と、ボスと戦っている間の のこりの歩数
  const place = placeName(user.game.pos);
  const boss = bossAt(user.game.pos);
  const shift = raised ? -30 : 0; // とても大きいとき・画面が 短いときは 絵を小さくして 数字と文字を優先する（H-01b 注記）
  // 次の敵の HPバーと「あと ○歩」。ふつうは 頭の上。ボスと 絵を 上げたとき（とても大きい・短い画面）は 頭の上に
  // 場所が ない（ポイントの枠に 重なる）ので 足もとの 下に 右を そろえて出す
  const hp = nextEnemyHp(user.game);
  const enemyX = OLD_ENEMY_X[enemy] ?? ENEMY_X;
  const enemyFootY = ENEMY_FOOT_Y + shift;
  const hpAbove = !big && !raised;
  const hpTone = big ? 'boss' : enemyDef(enemy).kind === 'rare' ? 'rare' : 'normal';
  const windowTop = raised ? 269 : 311;
  const sceneHeight = homeSceneHeight(fit, user.textSize);
  // いちばん 大きい 数字。けたが 多い日も 台から はみ出さないよう、はばを CSS に 渡す
  const bigNumber = formatSteps(reached ? todaySteps : left);
  const points = formatSteps(pointBalance(user));
  // いまいる エリアの 場面（背景・季節の ギミック・さわれる 目じるし）。絵を 上げるときは 地面も 30px 上げる
  const { stage, phase } = stagePlaceAt(user.game.pos);
  const groundY = GROUND_Y + shift;

  return (
    <Screen
      title="ホーム（冒険）"
      tab="adventure"
      overlay={<TutorialInvite />}
      scene={
        <FitScene width={SCENE_WIDTH} height={sceneHeight} cropTop={fit === 'full' ? 0 : SKY_CROP}>
          {/* 歩いている 間は 歩きスマホ防止の 下に なるので、目じるしを 押せなくし、動きも 止める */}
          <StageScene
            layout="home"
            stage={stage}
            phase={phase}
            seed={user.game.seed}
            width={SCENE_WIDTH}
            height={sceneHeight}
            groundY={groundY}
            skyY={SKY_Y}
            floorY={groundY + FLOOR_GAP}
            bg={stageBackground(stage, raised ? homeBgXlarge : homeBg, shift)}
            interactive={walk === 'idle'}
            paused={walk !== 'idle'}
          />
          <Place x={228} y={61}>
            <GameWindow className={s.pointWindow}>
              <img className={s.pointIcon} src={pointIcon} alt="" />
              <p className={s.pointLabel}>ポイント</p>
              <p className={s.pointValue} style={{ '--num-em': numberEm(points) } as CSSProperties}>
                {points}
              </p>
            </GameWindow>
          </Place>
          <Place x={11} y={61}>
            {/* エリア名の 札：名前と、7色の 糸（いまの 道と 色の もどった 道） */}
            <p className={s.placeName} aria-label={`いまいる所：${place}`}>
              <span className={s.placeText}>{place}</span>
              <ThreadDots pos={user.game.pos} lap={user.game.lap} />
            </p>
            {/* ボスと戦っている間だけ、のこりの歩数を 小さく1行（名前は 読み上げで伝える。絵は 右に出ている） */}
            {boss && (
              <p className={s.bossLeft} aria-label={`ボス ${ENEMY_NAMES[boss.id]} あと ${formatSteps(boss.left)}歩`}>
                ボス あと <strong>{formatSteps(boss.left)}歩</strong>
              </p>
            )}
          </Place>
          <Place x={67} y={170 + shift}>
            <img src={dressedHero('stand', playOf(user).look) ?? hero} alt="" data-hero />
          </Place>
          {/* 次の敵は その敵の 動きの型で 小さく 動く（画面は ゆらさない。動きを へらすときは 止まる） */}
          <Place x={enemyX} y={enemyFootY - enemyHeight}>
            <EnemyMotion id={enemy}>
              <EnemySprite id={enemy} scale={enemyScale} />
            </EnemyMotion>
          </Place>
          <Place
            x={hpAbove ? Math.min(HP_CENTER_MAX, enemyX + (enemySprite(enemy).width * enemyScale) / 2) : HP_BELOW_LEFT}
            y={hpAbove ? enemyFootY - enemyHeight - HP_GAP : enemyFootY + HP_GAP}
            className={hpAbove ? s.hpAbove : s.hpBelow}
          >
            {/* ボスの のこりは 左上の行で 読み上げるので、ボスの バーは 読み上げない */}
            <div data-next-hp={hp.boss ? 'boss' : 'enemy'} className={hpAbove ? undefined : s.hpBelowBox}>
              <HpBar
                left={hp.left}
                total={hp.total}
                tone={hpTone}
                shrink={!hpAbove}
                label={hp.boss ? undefined : `次の敵に 会うまで あと ${formatSteps(hp.left)}歩`}
              />
            </div>
          </Place>
          <Place x={11} y={windowTop}>
            <GameWindow className={s.statusWindow}>
              <p className={s.heroName} style={{ '--name-len': [...user.nickname].length } as CSSProperties}>
                {user.nickname}
              </p>
              <p className={s.level}>
                <span className={s.levelLabel}>レベル</span>
                <span className={s.levelValue}>{user.game.level}</span>
              </p>
              <div className={s.expBar}>
                <ExpBar value={levelProgress(user.game)} label={`経験値 次のレベルまで あと${formatSteps(stepsToNextLevel(user.game))}歩`} />
              </div>
              <p className={s.expText}>
                次のレベルまで あと <strong>{formatSteps(stepsToNextLevel(user.game))}歩</strong>
              </p>
            </GameWindow>
          </Place>
        </FitScene>
      }
    >
      {/* 数えられない人にだけ、今日の歩数の上に出す（ほかの人には 何も出さない：N-06） */}
      {notice === 'needs-button' && (
        <section className={s.motionNotice} aria-label="歩数を数える準備">
          <p>
            歩数を 数えるには、下のボタンを 押してください。
            <br />
            スマホに出る画面で「許可」を 押します
          </p>
          <Button onClick={() => void allowMotion()}>歩数を 数えはじめる</Button>
        </section>
      )}
      {(notice === 'blocked' || notice === 'silent') && (
        <section className={s.motionNotice} aria-label="歩数を数える準備">
          <p>
            いまは 歩数を 数えられません。
            <br />
            スタッフに 声をかけてください
          </p>
          {notice === 'silent' && (
            <Button variant="secondary" onClick={recheck} disabled={rechecking}>
              {rechecking ? 'たしかめています…' : 'もう一度 たしかめる'}
            </Button>
          )}
        </section>
      )}
      <section className={tight ? `${s.todayCard} ${s.todayTight}` : s.todayCard} aria-label="今日の歩数">
        <div className={s.todayHead}>
          <p className={s.todayTitle}>{reached ? '今日の目標を 達成しました' : '今日の目標まで あと'}</p>
          {!updatedBelow && lastSync && <p className={s.updated}>{formatReceived(lastSync, today)} 更新</p>}
        </div>
        <p className={reached ? `${s.leftSteps} ${s.withStar}` : s.leftSteps} style={{ '--num-em': numberEm(bigNumber) } as CSSProperties}>
          {reached && <img className={s.reachedStar} src={starIcon} alt="" />}
          {bigNumber}
          <span className={s.leftUnit}> 歩</span>
        </p>
        <ProgressBar value={goal > 0 ? todaySteps / goal : 0} label={`目標 ${formatSteps(goal)}歩 のうち ${formatSteps(todaySteps)}歩`} className={s.todayBar} />
        <div className={s.todayRows}>
          <p>
            今日 <strong>{formatSteps(todaySteps)}歩</strong>
          </p>
          <p className={updatedBelow ? s.goalRow : undefined}>
            <span>
              目標 <strong>{formatSteps(goal)}歩</strong>
            </span>
            {updatedBelow && lastSync && <span className={s.updatedInline}> {formatReceived(lastSync, today)} 更新</span>}
          </p>
        </div>
      </section>
      {/* お知らせ（S-12）と 広告の 1枠（S-10）。無いときは 何も 出ない */}
      <HomeExtras />
    </Screen>
  );
}
