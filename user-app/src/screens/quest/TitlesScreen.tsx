import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** R-04 称号（S-17）。中身は これから 作る */
export function TitlesScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="称号" onBack={() => navigate('records')}>
      <Heading>称号</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
