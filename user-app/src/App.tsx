import { useEffect, useRef } from 'react';
import { DemoPanel, DEMO_PANEL_RESERVE } from './demo/DemoPanel';
import { DeviceFrame, PcFrame } from './demo/DeviceFrame';
import { useAppState } from './flow/AppState';
import { routeInfo, type RouteId } from './flow/routes';
import { usePreferences } from './flow/usePreferences';
import { DEMO_BUILD, useWideLayout } from './flow/useWideLayout';
import { getLastTextSize, setLastTextSize } from './lib/lastTextSize';
import { armAudio } from './lib/sound';
import { AdminListScreen } from './screens/admin/AdminListScreen';
import { AdminLoginScreen } from './screens/admin/AdminLoginScreen';
import { AdminPcListScreen } from './screens/admin/AdminPcListScreen';
import { AdminPcLoginScreen } from './screens/admin/AdminPcLoginScreen';
import { AdminPcUserScreen } from './screens/admin/AdminPcUserScreen';
import { AdminUserScreen } from './screens/admin/AdminUserScreen';
import { AdventureResultScreen } from './screens/app/AdventureResultScreen';
import { GoalEditScreen } from './screens/app/GoalEditScreen';
import { HomeScreen } from './screens/app/HomeScreen';
import { LevelUpScreen } from './screens/app/LevelUpScreen';
import { MeScreen } from './screens/app/MeScreen';
import { ProfileNumberEditScreen, ProfileScreen, ProfileTextEditScreen } from './screens/app/ProfileScreens';
import { RecordsScreen } from './screens/app/RecordsScreen';
import { ShareTargetsScreen } from './screens/app/ShareTargetsScreen';
import { TextSizeScreen } from './screens/app/TextSizeScreen';
import { WalkingLock } from './screens/app/WalkingLock';
import { StepCheckScreen } from './screens/check/StepCheckScreen';
import { LoginBirthdayScreen } from './screens/login/LoginBirthdayScreen';
import { LoginLetterScreen } from './screens/login/LoginLetterScreen';
import { LoginNameScreen } from './screens/login/LoginNameScreen';
import { AdminPcContentsScreen } from './screens/content/AdminPcContentsScreen';
import { AdminPcWalkTestScreen } from './screens/content/AdminPcWalkTestScreen';
import { CouponsScreen } from './screens/content/CouponsScreen';
import { NoticesScreen } from './screens/content/NoticesScreen';
import { UserFeed } from './screens/content/UserFeed';
import { WalkTestScreen } from './screens/content/WalkTestScreen';
import { DressScreen } from './screens/play/DressScreen';
import { GachaScreen } from './screens/play/GachaScreen';
import { StampsScreen } from './screens/play/StampsScreen';
import { TreasureScreen } from './screens/play/TreasureScreen';
import { QuestsScreen } from './screens/quest/QuestsScreen';
import { TitlesScreen } from './screens/quest/TitlesScreen';
import { TutorialScreen } from './screens/quest/TutorialScreen';
import { ZukanScreen } from './screens/quest/ZukanScreen';
import { CommunityScreen } from './screens/social/CommunityScreen';
import { FriendsScreen } from './screens/social/FriendsScreen';
import { ThanksScreen } from './screens/social/ThanksScreen';
import { TogetherScreen } from './screens/social/TogetherScreen';
import { BirthdayScreen } from './screens/register/BirthdayScreen';
import { HeightScreen, WeightScreen } from './screens/register/BodyScreens';
import { GenderScreen } from './screens/register/GenderScreen';
import { GoalScreen } from './screens/register/GoalScreen';
import { LetterScreen } from './screens/register/LetterScreen';
import { NameScreen } from './screens/register/NameScreen';
import { NicknameScreen } from './screens/register/NicknameScreen';
import { PermissionScreen } from './screens/register/PermissionScreen';
import { ReadyScreen } from './screens/register/ReadyScreen';
import { ShareScreen } from './screens/register/ShareScreen';
import { StartScreen } from './screens/register/StartScreen';
import styles from './App.module.css';

/** スマホで開いたときに 画面の上下（ブラウザの余白）に見える色 */
const EDGE_COLOR: Partial<Record<RouteId, string>> = {
  start: 'var(--color-sky)',
  'register-ready': 'var(--color-sky)',
  home: 'var(--color-sky)',
  'register-permission': 'var(--color-kinari)',
  'level-up': 'var(--color-navy)',
  'admin-login': 'var(--color-navy)',
  'admin-list': 'var(--color-navy)',
  'admin-user': 'var(--color-navy)',
};

