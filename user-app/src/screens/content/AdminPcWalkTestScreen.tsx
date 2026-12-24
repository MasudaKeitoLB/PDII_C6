import type { AdminAccount } from '../../lib/types';

/** AP-05 歩く力の 記録の 入力（S-13）。中身は これから 作る */
export function AdminPcWalkTestScreen({ account }: { account: AdminAccount }) {
  return <p>歩く力の 記録の 入力：じゅんび中です。{account.name} さん</p>;
}
