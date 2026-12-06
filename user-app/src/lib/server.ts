// サーバー（Supabase）の RPC を 呼ぶ。fetch で /rest/v1/rpc/… を直接呼ぶ（ライブラリは足さない・設計の1章）。
// 返り値は「ok か、理由つきの 失敗」。通信できないときも 例外は 投げない。

import { serverConfig } from './serverConfig.ts';

export type RpcFailure = 'off' | 'offline' | 'timeout' | 'http';
export type RpcResult<T> = { ok: true; data: T } | { ok: false; reason: RpcFailure; status?: number };

export interface RpcOptions {
  /** 画面が隠れるときなど、ページが閉じても 送りきる（本文は 64KB まで） */
  keepalive?: boolean;
  timeoutMs?: number;
}

export async function callRpc<T = unknown>(name: string, args: Record<string, unknown>, options: RpcOptions = {}): Promise<RpcResult<T>> {
  if (serverConfig.status !== 'on') return { ok: false, reason: 'off' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, reason: 'offline' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  try {
    const res = await fetch(`${serverConfig.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { ...serverConfig.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: controller.signal,
      keepalive: options.keepalive,
    });
    if (!res.ok) return { ok: false, reason: 'http', status: res.status };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, reason: controller.signal.aborted ? 'timeout' : 'offline' };
  } finally {
    clearTimeout(timer);
  }
}
