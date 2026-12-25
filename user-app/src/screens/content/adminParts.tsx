// 運営者・施設スタッフの 画面（AP-04・AP-05）で 使う 小さな 部品
import { useId, useRef, useState, type ReactNode } from 'react';
import { Dialog } from '../../components/Dialog';
import pressable from '../../components/pressable.module.css';
import s from './contentAdmin.module.css';

export function AdminButton({ main = false, disabled, onClick, children, label }: { main?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode; label?: string }) {
  return (
    <button type="button" className={`${pressable.pressable} ${s.button} ${main ? s.main : ''}`} disabled={disabled} aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
}

/** 入力の 1つ：名前・残りの 文字・説明・まちがいの 文を まとめて、読み上げにも つなぐ */
export function Field({
  label,
  hint,
  error,
  count,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  count?: string;
  children: (input: { id: string; className: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => ReactNode;
}) {
  const id = useId();
  const about = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className={s.field}>
      <div className={s.label}>
        <label htmlFor={id}>{label}</label>
        {count && <span className={s.count}>{count}</span>}
      </div>
      {children({ id, className: s.input, 'aria-invalid': error !== undefined, 'aria-describedby': about })}
      {hint && (
        <p id={`${id}-hint`} className={s.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className={s.error}>
          {error}
        </p>
      )}
    </div>
  );
}

/** いくつかから 1つ えらぶ */
export function Choices<T extends string>({ label, value, options, error, onChange }: { label: string; value: T; options: { id: T; label: ReactNode }[]; error?: string; onChange: (id: T) => void }) {
  const id = useId();
  return (
    <div className={s.field}>
      <p id={id} className={s.label}>
        {label}
      </p>
      <div className={s.choices} role="radiogroup" aria-labelledby={id}>
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={o.id === value} className={s.choice} onClick={() => onChange(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      {error && <p className={s.error}>{error}</p>}
    </div>
  );
}

/** 大事な 操作の 前の 確認。送っている 間は 2回 押せない・とじられない */
export function ConfirmDialog({
  label,
  title,
  children,
  action,
  cancel,
  onAction,
  onClose,
}: {
  label: string;
  title: string;
  children?: ReactNode;
  action: string;
  cancel: string;
  onAction: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const run = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    try {
      await onAction();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };
  return (
    <Dialog label={label} onClose={() => !sending.current && onClose()}>
      <h2 className={s.confirmTitle}>{title}</h2>
      {children && <div className={s.confirmText}>{children}</div>}
      <div className={s.confirmButtons}>
        <AdminButton main disabled={busy} onClick={() => void run()}>
          {busy ? '送っています…' : action}
        </AdminButton>
        <AdminButton disabled={busy} onClick={onClose}>
          {cancel}
        </AdminButton>
      </div>
    </Dialog>
  );
}
