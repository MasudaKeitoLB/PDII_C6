import type { ReactNode } from 'react';
import communityIcon from '../../assets/icon/menu-community.svg';
import friendsIcon from '../../assets/icon/menu-friends.svg';
import questIcon from '../../assets/icon/menu-quest.svg';
import thanksIcon from '../../assets/icon/menu-thanks.svg';
import { Chevron } from '../../components/Chevron';
import { NewsMark } from '../../components/NewsMark';
import pressable from '../../components/pressable.module.css';
import { Heading } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';
import type { RouteId } from '../../flow/routes';
import { useNews } from '../../flow/useNews';
import { useSocial } from '../../flow/useSocial';
import { clubNameText } from '../../lib/socialRules';
import { newTemari, unseenThanks } from '../../lib/socialSeen';
import { playSound } from '../../lib/sound';
import { SocialScreen } from './SocialBits';
import s from './social.module.css';

/** 入口 1つ：アイコン・名前・いまの ようす。知らせることが あるときは 印と 文で 出す（色だけに たよらない） */
function Entry({ icon, label, text, news, route }: { icon: string; label: string; text: string; news?: string; route: RouteId }) {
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
      <NewsMark show={news !== undefined}>
        <span className={s.entryIcon}>
          <img src={icon} alt="" />
        </span>
      </NewsMark>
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
  /** 季節の おだいの ごほうびを 受け取れる（下のタブの しるしと 同じ） */
  const { together } = useNews();
  const { home, seen } = view;
  const usable = view.phase === 'ready' || view.phase === 'offline';
  const now = usable ? home : null;
  const fresh = now ? unseenThanks(seen, now.thanks).length : 0;
  const made = now ? newTemari(seen, now.club) : 0;
  const entries: ReactNode[] = [
    <Entry
      key="friends"
      icon={friendsIcon}
      label="ともだち"
      text={now && now.friends.length > 0 ? `${now.friends.length}人` : '番号を 教え合う'}
      news={now && now.incoming.length > 0 ? `申しこみが ${now.incoming.length}件` : undefined}
      route="together-friends"
    />,
    <Entry
      key="club"
      icon={communityIcon}
      label="いっしょに 歩く会"
      text={now?.club ? `${clubNameText(now.club.name)}・${now.club.people}人` : 'みんなで てまり作り'}
      news={made > 0 ? `てまり ${made}つ 完成` : undefined}
      route="together-community"
    />,
    <Entry
      key="thanks"
      icon={thanksIcon}
      label="ありがとう"
      text="ことばを 送る・見る"
      news={fresh > 0 ? `あたらしく ${fresh}つ` : undefined}
      route="together-thanks"
    />,
    <Entry
      key="quests"
      icon={questIcon}
      label="季節の おだい"
      text="いまの おだいを 見る"
      news={together ? 'ごほうび あり' : undefined}
      route="together-quests"
    />,
  ];
  return (
    <SocialScreen view={view} title="みんな" onBack={() => navigate('home')} tab="together">
      <Heading>みんな</Heading>
      <div className={s.entries}>{entries}</div>
    </SocialScreen>
  );
}
