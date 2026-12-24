import type { ReactNode } from 'react';
import { Chevron } from '../../components/Chevron';
import pressable from '../../components/pressable.module.css';
import { Heading } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';
import type { RouteId } from '../../flow/routes';
import { useSocial } from '../../flow/useSocial';
import { clubNameText } from '../../lib/socialRules';
import { newTemari, unseenThanks } from '../../lib/socialSeen';
import { playSound } from '../../lib/sound';
import { SocialScreen } from './SocialBits';
import s from './social.module.css';

/** 入口 1つ：しるし・名前・いまの ようす。知らせることが あるときは 印と 文で 出す（色だけに たよらない） */
function Entry({ mark, tone, label, text, news, route }: { mark: string; tone: string; label: string; text: string; news?: string; route: RouteId }) {
  const { navigate } = useAppState();
  return (
    <button
      type="button"
      className={`${pressable.pressable} ${pressable.shallow} ${s.entry}`}
      onClick={() => {
        navigate(route);
        playSound('tap');
      }}
    >
      <span className={`${s.entryMark} ${tone}`} aria-hidden="true">
        {mark}
      </span>
      <span className={s.entryText}>
        <span className={s.entryLabel}>{label}</span>
        {news ? <span className={s.entryNews}>{news}</span> : <span className={s.entrySub}>{text}</span>}
      </span>
      <Chevron className={s.personArrow} />
    </button>
  );
}

/** G-01 みんな：ともだち・いっしょに歩く会・ありがとう・季節の おだい への 入口。つながらないときも 入口は 出す */
export function TogetherScreen() {
  const { navigate } = useAppState();
  const view = useSocial();
  const { home, seen } = view;
  const usable = view.phase === 'ready' || view.phase === 'offline';
  const now = usable ? home : null;
  const fresh = now ? unseenThanks(seen, now.thanks).length : 0;
  const entries: ReactNode[] = [
    <Entry
      key="friends"
      mark="友"
      tone={s.toneGreen}
      label="ともだち"
      text={now && now.friends.length > 0 ? `${now.friends.length}人` : '番号を 教え合って つながる'}
      news={now && now.incoming.length > 0 ? `申しこみが ${now.incoming.length}件` : undefined}
      route="together-friends"
    />,
    <Entry
      key="club"
      mark="歩"
      tone={s.toneGold}
      label="いっしょに 歩く会"
      text={now?.club ? `${clubNameText(now.club.name)}・${now.club.people}人` : 'みんなで てまりを 作る'}
      news={now && newTemari(seen, now.club) > 0 ? 'てまりが できました' : undefined}
      route="together-community"
    />,
    <Entry
      key="thanks"
      mark="礼"
      tone={s.toneRed}
      label="ありがとう"
      text="ことばを 送る・見る"
      news={fresh > 0 ? `あたらしく ${fresh}つ` : undefined}
      route="together-thanks"
    />,
    <Entry key="quests" mark="季" tone={s.toneNavy} label="季節の おだい" text="いまの おだいを 見る" route="together-quests" />,
  ];
  return (
    <SocialScreen view={view} title="みんな" onBack={() => navigate('home')} tab="together">
      <Heading>みんな</Heading>
      <div className={s.entries}>{entries}</div>
    </SocialScreen>
  );
}
