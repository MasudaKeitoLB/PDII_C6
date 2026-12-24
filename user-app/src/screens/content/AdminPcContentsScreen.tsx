import type { AdminAccount } from '../../lib/types';

/** AP-04 お知らせ・特典の 登録（S-14）。中身は これから 作る */
export function AdminPcContentsScreen({ account }: { account: AdminAccount }) {
  return <p>お知らせ・特典の 登録：じゅんび中です。{account.name} さん</p>;
}
