import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** H-05 使い方（S-01）。中身は これから 作る */
export function TutorialScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="使い方" onBack={() => navigate('home')}>
      <Heading>使い方</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