/** 紺の画面では ステータスバー・ホームバーを 白にする（Figma の H-02・H-04・AM-01〜03） */
const LIGHT_STATUS = new Set<RouteId>(['level-up', 'admin-login', 'admin-list', 'admin-user']);
const LIGHT_INDICATOR = new Set<RouteId>(['level-up']);

const OPERATOR_AWAY = new Set<RouteId>(['admin-list', 'admin-user', 'admin-pc-list', 'admin-pc-user', 'admin-pc-walktest']);
function ToContents() {
  useEffect(() => window.location.replace('#admin-pc-contents'), []);
  return null;
}

function CurrentScreen() {
  const { route, user, admin, useLoginLetter } = useAppState();
  const group = routeInfo(route).group;

  // ログインが必要な画面：利用者アプリは はじめの画面、管理者画面は ログインの画面を出す
  if (group === 'app' && !user) return <StartScreen />;
  if (group === 'admin' && !admin) return <AdminLoginScreen />;
  if (group === 'admin-pc' && !admin) return <AdminPcLoginScreen />;
  // 運営者（S-14）は 利用者の 記録を 見られない。一覧・測定結果の かわりに 登録の 画面へ
  if (admin?.role === 'operator' && OPERATOR_AWAY.has(route)) return <ToContents />;

  switch (route) {
    case 'start':
      return <StartScreen />;
    case 'register-name':
      return <NameScreen />;
    case 'register-birthday':
      return <BirthdayScreen />;
    case 'register-letter':
      return useLoginLetter ? <LetterScreen /> : <NicknameScreen />;
    case 'register-nickname':
      return <NicknameScreen />;
    case 'register-gender':
      return <GenderScreen />;
    case 'register-height':
      return <HeightScreen />;
    case 'register-weight':
      return <WeightScreen />;
    case 'register-goal':
      return <GoalScreen />;
    case 'register-share':
      return <ShareScreen />;
    case 'register-permission':
      return <PermissionScreen />;
    case 'register-ready':
      return <ReadyScreen />;
    case 'login-name':
      return <LoginNameScreen />;
    case 'login-birthday':
      return <LoginBirthdayScreen />;
    case 'login-letter':
      return useLoginLetter ? <LoginLetterScreen /> : <LoginBirthdayScreen />;
    case 'home':
      return <HomeScreen />;
    case 'adventure-result':
      return <AdventureResultScreen />;
    case 'level-up':
      return <LevelUpScreen />;
    case 'records':
      return <RecordsScreen period="week" />;
    case 'records-month':
      return <RecordsScreen period="month" />;
    case 'me':
      return <MeScreen />;
    case 'me-text-size':
      return <TextSizeScreen />;
    case 'me-share':
      return <ShareTargetsScreen />;
    case 'me-share-stop':
      return <ShareTargetsScreen confirm="careManager" />;
    case 'me-goal':
      return <GoalEditScreen />;
    case 'me-profile':
      return <ProfileScreen />;
    case 'me-profile-name':
      return <ProfileTextEditScreen field="name" />;
    case 'me-profile-nickname':
      return <ProfileTextEditScreen field="nickname" />;
    case 'me-profile-height':
      return <ProfileNumberEditScreen field="heightCm" />;
    case 'me-profile-weight':
      return <ProfileNumberEditScreen field="weightKg" />;
    case 'treasure':
      return <TreasureScreen />;
    case 'treasure-gacha':
      return <GachaScreen />;
    case 'treasure-dress':
      return <DressScreen />;
    case 'treasure-zukan':
      return <ZukanScreen />;
    case 'treasure-coupons':
      return <CouponsScreen />;
    case 'together':
      return <TogetherScreen />;
    case 'together-quests':
      return <QuestsScreen />;
    case 'together-friends':
      return <FriendsScreen />;
    case 'together-community':
      return <CommunityScreen />;
    case 'together-thanks':
      return <ThanksScreen />;
    case 'records-stamps':
      return <StampsScreen />;
    case 'records-titles':
      return <TitlesScreen />;
    case 'records-walktest':
      return <WalkTestScreen />;
    case 'me-notices':
      return <NoticesScreen />;
    case 'tutorial':
      return <TutorialScreen />;
    case 'admin-login':
      return <AdminLoginScreen />;
    case 'admin-list':
      return <AdminListScreen account={admin!} />;
    case 'admin-user':
      return <AdminUserScreen />;
    case 'admin-pc-login':
      return <AdminPcLoginScreen />;
    case 'admin-pc-list':
      return <AdminPcListScreen account={admin!} />;
    case 'admin-pc-user':
      return <AdminPcUserScreen />;
    case 'admin-pc-contents':
      return <AdminPcContentsScreen account={admin!} />;
    case 'admin-pc-walktest':
      return <AdminPcWalkTestScreen account={admin!} />;
    case 'check-steps':
      return <StepCheckScreen />;
  }
}

