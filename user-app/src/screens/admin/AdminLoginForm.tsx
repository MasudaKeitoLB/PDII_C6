import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FieldMessage } from '../../components/FieldMessage';
import pressable from '../../components/pressable.module.css';
import { useAppState } from '../../flow/AppState';
import { checkAdminLogin } from '../../lib/admin';
import { loginAdminOnServer } from '../../lib/adminServer';
import { serverConfig } from '../../lib/serverConfig';
import { setAdminSession } from '../../lib/store';
import type { AdminAccount } from '../../lib/types';
import s from './adminLogin.module.css';

interface AdminLoginFormProps {
  variant: 'phone' | 'pc';
  onSuccess: (account: AdminAccount) => void;
}

/**
 * 管理者ログイン（AM-01・AP-01）：運営者が発行した アカウントIDとパスワードで入る（M-15・N-13）。
 * どちらが合わなかったかは 出さない。パスワードは「表示」で 見て確かめられる。
 */
export function AdminLoginForm({ variant, onSuccess }: AdminLoginFormProps) {
  const { navigate } = useAppState();
  const [accountId, setAccountId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const idRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const prefix = `admin-${variant}`;

  useEffect(() => {
    idRef.current?.focus({ preventScroll: true });
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    if (accountId.trim() === '' || password === '') {
      setError('アカウントIDと パスワードを 入れてください');
      (accountId.trim() === '' ? idRef : passwordRef).current?.focus();
      return;
    }

    if (serverConfig.status !== 'on') {
      const account = checkAdminLogin(accountId, password);
      if (!account) {
        setError('アカウントIDか パスワードが ちがいます');
        passwordRef.current?.select();
        return;
      }
      setAdminSession(account.id);
      onSuccess(account);
      return;
    }

    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await loginAdminOnServer(accountId, password);
      if (res.status === 'ok') {
        onSuccess(res.account);
        return;
      }
      if (res.status === 'wait') {
        setError(`何度か まちがえたため、あと ${res.seconds}秒ほど 待ってから ためしてください`);
        return;
      }
      if (res.status === 'offline') {
        setError('通信できません。インターネットへの つながりを 確かめて、もう一度 ためしてください');
        return;
      }
      setError('アカウントIDか パスワードが ちがいます');
      passwordRef.current?.select();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const onEdit = () => {
    if (error) setError(null);
  };

  return (
    <form className={`${s.form} ${s[variant]}`} onSubmit={submit} noValidate>
      <h1 className={s.title}>{variant === 'pc' ? '管理者ログイン' : 'ログイン'}</h1>
      <p className={s.lead}>施設のスタッフ・ケアマネージャーの方の画面です</p>

      <label className={s.label} htmlFor={`${prefix}-id`}>
        アカウントID
      </label>
      <input
        ref={idRef}
        id={`${prefix}-id`}
        className={s.input}
        type="text"
        value={accountId}
        disabled={busy}
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${prefix}-error` : undefined}
        onChange={(e) => {
          setAccountId(e.target.value);
          onEdit();
        }}
        onKeyDown={(e) => {
          // 改行で 次のパスワードへ（まだ送らない）
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && password === '') {
            e.preventDefault();
            passwordRef.current?.focus();
          }
        }}
      />

      <label className={`${s.label} ${s.labelPassword}`} htmlFor={`${prefix}-password`}>
        パスワード
      </label>
      <div className={s.passwordBox}>
        <input
          ref={passwordRef}
          id={`${prefix}-password`}
          className={`${s.input} ${s.passwordInput}`}
          type={showPassword ? 'text' : 'password'}
          value={password}
          disabled={busy}
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${prefix}-error` : undefined}
          onChange={(e) => {
            setPassword(e.target.value);
            onEdit();
          }}
        />
        <button
          type="button"
          className={s.show}
          disabled={busy}
          aria-pressed={showPassword}
          aria-controls={`${prefix}-password`}
          aria-label={showPassword ? 'パスワードを かくす' : 'パスワードを 表示する'}
          onClick={() => setShowPassword((v) => !v)}
        >
          {showPassword ? 'かくす' : '表示'}
        </button>
      </div>

      {error && (
        <div className={s.error}>
          <FieldMessage id={`${prefix}-error`}>{error}</FieldMessage>
        </div>
      )}

      <button type="submit" disabled={busy} className={`${pressable.pressable} ${pressable.green} ${s.submit}`}>
        {busy ? '確認中…' : 'ログイン'}
      </button>

      <p className={s.note}>
        アカウントは 運営者が発行します。
        <br />
        {variant === 'pc' ? (
          'パスワードを忘れたときは、運営者に連絡してください。'
        ) : (
          <>
            パスワードを忘れたときは、
            <br />
            運営者に連絡してください。
          </>
        )}
      </p>

      <button type="button" className={s.backToUser} onClick={() => navigate('login-name')}>
        利用者のログインにもどる
      </button>
    </form>
  );
}
