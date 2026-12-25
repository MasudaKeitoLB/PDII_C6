import { useState } from 'react';
import { Button } from '../../components/Button';
import { Heading, Lead, Screen } from '../../components/Screen';
import { TextField } from '../../components/TextField';
import { useAppState, useStep } from '../../flow/AppState';
import { useWideLayout } from '../../flow/useWideLayout';
import { isAdminEntryCode } from '../../lib/admin';
import { NAME_MAX_LENGTH } from '../../lib/limits';
import s from '../screens.module.css';

/**
 * L-01 ログイン① お名前（M-02, N-13）
 * 「おかえりなさい」で 前と同じ手順だと分かるように。入力の形は 登録と同じ。
 * 入口コード（1507）が 入力されたときは 管理者ログインへ 進む。
 */
export function LoginNameScreen() {
  const { navigate, loginDraft, updateLogin, resetLogin, loginOrder } = useAppState();
  const wide = useWideLayout();
  const step = useStep('login-name', loginOrder, 'start', 'login-birthday');
  const [error, setError] = useState<string | null>(null);

  const next = () => {
    if (loginDraft.name.trim() === '') {
      setError('お名前を 入れてください');
      return;
    }
    if (isAdminEntryCode(loginDraft.name)) {
      resetLogin();
      navigate(wide ? 'admin-pc-login' : 'admin-login');
      return;
    }
    navigate(step.next);
  };

  return (
    <Screen
      title="ログイン① お名前"
      onBack={() => navigate('start')}
      progress={step.progress}
      footer={
        <Button withArrow onClick={next}>
          つぎへ
        </Button>
      }
    >
      <Heading>
        おかえりなさい
        <br />
        お名前を 入れてください
      </Heading>
      <Lead>登録したときの お名前です</Lead>
      <div className={s.loginNameField}>
        <TextField
          id="login-name"
          label="お名前"
          value={loginDraft.name}
          placeholder="例：山田 花子"
          maxLength={NAME_MAX_LENGTH}
          autoComplete="name"
          error={error}
          onChange={(name) => {
            updateLogin({ name });
            if (error) setError(null);
          }}
          onSubmit={next}
        />
      </div>
    </Screen>
  );
}
