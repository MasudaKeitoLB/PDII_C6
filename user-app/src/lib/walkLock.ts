// 歩きスマホ防止（N-10）が、乗り物の 揺れなどで 歩いていないのに 出たときの 逃げ道の 決まり（M-07）。
// 気軽に 外せないよう 3秒 押しつづけたときだけ 外し、1分たったら いつもの 歩きスマホ防止に もどす。

/** 押しつづける 長さ */
export const UNLOCK_HOLD_MS = 3000;
/** 外したあと、揺れが つづいても ロックを 出さない 長さ */
export const LOCK_SNOOZE_MS = 60_000;
/** 押している指が ボタンの外へ これだけ ずれても 押しつづけている ことにする（乗り物は 揺れる） */
export const HOLD_SLOP_PX = 60;

/** まだ ロックを 出さない間か。端末の 時計が もどされても、1分より 長くは 出さないままに しない */
export function lockSnoozed(until: number, nowMs: number): boolean {
  const left = until - nowMs;
  return left > 0 && left <= LOCK_SNOOZE_MS;
}

export interface HoldProgress {
  /** 0〜1 */
  ratio: number;
  /** あと 何秒（はじめが 3、おわりが 0） */
  secondsLeft: number;
  done: boolean;
}

export function holdProgress(elapsedMs: number): HoldProgress {
  const ratio = Math.min(1, Math.max(0, elapsedMs / UNLOCK_HOLD_MS));
  return { ratio, secondsLeft: Math.ceil((UNLOCK_HOLD_MS * (1 - ratio)) / 1000), done: ratio >= 1 };
}

/** 指が ボタンの 上か、その 近くに あるか */
export function withinHoldArea(x: number, y: number, box: { left: number; right: number; top: number; bottom: number }): boolean {
  return x >= box.left - HOLD_SLOP_PX && x <= box.right + HOLD_SLOP_PX && y >= box.top - HOLD_SLOP_PX && y <= box.bottom + HOLD_SLOP_PX;
}

/**
 * 読み上げ（VoiceOver・TalkBack）や 音声の操作から 届いた「押した」か。押しつづける ことが できないので、別の 外し方に する。
 * 指や マウスの ふつうの「押した」は 回数（detail）が 1以上で、ボタンを はなした あとなので buttons は 0
 */
export function isAssistiveClick(e: { detail: number; buttons: number }, android: boolean): boolean {
  return e.detail === 0 || (android && e.buttons === 1);
}
