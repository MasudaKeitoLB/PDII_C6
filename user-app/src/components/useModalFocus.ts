import { useEffect, useRef, type RefObject } from 'react';

/** キーボードの Tab で 移れる もの（押せないボタン・わざと 外してある ものは 数えない） */
const FOCUSABLE = ['button:not(:disabled)', '[href]', 'input:not(:disabled)', 'select:not(:disabled)', 'textarea:not(:disabled)', '[tabindex]']
  .map((s) => `${s}:not([tabindex="-1"])`)
  .join(', ');

function focusables(root: HTMLElement): HTMLElement[] {
  // 見えていない ものは 除く
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((e) => e.getClientRects().length > 0);
}

/**
 * 画面に 重ねて出す 窓（Dialog・PickerSheet）の、キーボードの 位置の あつかい。
 * - 開いたら 窓の中（focusFirst が 返した もの。なければ 最初の ボタン）に 移る
 * - Tab・Shift+Tab は 窓の中だけを 回る。Escape で 閉じる
 * - 閉じたら 開く前の 場所（開いたボタン）に もどる
 */
export function useModalFocus(ref: RefObject<HTMLElement>, onClose: () => void, focusFirst?: (root: HTMLElement) => HTMLElement | null): void {
  // 開いている間に 親が 作りなおされても、いつも いまの onClose を 呼ぶ
  const onCloseRef = useRef(onClose);
  const focusFirstRef = useRef(focusFirst);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (focusFirstRef.current?.(root) ?? focusables(root)[0])?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      // 上に 歩きスマホ防止が 重なっている間は 何もしない（そちらの ボタンに 移れるように）
      if (root.closest('[inert]')) return;
      if (e.key === 'Escape') {
        onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusables(root);
      if (items.length === 0) {
        // 送っている間など、押せるものが 1つも ない：うしろの画面へ 出さない
        e.preventDefault();
        return;
      }
      const at = items.indexOf(document.activeElement as HTMLElement);
      const edge = e.shiftKey ? 0 : items.length - 1;
      // 窓の 端に いるか、窓の外に 出ていたら、反対の端・はじめに もどす
      if (at === edge || !root.contains(document.activeElement)) {
        e.preventDefault();
        items[e.shiftKey ? items.length - 1 : 0].focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [ref]);
}
