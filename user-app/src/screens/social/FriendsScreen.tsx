import { Heading, Lead, Screen } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';

/** G-03 ともだち（S-03）。中身は これから 作る */
export function FriendsScreen() {
  const { navigate } = useAppState();
  return (
    <Screen title="ともだち" onBack={() => navigate('together')}>
      <Heading>ともだち</Heading>
      <Lead>じゅんび中です</Lead>
    </Screen>
  );
}
