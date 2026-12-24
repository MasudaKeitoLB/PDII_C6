import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** T-05 お店の 特典（S-11）。中身は これから 作る */
export function CouponsScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="お店の 特典" onBack={() => navigate('treasure')}>
      <Heading>お店の 特典</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