/** 画面と、歩いている間だけ重ねる 歩きスマホ防止（H-02） */
function ScreenStack({ locked }: { locked: boolean }) {
  const { route, admin, user } = useAppState();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // 歩いている間は うしろの画面を 押せない・読み上げない
    const el = ref.current;
    if (!el) return;
    if (locked) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }, [locked]);

  return (
    <>
      <div ref={ref} className={styles.stack}>
        {/* 管理者のアカウントが かわったときは 一覧のデータを取りなおすため 作りなおす */}
        <CurrentScreen key={`${route}|${admin?.id ?? ''}`} />
      </div>
      {locked && <WalkingLock />}
      {user && <UserFeed key={user.id} />}
    </>
  );
}

/**
 * 確認パネル（デモ用のボタン・管理者画面へのリンク）は 開発・動作テスト・デモのときだけ出す。
 * 公開用のビルド（vite build の production）では 出さない（だれでも 開いて 使うため）
 */
const SHOW_DEMO_PANEL = DEMO_BUILD;

export function App() {
  const { route, user, walk } = useAppState();
  const wide = useWideLayout();
  const info = routeInfo(route);
  const pc = info.group === 'admin-pc';
  const locked = info.group === 'app' && user !== null && walk !== 'idle';
  const textSize = user?.textSize;

  useEffect(() => {
    document.title = `${info.name}｜歩歩〜HoHo〜`;
  }, [info.name]);

  // 音は 画面を はじめて さわった あとに 準備する（iPhone の 決まり）
  useEffect(() => armAudio(), []);

  // 「動きを へらす」が 入のときは 動く 演出を 止める（global.css）
  const { reduceMotion } = usePreferences();
  useEffect(() => {
    if (reduceMotion) document.documentElement.dataset.motion = 'reduce';
    else delete document.documentElement.dataset.motion;
  }, [reduceMotion]);

  useEffect(() => {
    // 文字の大きさ（M-02）は 利用者の画面だけに使う（管理者・チーム用の画面は ふつう）。
    // ログインしていない間は、この端末で さいごに 使った 大きさにする
    if (textSize) setLastTextSize(textSize);
    const forUser = info.group === 'app' || info.group === 'register' || info.group === 'login';
    const size = forUser ? (textSize ?? getLastTextSize()) : 'normal';
    if (size === 'normal') delete document.documentElement.dataset.textSize;
    else document.documentElement.dataset.textSize = size;
  }, [info.group, textSize]);

  useEffect(() => {
    const edge = locked ? 'var(--color-navy)' : (EDGE_COLOR[route] ?? 'var(--color-white)');
    document.documentElement.style.setProperty('--page-bg', wide ? 'var(--color-desk)' : edge);
  }, [route, wide, locked]);

  // 公開用では、タブレットや パソコンでも デモの スマホの枠（にせの 時計つき）を 使わず、まん中に そのまま 出す（M-06）
  if (!wide || !DEMO_BUILD) {
    return (
      <main className={pc ? styles.pcPage : wide ? `${styles.phone} ${styles.tablet}` : styles.phone} data-screen={pc ? undefined : 'phone'}>
        <ScreenStack locked={locked} />
      </main>
    );
  }

  return (
    <div className={styles.desk}>
      {SHOW_DEMO_PANEL && <DemoPanel />}
      <main className={styles.deskMain}>
        {pc ? (
          <PcFrame reserve={SHOW_DEMO_PANEL ? DEMO_PANEL_RESERVE : 32}>
            <ScreenStack locked={false} />
          </PcFrame>
        ) : (
          <DeviceFrame
            statusTone={locked || LIGHT_STATUS.has(route) ? 'light' : 'dark'}
            indicatorTone={locked || LIGHT_INDICATOR.has(route) ? 'light' : 'dark'}
          >
            <ScreenStack locked={locked} />
          </DeviceFrame>
        )}
      </main>
    </div>
  );
}
