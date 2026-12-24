import { useState } from 'react';
import { Chevron } from '../../components/Chevron';
import { Hanamaru } from '../../components/Hanamaru';
import pressable from '../../components/pressable.module.css';
import { Heading, Note, Screen } from '../../components/Screen';
import { useAppState, useUser } from '../../flow/AppState';
import { WEEKDAYS, dayKey, now, startOfDay } from '../../lib/dates';
import { firstMonth, monthDays, reachedOn, streakDays } from '../../lib/goalDays';
import s from './play.module.css';

/**
 * R-03 毎日の スタンプ（S-15）：目標を 達成した日に 花まるが つく 1か月の こよみ。前の月にも もどせる。
 * 達成していない日に しるしは つけず、途切れたら「また 今日から」とだけ 出す（N-11）
 */
export function StampsScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const today = startOfDay(now());
  const thisMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const [month, setMonth] = useState(thisMonth);
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));

  const days = monthDays(month.getFullYear(), month.getMonth());
  const count = days.filter((d) => reachedOn(user, dayKey(d))).length;
  const streak = streakDays(user, today);
  /** 週ごとの 行。1日の 前と 月末の 後は 空ける */
  const cells: (Date | null)[] = [...Array<null>(month.getDay()).fill(null), ...days];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

  return (
    <Screen title="毎日の スタンプ" onBack={() => navigate('records')}>
      <Heading className={s.heading}>毎日の スタンプ</Heading>
      <p className={s.streak}>
        <Hanamaru size={40} />
        {streak > 0 ? (
          <span>
            続いた日数 <strong>{streak}日</strong>
          </span>
        ) : (
          <span>{Object.keys(user.days).some((key) => reachedOn(user, key)) ? 'また 今日から はじめましょう' : '今日から はじめましょう'}</span>
        )}
      </p>
      <div className={s.monthNav}>
        <button type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.monthButton}`} aria-label="前の月" disabled={month <= firstMonth(user, today)} onClick={() => move(-1)}>
          <Chevron className={s.chevronLeft} />
        </button>
        <div className={s.month} aria-live="polite">
          <h2>
            {month.getFullYear()}年 {month.getMonth() + 1}月
          </h2>
          <p>
            スタンプ <strong>{count}こ</strong>
          </p>
        </div>
        <button type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.monthButton}`} aria-label="次の月" disabled={month >= thisMonth} onClick={() => move(1)}>
          <Chevron />
        </button>
      </div>
      <table className={s.calendar}>
        <caption className="visually-hidden">{month.getMonth() + 1}月の スタンプ</caption>
        <thead>
          <tr>
            {WEEKDAYS.map((w) => (
              <th key={w} scope="col">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={i}>
              {week.map((d, j) => {
                if (!d) return <td key={j} />;
                const reached = reachedOn(user, dayKey(d));
                const isToday = d.getTime() === today.getTime();
                return (
                  <td key={j} data-stamp={reached || undefined} aria-current={isToday ? 'date' : undefined} className={d > today ? s.later : undefined}>
                    <span className={s.date}>{d.getDate()}</span>
                    {reached && (
                      <>
                        <Hanamaru size={32} />
                        <span className="visually-hidden">達成</span>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <Note className={s.stampNote}>1日の 目標まで 歩いた日に たまります。目標を 変えても、前の スタンプは 消えません</Note>
    </Screen>
  );
}
