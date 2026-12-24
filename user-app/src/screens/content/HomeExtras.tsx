import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { Screen } from '../../components/Screen';
import pressable from '../../components/pressable.module.css';
import { useAppState, useUser } from '../../flow/AppState';
import { pickAd, type LiveAd } from '../../lib/content';
import { useUserContents } from '../../lib/contentStore';
import { dayKey, now } from '../../lib/dates';
import { formatSteps } from '../../lib/health';
import { markNoticesRead, notifyOnce, useNoticeLog } from '../../lib/notices';
import { AD_LABEL, AdCard, AdDetail } from './parts';
import s from './content.module.css';

/**
 * ホームに そえる もの：お知らせ（空の 上に 重ねる）と 広告の 1枠（今日の歩数の 下）。
 * 歩いている 間は 出さない。広告が 無いときは 枠ごと 出さない。
 */
export function HomeExtras() {
  const user = useUser();
  const { walk } = useAppState();
  const { contents } = useUserContents(user.id);
  const { list } = useNoticeLog(user.id);
  const [opened, setOpened] = useState<LiveAd | null>(null);
  const today = dayKey(now());
  const idle = walk === 'idle';

  const steps = user.days[today] ?? 0;
  const reached = steps >= user.dailyGoalSteps;
  const quests = contents.flatMap((c) => (c.kind === 'quest' ? [c] : []));
  const questIds = quests.map((q) => q.id).join();
  useEffect(() => {
    // 歩きおわってから 知らせる（歩いている 間に 画面を 見せない）
    if (!idle) return;
    if (reached) notifyOnce(user.id, 'goal', today, `今日の 目標 ${formatSteps(user.dailyGoalSteps)}歩に とどきました`);
    for (const q of quests) notifyOnce(user.id, 'quest', q.id, `新しい おだい「${q.body.title}」が はじまりました`);
    // 目標に とどいた とき・おだいが ふえた ときだけ（何度 呼んでも 1回しか 出ない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idle, reached, today, user.id, questIds]);

  useEffect(() => {
    if (!idle) setOpened(null);
  }, [idle]);

  if (!idle) return null;
  const ad = pickAd(contents, today);
  const unread = list.find((n) => !n.read);

  return (
    <>
      {unread && (
        <div className={s.homeNotice} role="status">
          <p className={s.homeNoticeText}>{unread.text}</p>
          <button type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.homeNoticeButton}`} onClick={() => markNoticesRead(user.id)}>
            わかりました
          </button>
        </div>
      )}
      {ad && <AdCard body={ad.body} onOpen={() => setOpened(ad)} />}
      {opened && <AdPage ad={opened} onClose={() => setOpened(null)} />}
    </>
  );
}

/** 広告を 画面 全体で 見せる。外の ページへは、ここの ボタンを 押した ときだけ 行く */
function AdPage({ ad, onClose }: { ad: LiveAd; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const el = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    el?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab' || !el) return;
      // うしろの ホームに 操作の 位置が 出ないように する
      const items = [...el.querySelectorAll<HTMLElement>('button, a[href]')];
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      if (document.activeElement === edge || !el.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div ref={ref} className={s.cover} role="dialog" aria-modal="true" aria-label={AD_LABEL}>
      <Screen title={AD_LABEL} onBack={onClose} footer={<Button onClick={onClose}>ホームに もどる</Button>}>
        <AdDetail body={ad.body} />
      </Screen>
    </div>
  );
}
