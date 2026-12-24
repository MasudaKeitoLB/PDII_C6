import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** R-03 毎日の スタンプ（S-15）。中身は これから 作る */
export function StampsScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="毎日の スタンプ" onBack={() => navigate('records')}>
      <Heading>毎日の スタンプ</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
