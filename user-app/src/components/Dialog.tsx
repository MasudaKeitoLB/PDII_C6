import { useRef, type ReactNode } from 'react';
import { useModalFocus } from './useModalFocus';
import styles from './Dialog.module.css';

interface DialogProps {
  label: string;
  onClose: () => void;
  children: ReactNode;
}

/** 大事な操作の前の確認（N-07）。うしろを暗くして、画面のまん中に出す */
export function Dialog({ label, onClose, children }: DialogProps) {
  const ref = useRef<HTMLDivElement>(null);

  useModalFocus(ref, onClose);

  return (
    <div className={styles.backdrop} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className={styles.dialog} role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}
