// サーバー（Supabase）の接続の値を 確かめる（N-12）。
//
// 値は ビルドのときに .env.local から入る（VITE_SUPABASE_URL と VITE_SUPABASE_PUBLISHABLE_KEY）。
// ブラウザに置いてよいのは publishable key（sb_publishable_…）か、古い形の anon key だけ。secret key・service_role は 断る。
// 値が すべて空のときは 今までどおり ブラウザの中だけで 動く（デモ・動作テストを守る）。
// ブラウザにも React にも 頼らないので、node --test で そのまま確かめられる。

export type ServerConfig =
  | { status: 'off' }
  | { status: 'on'; url: string; headers: Record<string, string> }
  | { status: 'invalid'; reason: string };

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 古い形のキー（JWT）の role を 読む。読めなければ null */
function jwtRole(key: string): string | null {
  const parts = key.split('.');
  if (parts.length !== 3) return null;
  try {
    const body = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof atob === 'function' ? atob(body.padEnd(Math.ceil(body.length / 4) * 4, '=')) : Buffer.from(body, 'base64').toString('utf8');
    const role = (JSON.parse(json) as { role?: unknown }).role;
    return typeof role === 'string' ? role : null;
  } catch {
    return null;
  }
}

export function parseServerConfig(env: Record<string, unknown> | undefined): ServerConfig {
  const e = env ?? {};
  const rawUrl = text(e.VITE_SUPABASE_URL);
  const publishable = text(e.VITE_SUPABASE_PUBLISHABLE_KEY);
  const anon = text(e.VITE_SUPABASE_ANON_KEY);
  if (!rawUrl && !publishable && !anon) return { status: 'off' };
  if (!rawUrl) return { status: 'invalid', reason: 'url-missing' };
  const key = publishable || anon;
  if (!key) return { status: 'invalid', reason: 'key-missing' };
  if (/^sb_secret_/.test(key) || jwtRole(key) === 'service_role') return { status: 'invalid', reason: 'secret-key' };

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { status: 'invalid', reason: 'url-broken' };
  }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && local)) return { status: 'invalid', reason: 'url-not-https' };

  const headers: Record<string, string> = { apikey: key };
  // publishable key は JWT ではないので Authorization には つけない。古い形（anon key）のときだけ つける
  if (!publishable) headers.Authorization = `Bearer ${key}`;
  return { status: 'on', url: parsed.origin, headers };
}

/** いまのビルドの 接続の値（node では import.meta.env が無いので off になる） */
export const serverConfig: ServerConfig = parseServerConfig(import.meta.env as Record<string, unknown> | undefined);
