import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** G-01 みんな。中身は これから 作る */
export function TogetherScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="みんな" onBack={() => navigate('home')} tab="together">
      <Heading>みんな</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
