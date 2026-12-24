import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** G-02 季節の おだい（S-02）。中身は これから 作る */
export function QuestsScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="季節の おだい" onBack={() => navigate('together')}>
      <Heading>季節の おだい</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
