import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** T-02 ガチャ（S-07）。中身は これから 作る */
export function GachaScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="ガチャ" onBack={() => navigate('treasure')}>
      <Heading>ガチャ</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
