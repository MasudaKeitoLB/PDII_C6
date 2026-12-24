import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** T-01 たから。中身は これから 作る */
export function TreasureScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="たから" onBack={() => navigate('home')} tab="treasure">
      <Heading>たから</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
