// 歩いている間に 画面が 消えないようにする しくみの 決まり（M-07・N-18）。
//
// 歩歩は 開いている間だけ 体の動きで 歩数を 数える。画面が 自動で 消えると 値が 届かなくなるので、
// 「画面を 消さない」（Screen Wake Lock）を ブラウザに たのむ。ただし 置いたままの スマホの 電池を へらさないよう、
// 10分 歩かず 画面にも さわらなければ やめる。また 動いたら たのみなおす。
//
// ことわられても（電池の節約中 など）何も 出さずに そのまま 動く。時計と たのみ方を 外から わたすので、node --test で 確かめられる。

/** 歩数も 画面の操作も これだけ なければ、画面を 消さないのを やめる */
export const WAKE_IDLE_MS = 600_000;
/** ことわられた・ブラウザに 取り上げられた あと、次に たのむまで（歩くたびに たのみつづけない） */
export const WAKE_RETRY_MS = 30_000;

/** ブラウザの WakeLockSentinel のうち 使う分 */
export interface WakeSentinel {
  readonly released: boolean;
  release(): Promise<void>;
}

export interface WakeKeeperDeps {
  /** 画面を 消さないよう たのむ。使えないブラウザでは null */
  request: (() => Promise<WakeSentinel>) | null;
  now: () => number;
  setTimer: (run: () => void, ms: number) => number;
  clearTimer: (id: number) => void;
}

export interface WakeKeeper {
  /** 画面を 消したくない 場面か（ログイン中・利用者の画面・表示中・数えられる）。入に なったときは 動きが あったのと 同じ */
  setActive(active: boolean): void;
  /** 歩いた・画面に さわった */
  touch(): void;
}

export function createWakeKeeper({ request, now, setTimer, clearTimer }: WakeKeeperDeps): WakeKeeper {
  let active = false;
  let lastMoveAt = 0;
  let sentinel: WakeSentinel | null = null;
  let asking = false;
  /** 返事を 待っている間に、画面を はなれて また もどった */
  let askAgain = false;
  let askedAt = -Infinity;
  let idleTimer: number | null = null;

  const idle = () => now() - lastMoveAt >= WAKE_IDLE_MS;

  const drop = () => {
    const held = sentinel;
    sentinel = null;
    if (held && !held.released) void held.release().catch(() => {});
  };

  /** 10分の 見はり。動くたびに かけなおさず、時間が 来たときに 最後の 動きから 数えなおす */
  const watchIdle = () => {
    if (idleTimer !== null) return;
    idleTimer = setTimer(
      () => {
        idleTimer = null;
        if (!active) return;
        if (idle()) drop();
        else watchIdle();
      },
      Math.max(0, lastMoveAt + WAKE_IDLE_MS - now()),
    );
  };

  const ask = async () => {
    if (asking) askAgain = true;
    if (!request || asking || (sentinel && !sentinel.released)) return;
    asking = true;
    askedAt = now();
    try {
      const got = await request();
      // 待っている間に 画面を はなれた・動きが なくなったときは すぐ 返す
      if (active && !idle()) sentinel = got;
      else void got.release().catch(() => {});
    } catch {
      // ことわられた（電池の節約中 など）。何も 出さずに つづける
    } finally {
      asking = false;
    }
    const again = askAgain;
    askAgain = false;
    if (again && active && !sentinel) void ask();
  };

  return {
    setActive(next) {
      if (next === active) return;
      active = next;
      if (active) {
        lastMoveAt = now();
        watchIdle();
        void ask();
        return;
      }
      if (idleTimer !== null) clearTimer(idleTimer);
      idleTimer = null;
      drop();
    },
    touch() {
      if (!active) return;
      lastMoveAt = now();
      watchIdle();
      if (now() - askedAt >= WAKE_RETRY_MS) void ask();
    },
  };
}
