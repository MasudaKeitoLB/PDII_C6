import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** T-03 着がえ（S-09）。中身は これから 作る */
export function DressScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="着がえ" onBack={() => navigate('treasure')}>
      <Heading>着がえ</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
