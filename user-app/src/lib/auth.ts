// 利用者の登録とログイン（M-01, M-02）。中身は lib/store.ts（試作のサーバー）にある。

export { normalizeName } from './names.ts';
export { loginAppUser as login, logoutAppUser as logout, registerAppUser as registerUser } from './store.ts';
