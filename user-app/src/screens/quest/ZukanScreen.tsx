import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** T-04 図鑑（S-16）。中身は これから 作る */
export function ZukanScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="図鑑" onBack={() => navigate('treasure')}>
      <Heading>図鑑</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
