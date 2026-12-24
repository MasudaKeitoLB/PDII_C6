import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** R-05 歩く力の 記録（S-13）。中身は これから 作る */
export function WalkTestScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="歩く力の 記録" onBack={() => navigate('records')}>
      <Heading>歩く力の 記録</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
