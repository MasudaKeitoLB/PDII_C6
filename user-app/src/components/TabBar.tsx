import tabAdventure from '../assets/icon/tab-adventure.svg';
import tabMe from '../assets/icon/tab-me.svg';
import tabRecords from '../assets/icon/tab-records.svg';
import tabTogether from '../assets/icon/tab-together.svg';
import tabTreasure from '../assets/icon/tab-treasure.svg';
import { useAppState } from '../flow/AppState';
import type { RouteId, TabId } from '../flow/routes';
import { useNews } from '../flow/useNews';
import { NewsMark } from './NewsMark';
import styles from './TabBar.module.css';

const TABS: { id: TabId; label: string; icon: string; route: RouteId }[] = [
  { id: 'adventure', label: '冒険', icon: tabAdventure, route: 'home' },
  { id: 'treasure', label: 'たから', icon: tabTreasure, route: 'treasure' },
  { id: 'together', label: 'みんな', icon: tabTogether, route: 'together' },
  { id: 'records', label: '記録', icon: tabRecords, route: 'records' },
  { id: 'me', label: 'わたし', icon: tabMe, route: 'me' },
];

/** 下のタブ。名前は ふだんの言葉（ホーム→冒険／ガチャ→たから／クエスト→みんな／ヘルス→記録／マイページ→わたし） */
export function TabBar({ active }: { active: TabId }) {
  const { navigate } = useAppState();
  const news: Partial<Record<TabId, boolean>> = { ...useNews() };
  return (
    <nav className={styles.bar} aria-label="画面のきりかえ">
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className={`${styles.tab} ${tab.id === active ? styles.active : ''}`}
          aria-current={tab.id === active ? 'page' : undefined}
          aria-describedby={news[tab.id] ? 'tab-news' : undefined}
          onClick={() => navigate(tab.route)}
        >
          <span className={styles.icon}>
            <NewsMark show={news[tab.id] === true}>
              <img src={tab.icon} alt="" />
            </NewsMark>
          </span>
          <span className={styles.label}>{tab.label}</span>
        </button>
      ))}
      <span id="tab-news" hidden>
        もらえるものが あります
      </span>
    </nav>
  );
}
