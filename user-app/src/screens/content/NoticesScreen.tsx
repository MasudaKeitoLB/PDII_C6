import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** M-07 お知らせの 設定（S-12）。中身は これから 作る */
export function NoticesScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="お知らせの 設定" onBack={() => navigate('me')}>
      <Heading>お知らせの 設定</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
