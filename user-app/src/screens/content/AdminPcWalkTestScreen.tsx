import { useCallback, useEffect, useRef, useState } from 'react';
import pressable from '../../components/pressable.module.css';
import { useAppState } from '../../flow/AppState';
import { matchesName } from '../../lib/admin';
import { dayKey, formatDateTime, now } from '../../lib/dates';
import { newUuid } from '../../lib/ids';
import type { AdminAccount } from '../../lib/types';
import { dayText, emptyForm, formatSeconds, formOf, readForm, WALK_NOTE_MAX, WALK_TEST_KINDS, type StaffWalkTest, type WalkTestForm } from '../../lib/walktest';
import { fetchStaffWalkTests, removeWalkTest, saveWalkTest, type StaffStatus } from '../../lib/walktestStore';
import { useAdminSnapshot } from '../admin/adminData';
import { PcLayout } from '../admin/PcLayout';
import pc from '../admin/adminPc.module.css';
import { AdminButton, ConfirmDialog, Field } from './adminParts';
import s from './contentAdmin.module.css';

const PROBLEM: Record<Exclude<StaffStatus, 'ok'>, string> = {
  forbidden: 'この方の 記録は あつかえません（共有が 止まっている 可能性が あります）',
  invalid: '入れた 中身を サーバーが 受けとれませんでした。もう一度 たしかめてください',
  changed: 'ほかの 人が 先に 直しました。新しい 記録を 出したので、見なおしてください',
  too_many: 'この方の 記録は 上限の 数に なりました',
  invalid_token: 'ログインが 切れました。もう一度 ログインしてください',
  offline: '通信できません。インターネットへの つながりを 確かめて、もう一度 ためしてください',
};

/** AP-05 歩く力の 記録の 入力（S-13）。施設の スタッフが、共有に 同意した 担当の 利用者の 分だけ 入れる */
export function AdminPcWalkTestScreen({ account }: { account: AdminAccount }) {
  if (account.role !== 'staff') {
    return (
      <PcLayout title="歩く力の 記録" account={account}>
        <p className={s.unavailable}>この画面は 施設の スタッフだけが 使えます</p>
      </PcLayout>
    );
  }
  return <StaffPage account={account} />;
}

function StaffPage({ account }: { account: AdminAccount }) {
  const { adminUserId, setAdminUserId } = useAppState();
  const { fetchedAt, list, loading, error, refresh } = useAdminSnapshot(account);
  const [query, setQuery] = useState('');
  const [overlay, setOverlay] = useState<JSX.Element | null>(null);
  const people = list.map((x) => ({ id: x.user.id, name: x.user.name, age: x.age, user: x.user })).filter((p) => matchesName(p.user, query));
  const selected = list.find((x) => x.user.id === adminUserId) ?? null;

  return (
    <PcLayout
      title="歩く力の 記録"
      account={account}
      topBar={
        <header className={pc.topBar}>
          <h1 className={pc.pageTitle}>歩く力の 記録</h1>
          <p className={pc.stamp} aria-live="polite">
            {loading && list.length === 0 ? '読み込んでいます…' : `${formatDateTime(fetchedAt)} 時点の 利用者`}
          </p>
          <button type="button" disabled={loading} className={`${pressable.pressable} ${pc.refresh}`} onClick={refresh}>
            最新にする
          </button>
        </header>
      }
      overlay={overlay}
    >
      {error && (
        <p className={s.message} data-bad role="alert">
          {error}
        </p>
      )}
      <div className={s.walkColumns}>
        <section aria-label="利用者を えらぶ">
          <label>
            <span className="visually-hidden">名前でさがす</span>
            <input className={s.input} type="search" placeholder="名前でさがす" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <ul className={s.people}>
            {people.map((p) => (
              <li key={p.id}>
                <button type="button" className={s.person} aria-pressed={p.id === adminUserId} onClick={() => setAdminUserId(p.id)}>
                  {p.name}
                  <span>{p.age}歳</span>
                </button>
              </li>
            ))}
            {people.length === 0 && !loading && <li className={s.empty}>{list.length === 0 ? '見られる 利用者は まだ いません' : 'この名前の 人は いません'}</li>}
          </ul>
        </section>
        {selected ? (
          <PersonPage key={selected.user.id} account={account} userId={selected.user.id} name={selected.user.name} setOverlay={setOverlay} />
        ) : (
          <p className={s.unavailable} style={{ marginTop: 0 }}>
            左から 利用者を えらんでください。共有に 同意した 人だけが 出ます
          </p>
        )}
      </div>
    </PcLayout>
  );
}

