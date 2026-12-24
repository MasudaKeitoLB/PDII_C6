import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { useReducedMotion } from '../../flow/usePreferences';
import { detectOs } from '../../lib/platform';
import { holdProgress, isAssistiveClick, withinHoldArea } from '../../lib/walkLock';
import s from './walking.module.css';

/**
 * 押している間（press）と、押しつづけられない 読み上げ・音声の操作で 3秒 待っている間（auto）
 */
type Hold = 'press' | 'auto' | null;

const isHoldKey = (key: string) => key === ' ' || key === 'Enter';

/**
 * 歩いていないのに 歩きスマホ防止が 出たとき（乗り物の 揺れ など）の 逃げ道（M-07）。
 * 1回 押しただけでは 外れない。3秒 押しつづけた ときだけ onUnlock を 呼ぶ。押している間は 帯と 残りの 秒で 進み具合を 見せる（N-07）。
 */
export function HoldToUnlock({ onUnlock }: { onUnlock: () => void }) {
  const reduced = useReducedMotion();
  const [hold, setHold] = useState<Hold>(null);
  const [secondsLeft, setSecondsLeft] = useState(3);
  const barRef = useRef<HTMLSpanElement>(null);
  const onUnlockRef = useRef(onUnlock);
  useEffect(() => {
    onUnlockRef.current = onUnlock;
  }, [onUnlock]);

  useEffect(() => {
    if (!hold) return;
    const startedAt = performance.now();
    let frame = 0;
    const tick = () => {
      const p = holdProgress(performance.now() - startedAt);
      setSecondsLeft(p.secondsLeft);
      // 動きを へらすときは なめらかに のばさず、1秒ごとに 3つに 分けて ふやす
      if (barRef.current) barRef.current.style.transform = `scaleX(${reduced ? (3 - p.secondsLeft + 1) / 3 : p.ratio})`;
      if (p.done) onUnlockRef.current();
      else frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [hold, reduced]);

  const cancel = () => setHold((h) => (h === 'press' ? null : h));

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    // 揺れて 指が ボタンの外へ 出ても、はなすまで ここに 届くようにする
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // つかめない ブラウザでも、ボタンの上に いる間は つづく
    }
    setHold('press');
  };
  const onPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (hold === 'press' && !withinHoldArea(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect())) cancel();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isHoldKey(e.key)) return;
    e.preventDefault();
    if (!e.repeat) setHold('press');
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (!isHoldKey(e.key)) return;
    e.preventDefault();
    cancel();
  };
  const onClick = (e: MouseEvent) => {
    // 読み上げの「押した」は 押しつづけられないので、3秒 待って 外す。待っている間に もう一度 押すと やめる
    if (isAssistiveClick(e.nativeEvent, detectOs() === 'android')) setHold((h) => (h === 'auto' ? null : 'auto'));
  };

  return (
    <>
      <button
        type="button"
        className={s.hold}
        data-holding={hold ?? undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={() => setHold(null)}
        onClick={onClick}
        // 長く 押したときに ブラウザの メニューを 出さない
        onContextMenu={(e) => e.preventDefault()}
      >
        {hold && <span ref={barRef} className={s.holdBar} />}
        {/* 2つの 文を 同じ場所に 重ね、押しても ボタンの 大きさが かわらないようにする */}
        <span className={s.holdText} data-shown={!hold}>
          歩いていないのに 出たとき
          <small>3秒 押しつづけると 1分だけ 使えます</small>
        </span>
        <span className={s.holdText} data-shown={hold !== null}>
          {hold === 'auto' ? 'そのまま お待ちください' : 'そのまま 押しつづけてください'}
          <small>あと {secondsLeft}秒</small>
        </span>
      </button>
      <span className="visually-hidden" role="status">
        {hold ? `あと ${secondsLeft}秒` : ''}
      </span>
    </>
  );
}
