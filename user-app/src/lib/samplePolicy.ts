// サンプルの利用者（架空の12人）を 使ってよいかの 決まり（L-02）。
// 公開用のビルドで サーバーに つながるときだけ 使わない。開発・動作テスト・デモ・サーバーなし では 今までどおり 使う。

import { serverConfig, type ServerConfig } from './serverConfig.ts';
import type { AppUser } from './types.ts';

export function samplesAllowed(mode: string | undefined, server: ServerConfig['status']): boolean {
  return !(mode === 'production' && server === 'on');
}

/** いまのビルドで サンプルを 使うか（node では import.meta.env が無いので 使う） */
export const SAMPLES_ENABLED = samplesAllowed((import.meta.env as { MODE?: string } | undefined)?.MODE, serverConfig.status);

/** 前の版が 端末に 残した サンプルを 除く。サンプルの人で 入っていたら ログアウトした 形にする */
export function withoutSamples<T extends { users: AppUser[]; sessionUserId: string | null; sampleDay: string | null }>(s: T): T {
  const users = s.users.filter((u) => !u.sample);
  return { ...s, users, sessionUserId: users.some((u) => u.id === s.sessionUserId) ? s.sessionUserId : null, sampleDay: null };
}
