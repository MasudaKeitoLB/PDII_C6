import { useRef, useState } from 'react';
import distanceIcon from '../../assets/icon/distance.svg';
import stepsIcon from '../../assets/icon/steps.svg';
import { isCompleteBirthday } from '../../components/BirthdayFields';
import { Button } from '../../components/Button';
import { FieldMessage } from '../../components/FieldMessage';
import { IconItem, InfoCard } from '../../components/InfoCard';
import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';
import { registerUser } from '../../lib/auth';
import { DEFAULT_HEIGHT_CM, DEFAULT_WEIGHT_KG } from '../../lib/bodyDefaults';
import { getLastTextSize } from '../../lib/lastTextSize';
import { setTextSize } from '../../lib/store';
import type { Profile } from '../../lib/types';
import s from '../screens.module.css';

/**
 * U-09 登録⑨ スマホの許可（M-03, M-04, N-15）
 * スマホの許可画面の前に、理由を ふだんの言葉で説明する。
 */
export function PermissionScreen() {
  const { navigate, registration, resetRegistration, useLoginLetter, motionAccess, allowMotion } = useAppState();
  const [busy, setBusy] = useState(false);
  // 続けて 2回 押されても、2人 登録しない（busy は 次の描画まで 反映されないので ref で 見る）
  const sending = useRef(false);
  const [missing, setMissing] = useState(false);

  // 許可の画面が 出るのは、まだ 聞いていない iPhone だけ。
  // 新しい Android の Chrome は、許可を求める仕組みは あっても 画面は 出ない（permissions.ts）
  const willAsk = motionAccess === 'needs-button';

  const next = async () => {
    if (sending.current) return;
    const r = registration;
    if (!r.name.trim() || !isCompleteBirthday(r.birthday) || !r.nickname.trim() || !r.gender || (useLoginLetter && !r.letter)) {
      setMissing(true);
      return;
    }
    sending.current = true;
    setBusy(true);
    // iPhone では ボタン操作の中で 最初に 許可を求める（この前に await を はさまない）。
    // 許可されなくても 登録は進める（あとから ホームで 許可できる）
    const textSize = getLastTextSize();
    try {
      await allowMotion();
      const profile: Profile = {
        name: r.name,
        birthday: r.birthday,
        letter: useLoginLetter ? r.letter : null,
        nickname: r.nickname,
        gender: r.gender,
        heightCm: r.heightCm ?? DEFAULT_HEIGHT_CM[r.gender],
        weightKg: r.weightKg ?? DEFAULT_WEIGHT_KG[r.gender],
        dailyGoalSteps: r.dailyGoalSteps,
      };
      // 「今は見せない」を選んだときや まだ選んでいないときは 見せない（N-14）
      const registered = registerUser(profile, r.shareConsent?.agreed ?? false);
      // 登録の 間に 使っていた 文字の大きさを そのまま 使う（ホームで 急に 小さく しない）
      if (textSize !== 'normal') setTextSize(registered.id, textSize);
    } catch (e) {
      // 登録できなかったときだけ もう一度 押せるようにする（できたときは 次の画面へ 移るまで 押せないまま）
      sending.current = false;
      setBusy(false);
      throw e;
    }
    resetRegistration();
    navigate('register-ready');
  };

  return (
    <Screen
      title="登録⑨ スマホの許可"
      background="kinari"
      onBack={() => navigate('register-share')}
      footer={
        <>
          {missing && (
            <FieldMessage>
              まだ入れていない ところがあります。
              <br />
              「戻る」で 前の画面を たしかめてください
            </FieldMessage>
          )}
          <Button withArrow onClick={next} disabled={busy}>
            つぎへ
          </Button>
        </>
      }
    >
      <Heading>
        歩数を数えるための
        <br />
        準備をします
      </Heading>
      {willAsk ? (
        <Lead>
          このあと スマホに出る画面で、
          <br />
          「許可」を押してください
        </Lead>
      ) : (
        <Lead>
          「つぎへ」を押すと、
          <br />
          歩数を数える 準備ができます
        </Lead>
      )}
      <div className={s.permissionCards}>
        <InfoCard className={s.permissionCard}>
          <IconItem icon={stepsIcon} title="歩数を数える" iconGap={20.5} iconTop={4}>
            体の動きを使って、
            <br />
            歩数を数えます
          </IconItem>
        </InfoCard>
        <InfoCard className={s.permissionCard}>
          <IconItem icon={distanceIcon} title="歩いた距離をはかる" iconGap={20.5} iconTop={4}>
            歩数と 歩幅から 出します。
            <br />
            いる場所は 使いません
          </IconItem>
        </InfoCard>
      </div>
    </Screen>
  );
}