function PersonPage({ account, userId, name, setOverlay }: { account: AdminAccount; userId: string; name: string; setOverlay: (node: JSX.Element | null) => void }) {
  const today = dayKey(now());
  const [data, setData] = useState<{ status: 'loading' | StaffStatus; tests: StaffWalkTest[] }>({ status: 'loading', tests: [] });
  // 直している 記録。null は 新しい 記録。id は 送りなおしても 2件に ならないよう 先に 決めておく
  const [editing, setEditing] = useState<StaffWalkTest | null>(null);
  const [newId, setNewId] = useState(newUuid);
  const [form, setForm] = useState<WalkTestForm>(() => emptyForm(today));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const alive = useRef(true);
  const formRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const next = await fetchStaffWalkTests(account, userId);
    if (!alive.current) return;
    // 共有を やめた 人の 記録は すぐに 消す。通信が 切れた だけなら 出ている 記録を のこす
    setData((d) => ({ status: next.status, tests: next.status === 'offline' ? d.tests : next.tests }));
  }, [account, userId]);
  useEffect(() => {
    alive.current = true;
    void load();
    return () => {
      alive.current = false;
      setOverlay(null);
    };
  }, [load, setOverlay]);

  const clear = () => {
    setEditing(null);
    setNewId(newUuid());
    setForm(emptyForm(today));
    setErrors({});
  };
  const change = (next: Partial<WalkTestForm>, key: string) => {
    setForm((f) => ({ ...f, ...next }));
    setErrors(({ [key]: _, results: __, ...rest }) => rest);
  };
  const failed = async (status: Exclude<StaffStatus, 'ok'>) => {
    setMessage({ text: PROBLEM[status], bad: true });
    if (status === 'forbidden') setData({ status, tests: [] });
    if (status === 'changed') {
      setEditing(null);
      await load();
    }
  };

  const save = async () => {
    if (sending.current) return;
    const read = readForm(form, today);
    if (!read.ok) {
      setErrors(read.errors);
      setMessage(null);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    sending.current = true;
    setBusy(true);
    setMessage(null);
    const status = await saveWalkTest(account, userId, editing?.id ?? newId, editing?.rev ?? 0, read.input);
    sending.current = false;
    if (!alive.current) return;
    setBusy(false);
    if (status !== 'ok') return failed(status);
    setMessage({ text: `${name}さんの ${dayText(read.input.testedOn, today)}の 記録を ${editing ? '直しました' : 'のこしました'}` });
    clear();
    await load();
  };

  const remove = async (t: StaffWalkTest) => {
    const status = await removeWalkTest(account, userId, t.id, t.rev);
    setOverlay(null);
    if (!alive.current) return;
    if (status !== 'ok') return failed(status);
    if (editing?.id === t.id) clear();
    setMessage({ text: `${name}さんの ${dayText(t.testedOn, today)}の 記録を 取り消しました` });
    await load();
  };

  if (data.status === 'forbidden') {
    return (
      <p className={s.unavailable} style={{ marginTop: 0 }} role="alert">
        {PROBLEM.forbidden}
      </p>
    );
  }

  return (
    <section aria-label={`${name}さんの 歩く力の 記録`}>
      <h2 className={s.personName}>{name}さん</h2>
      <p className={s.care}>かならず スタッフが そばに 付き添って はかってください。つらそうなら すぐに やめます</p>
      <div className={s.card}>
        <h3 className={s.cardTitle}>{editing ? `${dayText(editing.testedOn, today)}の 記録を 直す` : '新しい 記録を 入れる'}</h3>
        <div ref={formRef} className={s.form}>
          <div className={s.short}>
            <Field label="はかった 日" error={errors.testedOn}>
              {(p) => <input {...p} type="date" min="2026-01-01" max={today} value={form.testedOn} onChange={(e) => change({ testedOn: e.target.value }, 'testedOn')} />}
            </Field>
          </div>
          <div>
            <div className={s.secondsRow}>
              {WALK_TEST_KINDS.map((k) => (
                <Field key={k.id} label={k.short} error={errors[k.id]}>
                  {(p) => (
                    <span className={s.unit}>
                      <input {...p} inputMode="decimal" autoComplete="off" value={form.seconds[k.id] ?? ''} onChange={(e) => change({ seconds: { ...form.seconds, [k.id]: e.target.value } }, k.id)} />秒
                    </span>
                  )}
                </Field>
              ))}
            </div>
            <p className={s.hint}>はからなかった ものは 空の ままに します。小数は 1けたまで</p>
            {errors.results && (
              <p className={s.error} role="alert">
                {errors.results}
              </p>
            )}
          </div>
          <Field label="ひとこと（無くても よい）" count={`${[...form.note.trim()].length} / ${WALK_NOTE_MAX}文字`} hint="ご本人の 画面にも 出ます。病気や けがの ことは 書きません" error={errors.note}>
            {(p) => <input {...p} autoComplete="off" value={form.note} onChange={(e) => change({ note: e.target.value }, 'note')} />}
          </Field>
          {message && (
            <p className={s.message} data-bad={message.bad || undefined} role={message.bad ? 'alert' : 'status'}>
              {message.text}
            </p>
          )}
          <div className={s.buttons}>
            <AdminButton main disabled={busy} onClick={() => void save()}>
              {busy ? '送っています…' : `${name}さんの 記録を ${editing ? '直す' : 'のこす'}`}
            </AdminButton>
            {editing && (
              <AdminButton disabled={busy} onClick={clear}>
                直すのを やめる
              </AdminButton>
            )}
          </div>
        </div>
      </div>
      <div className={s.card}>
        <h3 className={s.cardTitle}>これまでの 記録</h3>
        {data.status === 'loading' && <p className={s.hint}>読み込んでいます…</p>}
        {data.status !== 'loading' && data.status !== 'ok' && (
          <div role="alert">
            <p className={s.error}>{PROBLEM[data.status]}</p>
            <button type="button" className={pc.retryButton} onClick={() => void load()}>
              もう一度ためす
            </button>
          </div>
        )}
        {data.status === 'ok' && data.tests.length === 0 && <p className={s.hint}>まだ ありません</p>}
        {data.tests.length > 0 && (
          <table className={s.records}>
            <thead>
              <tr>
                <th scope="col">はかった 日</th>
                {WALK_TEST_KINDS.map((k) => (
                  <th key={k.id} scope="col">
                    {k.label}
                  </th>
                ))}
                <th scope="col">ひとこと・入れた 人</th>
                <th scope="col">
                  <span className="visually-hidden">直す・取り消す</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.tests.map((t) => (
                <tr key={t.id} data-editing={editing?.id === t.id || undefined}>
                  <th scope="row">{dayText(t.testedOn, today)}</th>
                  {WALK_TEST_KINDS.map((k) => (
                    <td key={k.id}>{k.id in t.results ? formatSeconds(t.results[k.id]) : '―'}</td>
                  ))}
                  <td className={s.note}>
                    {t.note && (
                      <>
                        {t.note}
                        <br />
                      </>
                    )}
                    {t.by}
                  </td>
                  <td>
                    <span className={s.buttons}>
                      <AdminButton
                        disabled={busy}
                        label={`${dayText(t.testedOn, today)}の 記録を 直す`}
                        onClick={() => {
                          setEditing(t);
                          setForm(formOf(t));
                          setErrors({});
                          setMessage(null);
                          requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('input')?.focus());
                        }}
                      >
                        直す
                      </AdminButton>
                      <AdminButton
                        disabled={busy}
                        label={`${dayText(t.testedOn, today)}の 記録を 取り消す`}
                        onClick={() =>
                          setOverlay(
                            <ConfirmDialog label="記録を 取り消す 確認" title={`${name}さんの ${dayText(t.testedOn, today)}の 記録を 取り消しますか？`} action="取り消す" cancel="取り消さずに もどる" onAction={() => remove(t)} onClose={() => setOverlay(null)}>
                              ご本人の 画面からも 消えます
                            </ConfirmDialog>,
                          )
                        }
                      >
                        取り消す
                      </AdminButton>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
