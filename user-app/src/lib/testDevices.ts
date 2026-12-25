// テストの 道具：いくつもの 端末と タブを 1つの node の中で、本物の store.ts・sync.ts のまま 動かす（アプリからは 読みこまない）。
//
// - 端末（Device）は 保存（localStorage）と 時計の ずれを 持つ。タブ（Tab）は store・syncQueue・sync を 1つずつ 別に 読みこむ
// - 保存は 本物の ブラウザと 同じで、自分の 書きこみは すぐ 見え、ほかのタブの 書きこみは おくれて 届く
// - 通信は たまり、settle で 届く。world.network で「届かない・返事が 消える・2回 届く・おくれる」を えらべる

import { registerHooks, type LoadFnOutput, type ResolveFnOutput } from 'node:module';

type Fn = (...args: any[]) => unknown;
export type Args = Record<string, any>;

const envs: Record<string, object> = {};
Object.assign(globalThis, { hohoTabs: envs });
const NAMES = 'window, document, navigator, fetch, Date, setTimeout, clearTimeout';

// ?tab=… を つけて 読みこんだ ものは、そこから 読みこむ ものも 同じタブの 別の 1つに する。はじめに そのタブの window などを 入れる
registerHooks({
  resolve(specifier, context, next) {
    const found = next(specifier, context) as ResolveFnOutput;
    const tab = context.parentURL?.startsWith('file:') ? new URL(context.parentURL).searchParams.get('tab') : null;
    if (!tab || !found.url.includes('/src/')) return found;
    const url = new URL(found.url);
    url.searchParams.set('tab', tab);
    return { ...found, url: url.href };
  },
  load(url, context, next) {
    const found = next(url, context) as LoadFnOutput;
    const tab = url.startsWith('file:') ? new URL(url).searchParams.get('tab') : null;
    if (!tab) return found;
    const source = typeof found.source === 'string' ? found.source : Buffer.from(found.source as Uint8Array).toString('utf8');
    return { ...found, source: `const { ${NAMES} } = globalThis.hohoTabs[${JSON.stringify(tab)}];${source}` };
  },
});

/** たまっている Promise の つづきを ぜんぶ 動かす */
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function eventTarget() {
  const listeners: [string, Fn][] = [];
  return {
    addEventListener: (type: string, fn: Fn) => void listeners.push([type, fn]),
    removeEventListener: () => {},
    emit: (type: string, more: object = {}) => listeners.filter(([t]) => t === type).forEach(([, fn]) => fn({ type, ...more })),
  };
}

interface Write {
  from: Tab;
  key: string;
  value: string | null;
}

interface Timer {
  id: number;
  tab: Tab;
  at: number;
  every: number | null;
  fn: Fn;
}

/** サーバーに 送っている とちゅうの 1件 */
export interface Flight {
  tab: Tab;
  name: string;
  args: Args;
  resolve: (reply: unknown) => void;
  reject: (e: Error) => void;
}

export type Fate = 'ok' | 'lost' | 'noreply' | 'twice' | 'late';

export interface TestServer {
  /** 知らない 名前の 関数なら undefined（404 に なる） */
  rpc(name: string, args: Args): unknown;
}

export class World {
  now = Date.UTC(2026, 11, 25, 1, 0);
  server: TestServer;
  /** その 1件が どうなるか。はじめは ぜんぶ 届く */
  network: (flight: Flight) => Fate = () => 'ok';
  /** 保存の 届く順番などを えらぶ（0 以上 n より 小さい 整数）。はじめは いつも 先頭 */
  pick: (n: number) => number = () => 0;
  flights: Flight[] = [];
  timers: Timer[] = [];
  /** サーバーが 受けた 呼び出しの 名前 */
  calls: string[] = [];
  private count = 0;

  constructor(server: TestServer) {
    this.server = server;
  }

  nextId(): number {
    return ++this.count;
  }

  /** 通信と 保存の 知らせを、なくなるまで 届ける（late は のこす） */
  async settle(devices: Device[]): Promise<void> {
    const late: Flight[] = [];
    for (;;) {
      await tick();
      const moved = devices.map((d) => d.settleStorage()).some(Boolean);
      const flight = this.flights.length > 0 ? this.flights.splice(this.pick(this.flights.length), 1)[0] : null;
      if (!flight && !moved) break;
      if (!flight) continue;
      const fate = this.network(flight);
      if (fate === 'late') late.push(flight);
      else await this.land(flight, fate);
    }
    this.flights.push(...late);
  }

  private async land({ tab, name, args, resolve, reject }: Flight, fate: Fate): Promise<void> {
    let reply: unknown;
    if (fate !== 'lost') {
      this.calls.push(name);
      reply = await this.server.rpc(name, structuredClone(args));
      if (fate === 'twice') reply = await this.server.rpc(name, structuredClone(args));
    }
    if (tab.closed) return;
    if (fate === 'lost' || fate === 'noreply') reject(new TypeError('Failed to fetch'));
    else resolve(reply === undefined ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 200, json: async () => structuredClone(reply) });
  }

  /** 時間を すすめる。とちゅうの 予定（10秒後に 送る・60秒ごと など）も 動かす */
  async advance(ms: number, devices: Device[]): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      await this.settle(devices);
      const next = this.timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!next) break;
      this.now = Math.max(this.now, next.at);
      if (next.every === null) this.timers = this.timers.filter((t) => t !== next);
      else next.at = this.now + next.every;
      next.fn();
    }
    this.now = end;
  }
}

