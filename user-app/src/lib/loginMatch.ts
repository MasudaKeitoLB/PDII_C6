// ログインの 照合で 使う 小さな関数（store.ts から 呼ぶ。react を 読まないので node --test で ためせる）

/**
 * 合言葉の文字が 合うか（監査 C-01）。
 * - 文字を 決めた人：同じ文字のときだけ 合う（文字なしでは 入れない）
 * - 文字を 決めていない人：名前と誕生日だけで 入る（画面では いつも 文字を 聞くので、どの文字でも 通す）
 * 前は「入れた文字が null なら 通す」も あったので、文字を 決めた人にも 文字なしで 入れてしまっていた。
 * サーバー（public.hoho_login_user）は はじめから この くらべかたに なっている。
 */
export function sameLetter(saved: string | null | undefined, input: string | null | undefined): boolean {
  // 古い保存で 文字が 入っていない（undefined）ときは「決めていない」と おなじに あつかう
  return (saved ?? null) === null || saved === input;
}
