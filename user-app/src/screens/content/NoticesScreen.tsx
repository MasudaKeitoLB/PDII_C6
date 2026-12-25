import { useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Heading, Screen } from '../../components/Screen';
import pressable from '../../components/pressable.module.css';
import { useAppState, useUser } from '../../flow/AppState';
import { formatDateTime } from '../../lib/dates';
import { askDeviceNotice, deviceNotice, markNoticesRead, NOTICE_KINDS, readNoticeEnv, setNoticePref, useNoticeLog, type DeviceNotice, type NoticeKind } from '../../lib/notices';
import { detectOs } from '../../lib/platform';
import { playOf } from '../../lib/play';
import { playSound } from '../../lib/sound';
import s from './content.module.css';

/**
 * M-07 お知らせの 設定（S-12）。はじめは すべて 切。1日 1回まで・朝8時〜夜7時。
 * スマホの 通知の ゆるしは、本人が「入」を 押したときに 理由を 見せてから 求める。使えなくても アプリの中の お知らせは 出る。
 */
export function NoticesScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const os = detectOs();
  const prefs = playOf(user).notices;
  const { list } = useNoticeLog(user.id);
  const [device, setDevice] = useState<DeviceNotice>(() => deviceNotice(readNoticeEnv(os)));
  const [asking, setAsking] = useState(false);
  const anyOn = NOTICE_KINDS.some(({ kind }) => prefs[kind]);

  useEffect(() => markNoticesRead(user.id), [user.id]);
  useEffect(() => {
    // スマホの 設定で かえて もどってきたら 見なおす
    const look = () => setDevice(deviceNotice(readNoticeEnv(os)));
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [os]);

  const toggle = (kind: NoticeKind) => {
    const on = !prefs[kind];
    setNoticePref(user.id, kind, on);
    playSound('tap');
    if (on && !anyOn && device === 'ask') setAsking(true);
  };
  const allow = () => {
    void askDeviceNotice(os).then((next) => {
      setDevice(next);
      setAsking(false);
    });
  };

  return (
    <Screen
      title="お知らせの 設定"
      onBack={() => navigate('me')}
      overlay={
        asking && (
          <Dialog label="スマホの お知らせの 説明" onClose={() => setAsking(false)}>
            <div className={s.confirm}>
              <p className={s.confirmTitle}>
                スマホにも
                <br />
                お知らせを 出しますか？
              </p>
              <p className={s.confirmText}>
                歩歩を 開いたまま ほかの 画面を 見ている ときに、スマホの お知らせで 伝えるためです。{'\n'}つぎに 出る 画面で「許可」を 押してください
              </p>
              <div className={s.confirmButtons}>
                <Button onClick={allow}>スマホにも 出す</Button>
                <Button variant="secondary" onClick={() => setAsking(false)}>
                  アプリの中だけに する
                </Button>
              </div>
            </div>
          </Dialog>
        )
      }
    >
      <Heading>お知らせの 設定</Heading>
      <p className={s.lead}>1日に 1回まで、朝8時から 夜7時の 間だけ 出します</p>
      <div className={s.toggles}>
        {NOTICE_KINDS.map(({ kind, label }) => (
          <button key={kind} type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.toggle}`} aria-pressed={prefs[kind]} onClick={() => toggle(kind)}>
            <span className={s.toggleLabel}>{label}</span>
            <span className={s.toggleState}>{prefs[kind] ? '入' : '切'}</span>
          </button>
        ))}
      </div>
      {anyOn && <DevicePanel device={device} android={os === 'android'} onAsk={() => setAsking(true)} />}
      {list.length > 0 && (
        <section className={s.section} aria-label="これまでの お知らせ">
          <h2 className={s.sectionTitle}>これまでの お知らせ</h2>
          <ul className={s.list}>
            {list.map((n) => (
              <li key={n.id} className={s.listItem}>
                <time dateTime={n.at}>{formatDateTime(new Date(n.at))}</time>
                {n.text}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Screen>
  );
}

/** どこに お知らせが 出るか。使えない わけは 1つずつ 分けて 書く */
function DevicePanel({ device, android, onAsk }: { device: DeviceNotice; android: boolean; onAsk: () => void }) {
  return (
    <section className={s.panel} aria-label="お知らせの 出る所" data-device-notice={device}>
      <h2 className={s.sectionTitle}>{device === 'granted' ? 'アプリの中と スマホに 出ます' : 'アプリの中に 出ます'}</h2>
      <p className={s.panelText}>ホームを 開くと、画面の 上に 出ます。{device === 'granted' && 'ほかの 画面を 見ている ときは、スマホの お知らせで 出ます。歩歩を とじている 間は 出ません'}</p>
      {device === 'ask' && (
        <Button variant="secondary" onClick={onAsk}>
          スマホにも 出す
        </Button>
      )}
      {device === 'denied' && (
        <p className={s.panelText}>
          スマホの お知らせは 止めてあります。出したく なったら、{android ? 'スマホの「設定」の「通知」' : 'スマホや パソコンの「設定」の「通知」'}で 歩歩を 開いている アプリを「許可」に してください
        </p>
      )}
      {device === 'unsupported' && <p className={s.panelText}>この 画面の 開き方では、スマホの お知らせは 使えません</p>}
      {device === 'ios-home' && (
        <>
          <p className={s.panelText}>iPhoneでは、ホーム画面に 歩歩を 足すと スマホの お知らせも 使えます</p>
          <ol className={s.steps}>
            <li>画面の 下の、四角から 上向きの 矢印が 出た しるしを 押す</li>
            <li>「ホーム画面に追加」を 押す</li>
            <li>ホーム画面に できた 歩歩から 開く</li>
          </ol>
        </>
      )}
    </section>
  );
}
