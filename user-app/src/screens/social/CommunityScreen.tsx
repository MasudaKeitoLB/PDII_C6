import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** G-04 いっしょに 歩く会（S-04）。中身は これから 作る */
export function CommunityScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="いっしょに 歩く会" onBack={() => navigate('together')}>
      <Heading>いっしょに 歩く会</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
