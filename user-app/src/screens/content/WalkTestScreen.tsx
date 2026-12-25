import { useCallback, useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import { Chevron } from '../../components/Chevron';
import { Heading, Screen } from '../../components/Screen';
import pressable from '../../components/pressable.module.css';
import { useAppState, useUser } from '../../flow/AppState';
import { dayKey, now } from '../../lib/dates';
import { changeText, dayText, formatSeconds, historyOf, WALK_TEST_KINDS, type WalkTest, type WalkTestKind } from '../../lib/walktest';
import { fetchMyWalkTests } from '../../lib/walktestStore';
import s from './content.module.css';

/** 1回に 出す 記録の 数 */
const PAGE = 6;

/** R-05 歩く力の 記録（S-13）：施設で はかった 秒数の 移り変わりを 自分で 見る。良い・悪いの 判定は しない */
export function WalkTestScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const [data, setData] = useState<{ status: 'loading' | 'ok' | 'offline'; tests: WalkTest[] }>({ status: 'loading', tests: [] });
  const [kind, setKind] = useState<WalkTestKind | null>(null);
  const today = dayKey(now());

  const load = useCallback(() => {
    let alive = true;
    setData((d) => ({ ...d, status: 'loading' }));
    void fetchMyWalkTests(user.id).then((next) => {
      if (alive) setData(next);
    });
    return () => {
      alive = false;
    };
  }, [user.id]);
  useEffect(load, [load]);

  if (kind) return <HistoryPage kind={kind} tests={data.tests} today={today} onBack={() => setKind(null)} />;

  return (
    <Screen title="歩く力の 記録" onBack={() => navigate('records')}>
      <Heading>歩く力の 記録</Heading>
      <p className={s.lead}>施設の スタッフと はかった 時間です。押すと、前の 記録も 見られます</p>
      {data.status === 'loading' && data.tests.length === 0 && <p className={s.state}>記録を 読んでいます…</p>}
      {data.status === 'offline' && (
        <div className={s.state} role="alert">
          <p>いま つながりません</p>
          <Button variant="secondary" onClick={load}>
            もう一度 つなぐ
          </Button>
        </div>
      )}
      {data.status === 'ok' && data.tests.length === 0 && <p className={s.state}>まだ 記録は ありません。施設で はかると、ここに 出ます</p>}
      <div className={s.cards}>
        {WALK_TEST_KINDS.map((k) => {
          const [last, before] = historyOf(data.tests, k.id);
          if (!last) return null;
          return (
            <button key={k.id} type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.testCard}`} onClick={() => setKind(k)}>
              <span className={s.testText}>
                <span className={s.testLabel}>{k.label}</span>
                <span className={s.testValue}>{formatSeconds(last.seconds)}</span>
                <span className={s.testChange}>
                  {dayText(last.testedOn, today)}
                  {before && `・${changeText(last.seconds, before.seconds)}`}
                </span>
              </span>
              <Chevron />
            </button>
          );
        })}
      </div>
    </Screen>
  );
}

/** 1つの はかり方の 移り変わり（新しい順） */
function HistoryPage({ kind, tests, today, onBack }: { kind: WalkTestKind; tests: WalkTest[]; today: string; onBack: () => void }) {
  const [shown, setShown] = useState(PAGE);
  const list = historyOf(tests, kind.id);
  const longest = Math.max(...list.map((h) => h.seconds), 0.1);
  return (
    <Screen title={`${kind.label}の 記録`} onBack={onBack}>
      <Heading>{kind.label}</Heading>
      <p className={s.lead}>{kind.note}</p>
      <ol className={s.history}>
        {list.slice(0, shown).map((h) => (
          <li key={h.id} className={s.historyItem}>
            <p className={s.historyHead}>
              <span>{dayText(h.testedOn, today)}</span>
              <strong>{formatSeconds(h.seconds)}</strong>
            </p>
            <div className={s.bar} style={{ width: `${Math.max(4, (h.seconds / longest) * 100)}%` }} aria-hidden="true" />
            {h.note && <p className={s.historyNote}>{h.note}</p>}
          </li>
        ))}
      </ol>
      {list.length > shown && (
        <Button variant="secondary" onClick={() => setShown((n) => n + PAGE)}>
          もっと 前の 記録を 見る
        </Button>
      )}
    </Screen>
  );
}
