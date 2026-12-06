import { useRef, useState } from 'react';
import { isCompleteBirthday } from '../../components/BirthdayFields';
import { useAppState } from '../../flow/AppState';
import { login } from '../../lib/auth';
import { serverConfig } from '../../lib/serverConfig';
import { loginOnServer, reconnectAfterLocalLogin } from '../../lib/sync';
import type { LoginFailure } from './LoginFailedMessage';

/** ログインの最後の画面で「アプリに入る」を押したとき */
export function useLoginSubmit() {
  const { loginDraft, useLoginLetter, navigate, resetLogin, motionAccess, allowMotion } = useAppState();
  const [failed, setFailed] = useState<LoginFailure | null>(null);
  const [busy, setBusy] = useState(false);
  // サーバーの返事を 待っている間に もう一度 押されても、2回 送らない（busy は 次の描画まで 反映されないので ref で 見る）
  const sending = useRef(false);

  // iPhone で まだ許可していなければ、「アプリに入る」を押した この操作の中で 許可を求める（M-03）。
  // 開いた直後で まだ調べている間（checking）に押されたときも 求める（許可のいらない端末では すぐ granted になる）。
  // 求めるのは 最初の await より前に する（サーバーの返事を待ったあとでは 操作の中と みなされない）
  const askMotion = () => {
    if (motionAccess !== 'granted' && motionAccess !== 'unsupported') void allowMotion();
  };

  const enter = () => {
    resetLogin();
    navigate('home');
  };

  const submit = async () => {
    if (sending.current || !isCompleteBirthday(loginDraft.birthday)) return;
    const credentials = {
      name: loginDraft.name,
      birthday: loginDraft.birthday,
      letter: useLoginLetter ? loginDraft.letter : null,
    };
    // まず この端末にいる人で 探す（つながらなくても 入れる）。
    // サーバーに つながる設定では デモ用の サンプルの人には 当てない（同じ名前・誕生日の 本物の人が サンプルに 入ってしまわないように）
    const local = login(credentials, { includeSamples: serverConfig.status !== 'on' });
    if (local) {
      askMotion();
      enter();
      // サーバーと つながっていない人なら 裏で つなぎなおす（失敗しても この端末では そのまま使える）
      void reconnectAfterLocalLogin(local, credentials).catch((e) => console.error('サーバーに つなぎなおせませんでした', e));
      return;
    }
    // この端末に いない人：サーバーに つながる設定のときだけ、サーバーで 探す（別の端末で 登録した人）
    if (serverConfig.status !== 'on') {
      setFailed({ kind: 'mismatch' });
      return;
    }
    askMotion();
    sending.current = true;
    setBusy(true);
    try {
      const result = await loginOnServer(credentials);
      if (result.status === 'ok') {
        enter();
        return;
      }
      setFailed(result.status === 'wait' ? { kind: 'wait', seconds: result.seconds } : { kind: result.status });
    } catch (e) {
      // 思わぬ失敗（保存できない など）：つながらなかったときと 同じに 知らせる
      console.error('サーバーで ログインできませんでした', e);
      setFailed({ kind: 'offline' });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return { submit, failed, busy, clearFailed: () => setFailed(null) };
}
