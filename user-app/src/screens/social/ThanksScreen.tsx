import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** G-05 ありがとう（S-05）。中身は これから 作る */
export function ThanksScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="ありがとう" onBack={() => navigate('together')}>
      <Heading>ありがとう</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
