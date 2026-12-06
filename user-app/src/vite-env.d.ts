/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** サーバー（Supabase）の URL。空なら ブラウザの中だけで 動く */
  readonly VITE_SUPABASE_URL?: string;
  /** 公開してよいキー（sb_publishable_…）。secret key は 入れない */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** 古い形のキー（anon key）。ふつうは 使わない */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
