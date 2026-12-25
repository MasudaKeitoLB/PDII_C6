import { useEffect, useRef, useState } from 'react';
import garapon from '../../assets/scene/garapon.svg';
import { Button } from '../../components/Button';
import { ItemSprite } from '../../components/ItemSprite';
import { Heading, Screen } from '../../components/Screen';
import { useAppState, useUser } from '../../flow/AppState';
import { now } from '../../lib/dates';
import { GACHA_COST, GACHA_PITY, GACHA_REFUND, RARITY_LABEL, gachaOdds, gachaResult, pullsSinceRare, ratePercent, rateWords } from '../../lib/gacha';
import { formatSteps } from '../../lib/health';
import { newUuid } from '../../lib/ids';
import { playOf, pointBalance, wear } from '../../lib/play';
import { playSound } from '../../lib/sound';
import { drawGacha, updatePlay } from '../../lib/store';
import s from './play.module.css';

/** 引く 画面と 結果の 画面が 入れかわった すぐ あとは、下の ボタンを 受けつけない（二度押しの 2回目が 次の 画面の ボタンに 当たらないように） */
const SETTLE_MS = 800;

/**
 * T-02 ガチャ（S-07）：引く前に、へる ポイントと 出やすさを 見せる。1回ずつ 引き、つづけて 引かせる 演出や「あと少し」は 出さない。
 * 引いた ものは 押した その場で 保存するので、結果を 見ないで 閉じても のこる
 */
export function GachaScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const play = playOf(user);
  const points = pointBalance(user);
  /** 「次の 1回」の しるし。結果を 見おわったら 新しくする（同じ しるしでは 2回 引かない） */
  const [pullId, setPullId] = useState(newUuid);
  const result = gachaResult(play, pullId);
  const got = result?.item;

  const changedAt = useRef(0);
  const settled = () => performance.now() - changedAt.current >= SETTLE_MS;
  useEffect(() => {
    changedAt.current = performance.now();
  }, [pullId, got]);
  useEffect(() => {
    if (got) playSound(got.rarity === 3 ? 'rare' : 'chime');
  }, [got]);

  const back = () => {
    if (settled()) setPullId(newUuid());
  };

  if (result && got) {
    const slot = got.slot === 'charm' ? null : got.slot;
    const wearNow = () => {
      if (!slot || !settled()) return;
      updatePlay(user.id, (p) => wear(p, slot, got.id, now().toISOString()));
      navigate('treasure-dress');
    };
    return (
      <Screen
        key="result"
        title="ガチャの 結果"
        onBack={back}
        footerRow={slot !== null}
        footer={
          <>
            {slot && <Button onClick={wearNow}>着けてみる</Button>}
            <Button variant={slot ? 'secondary' : 'primary'} onClick={back}>
              もどる
            </Button>
          </>
        }
      >
        <section className={s.result} aria-label="手に入れた もの">
          <p className={s.rarity} data-rarity={got.rarity}>
            {got.rarity === 3 ? 'めずらしいものが 出ました' : '手に入れました'}
          </p>
          <div className={s.resultItem}>
            <ItemSprite id={got.id} size={112} />
          </div>
          <Heading className={s.resultName}>{got.name}</Heading>
          <p className={s.resultNote}>{got.note}</p>
        </section>
        <p className={s.resultState}>
          {result.refund > 0 ? `前にも 手に入れているので、${result.refund}ポイント もどりました` : 'はじめての ものです'}
        </p>
        <p className={s.resultState}>
          いまの ポイント <strong>{formatSteps(points)}</strong>
        </p>
      </Screen>
    );
  }

  const odds = gachaOdds(pullsSinceRare(play));
  const enough = points >= GACHA_COST;
  return (
    <Screen
      key="pull"
      title="ガチャ"
      onBack={() => navigate('treasure')}
      footerGap={8}
      footer={
        <>
          <p className={s.cost}>
            {enough ? (
              <>
                ポイント {formatSteps(points)} → <strong>{formatSteps(points - GACHA_COST)}</strong>
              </>
            ) : (
              `いまは ${points}ポイント。${GACHA_COST} たまると 引けます`
            )}
          </p>
          <Button
            disabled={!enough}
            className={enough ? undefined : s.notYet}
            onClick={() => {
              if (settled()) drawGacha(user.id, pullId);
            }}
          >
            {GACHA_COST}ポイントで 引く
          </Button>
        </>
      }
    >
      <div className={s.gachaHead}>
        <img src={garapon} alt="" />
        <div>
          <Heading className={s.gachaTitle}>ガチャ</Heading>
          <p className={s.gachaLead}>ポイントの くじです</p>
          <p className={s.gachaLead}>はずれは ありません</p>
        </div>
      </div>
      <section className={s.odds} aria-labelledby="gacha-odds">
        <h2 id="gacha-odds" className={s.oddsTitle}>
          出やすさ
        </h2>
        <ul>
          {odds.map((o) => (
            <li key={o.rarity}>
              <span className={s.oddsName}>{RARITY_LABEL[o.rarity]}</span>
              <span className={s.oddsRate}>
                {rateWords(o.rate)} <strong>{ratePercent(o.rate)}</strong>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <ul className={s.rules}>
        <li>
          めずらしいものは {GACHA_PITY}回 引くまでに かならず 1回は 出ます
        </li>
        <li>同じものが 出たら {GACHA_REFUND}ポイント もどります</li>
      </ul>
    </Screen>
  );
}