/** 1台の 端末（ブラウザ） */
export class Device {
  world: World;
  saved = new Map<string, string>();
  tabs: Tab[] = [];
  /** 端末の時計が 進んでいる ミリ秒（マイナスは おくれ） */
  skew = 0;
  /** 保存が いっぱい・止められている */
  storageBroken = false;

  constructor(world: World) {
    this.world = world;
  }

  async open(options: { sync?: boolean; online?: boolean } = {}): Promise<Tab> {
    const tab = new Tab(this);
    await tab.load(options.online ?? true);
    this.tabs.push(tab);
    if (options.sync ?? true) tab.sync.startSync();
    return tab;
  }

  /** ほかのタブへの 知らせを ぜんぶ 届ける。なにか 届いたら true */
  settleStorage(): boolean {
    let moved = false;
    for (;;) {
      const ready = this.tabs.filter((t) => t.writing.length > 0 || t.arriving.length > 0);
      if (ready.length === 0) return moved;
      moved = true;
      const tab = ready[this.world.pick(ready.length)];
      if (tab.writing.length > 0 && (tab.arriving.length === 0 || this.world.pick(2) === 0)) this.accept(tab);
      else tab.receive();
    }
  }

  /** タブの 書きこみを 1つ 保存し、ぜんぶの タブに 知らせる。最後に 届いた ものが 残る */
  accept(tab: Tab): void {
    const write = tab.writing.shift()!;
    if (write.value === null) this.saved.delete(write.key);
    else this.saved.set(write.key, write.value);
    for (const t of this.tabs) t.arriving.push(write);
  }
}

export class Tab {
  device: Device;
  store!: typeof import('./store.ts');
  queue!: typeof import('./syncQueue.ts');
  sync!: typeof import('./sync.ts');
  storage!: typeof import('./storage.ts');
  closed = false;
  writing: Write[] = [];
  arriving: Write[] = [];
  window = eventTarget();
  document = { ...eventTarget(), visibilityState: 'visible' };
  private seen: Map<string, string>;

  constructor(device: Device) {
    this.device = device;
    this.seen = new Map(device.saved);
  }

  async load(online: boolean): Promise<void> {
    const { world } = this.device;
    const id = `t${world.nextId()}-${Math.random().toString(36).slice(2)}`;
    const device = this.device;
    const now = () => world.now + device.skew;
    const TabDate = class extends Date {
      constructor(...args: any[]) {
        if (args.length === 0) super(now());
        else super(...(args as [number]));
      }
      static now() {
        return now();
      }
    };
    const timer = (every: boolean) => (fn: Fn, ms = 0) => {
      const t: Timer = { id: world.nextId(), tab: this, at: world.now + ms, every: every ? ms : null, fn };
      world.timers.push(t);
      return t.id;
    };
    const clear = (timerId: number) => void (world.timers = world.timers.filter((t) => t.id !== timerId));
    const clock = { setTimeout: timer(false), clearTimeout: clear, setInterval: timer(true), clearInterval: clear };
    const localStorage = {
      getItem: (key: string) => this.seen.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (device.storageBroken) throw new Error('QuotaExceededError');
        this.write(key, String(value));
      },
      removeItem: (key: string) => this.write(key, null),
    };
    const fetch = (url: string, init: { body: string; signal: AbortSignal }) =>
      new Promise((resolve, reject) => {
        const flight = { tab: this, name: String(url).split('/rpc/')[1], args: JSON.parse(init.body) as Args, resolve, reject };
        init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        world.flights.push(flight);
      });
    envs[id] = { window: Object.assign(this.window, { localStorage }, clock), document: this.document, navigator: {}, fetch, Date: TabDate, ...clock };
    const load = (file: string) => import(new URL(`./${file}?tab=${id}`, import.meta.url).href);
    const { serverConfig } = await load('serverConfig.ts');
    if (online) Object.assign(serverConfig, { status: 'on', url: 'https://hoho.example.invalid', headers: {} });
    this.storage = await load('storage.ts');
    this.store = await load('store.ts');
    this.queue = await load('syncQueue.ts');
    this.sync = await load('sync.ts');
  }

  private write(key: string, value: string | null): void {
    if (value === null) this.seen.delete(key);
    else this.seen.set(key, value);
    this.writing.push({ from: this, key, value });
  }

  /** ほかのタブの 書きこみを 1つ 受けとる。自分の まだ 届いていない 書きこみが ある所は、そちらが あとに なるので かえない */
  receive(): void {
    const { from, key, value } = this.arriving.shift()!;
    if (from === this) return;
    const mine = [...this.writing, ...this.arriving].some((w) => w.from === this && w.key === key);
    if (!mine) {
      if (value === null) this.seen.delete(key);
      else this.seen.set(key, value);
    }
    this.window.emit('storage', { key, newValue: value });
  }

  /** 画面を かくす・もどす */
  setVisible(visible: boolean): void {
    this.document.visibilityState = visible ? 'visible' : 'hidden';
    this.document.emit('visibilitychange');
  }

  /** タブを 閉じる。もう 書いた分は のこり、とちゅうの 通信の 返事は 受けとれない */
  close(): void {
    while (this.writing.length > 0) this.device.accept(this);
    this.closed = true;
    this.device.tabs = this.device.tabs.filter((t) => t !== this);
    this.device.world.timers = this.device.world.timers.filter((t) => t.tab !== this);
  }
}
