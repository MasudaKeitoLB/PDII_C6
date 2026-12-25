import { useCallback, useEffect, useRef, useState } from 'react';
import pressable from '../../components/pressable.module.css';
import { ITEMS, itemDef } from '../../data/items';
import {
  checkContent,
  CONTENT_LIMITS,
  contentStatus,
  hasUnpublished,
  KIND_LABEL,
  periodText,
  SHOP_MARKS,
  STATUS_LABEL,
  type AdBody,
  type AdminContent,
  type ContentBody,
  type ContentKind,
  type CouponBody,
  type FieldErrors,
  type QuestBody,
  type ShopMark as Mark,
} from '../../lib/content';
import { fetchContents, publishContent, saveContent, stopContent, type AdminContentStatus } from '../../lib/contentStore';
import { dayKey, formatDateTime, now } from '../../lib/dates';
import { formatSteps } from '../../lib/health';
import { newUuid } from '../../lib/ids';
import { WALKED_DAY_STEPS } from '../../lib/quests';
import type { AdminAccount } from '../../lib/types';
import { PcLayout } from '../admin/PcLayout';
import pc from '../admin/adminPc.module.css';
import { QuestInfo } from '../quest/QuestsScreen';
import quest from '../quest/quest.module.css';
import { AdminButton, Choices, ConfirmDialog, Field } from './adminParts';
import { AdCard, AdDetail, CouponCard, CouponDetail } from './parts';
import { ShopMark } from './ShopMark';
import s from './contentAdmin.module.css';

const KINDS: ContentKind[] = ['quest', 'ad', 'coupon'];
const PROBLEM: Record<Exclude<AdminContentStatus, 'ok'>, string> = {
  invalid: '入れた 中身を サーバーが 受けとれませんでした。もう一度 たしかめてください',
  changed: 'ほかの 人が 先に 直しました。一覧に もどって、新しい 中身を 見てください',
  over: 'おわりの 日が すぎています。期間を 直してから 公開してください',
  too_many: '登録できる 数の 上限です。開発の 担当に 知らせてください',
  forbidden: 'この 操作は 運営者だけが できます',
  invalid_token: 'ログインが 切れました。もう一度 ログインしてください',
  offline: '通信できません。インターネットへの つながりを 確かめて、もう一度 ためしてください',
};

type View = { at: 'list' } | { at: 'edit'; id: string; kind: ContentKind; item: AdminContent | null } | { at: 'review'; item: AdminContent };
type Message = { text: string; bad?: boolean };

/** AP-04 おだい・広告・特典の 登録（S-14）。下書き → 見え方を 確かめる → 公開 の 順。公開する 前の 中身は 利用者に 出ない */
export function AdminPcContentsScreen({ account }: { account: AdminAccount }) {
  const [view, setView] = useState<View>({ at: 'list' });
  const [data, setData] = useState<{ status: 'loading' | AdminContentStatus; items: AdminContent[]; at: Date }>(() => ({ status: 'loading', items: [], at: now() }));
  const [message, setMessage] = useState<Message | null>(null);
  const operator = account.role === 'operator';
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    setData((d) => ({ ...d, status: 'loading' }));
    const { status, items } = await fetchContents(account);
    // 後から 送った 読みこみだけを 使う
    if (mine === seq.current) setData((d) => ({ status, items: status === 'ok' ? items : d.items, at: now() }));
  }, [account]);
  useEffect(() => {
    if (operator) void refresh();
  }, [operator, refresh]);

  const toList = (next: Message | null = null) => {
    setMessage(next);
    setView({ at: 'list' });
    void refresh();
  };

  if (!operator) {
    return (
      <PcLayout title="おだい・広告・特典の 登録" account={account}>
        <p className={s.unavailable}>この画面は 運営者だけが 使えます</p>
      </PcLayout>
    );
  }
  if (view.at === 'edit') {
    return <EditPage key={view.id} account={account} id={view.id} kind={view.kind} item={view.item} onBack={toList} onSaved={(item) => setView({ at: 'review', item })} />;
  }
  if (view.at === 'review') {
    const { item } = view;
    return <ReviewPage account={account} item={item} onBack={toList} onEdit={() => setView({ at: 'edit', id: item.id, kind: item.kind, item })} />;
  }
  return (
    <ListPage
      account={account}
      data={data}
      message={message}
      onRefresh={() => void refresh()}
      onCreate={(kind) => setView({ at: 'edit', id: newUuid(), kind, item: null })}
      onEdit={(item) => setView({ at: 'edit', id: item.id, kind: item.kind, item })}
      onReview={(item) => setView({ at: 'review', item })}
      onDone={toList}
    />
  );
}

// ---------- 一覧 ----------

function ListPage({
  account,
  data,
  message,
  onRefresh,
  onCreate,
  onEdit,
  onReview,
  onDone,
}: {
  account: AdminAccount;
  data: { status: 'loading' | AdminContentStatus; items: AdminContent[]; at: Date };
  message: Message | null;
  onRefresh: () => void;
  onCreate: (kind: ContentKind) => void;
  onEdit: (item: AdminContent) => void;
  onReview: (item: AdminContent) => void;
  onDone: (message: Message | null) => void;
}) {
  const [filter, setFilter] = useState<ContentKind | 'all'>('all');
  const [stopping, setStopping] = useState<AdminContent | null>(null);
  const today = dayKey(now());
  const rows = data.items.filter((i) => filter === 'all' || i.kind === filter);

  const stop = async (item: AdminContent) => {
    const { status } = await stopContent(account, item.id);
    setStopping(null);
    onDone(status === 'ok' ? { text: `「${item.draft.title}」を 止めました。利用者の 画面には もう 出ません` } : { text: PROBLEM[status], bad: true });
  };

  return (
    <PcLayout
      title="おだい・広告・特典の 登録"
      account={account}
      topBar={
        <header className={pc.topBar}>
          <h1 className={pc.pageTitle}>おだい・広告・特典の 登録</h1>
          <p className={pc.stamp} aria-live="polite">
            {data.status === 'loading' && data.items.length === 0 ? '読み込んでいます…' : `${formatDateTime(data.at)} 時点`}
          </p>
          <button type="button" disabled={data.status === 'loading'} className={`${pressable.pressable} ${pc.refresh}`} onClick={onRefresh}>
            最新にする
          </button>
        </header>
      }
      overlay={
        stopping && (
          <ConfirmDialog label="公開を 止める 確認" title={`「${stopping.live?.title ?? stopping.draft.title}」を 止めますか？`} action="公開を 止める" cancel="止めずに もどる" onAction={() => stop(stopping)} onClose={() => setStopping(null)}>
            利用者の 画面から すぐに 消えます。{stopping.kind === 'coupon' && '交換ずみの 人は そのまま 使えます。'}あとで もう一度 公開できます
          </ConfirmDialog>
        )
      }
    >
      {message && (
        <p className={s.message} data-bad={message.bad || undefined} role={message.bad ? 'alert' : 'status'}>
          {message.text}
        </p>
      )}
      <div className={s.toolbar}>
        <div className={s.filters} role="radiogroup" aria-label="出す 種類">
          {(['all', ...KINDS] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={filter === k} className={pc.filter} onClick={() => setFilter(k)}>
              {k === 'all' ? 'すべて' : KIND_LABEL[k]}（{data.items.filter((i) => k === 'all' || i.kind === k).length}）
            </button>
          ))}
        </div>
        <div className={s.buttons}>
          {KINDS.map((k) => (
            <AdminButton key={k} main onClick={() => onCreate(k)}>
              ＋ {KIND_LABEL[k]}を 作る
            </AdminButton>
          ))}
        </div>
      </div>
      {data.status !== 'ok' && data.status !== 'loading' && (
        <p className={s.message} data-bad role="alert">
          {PROBLEM[data.status]}
        </p>
      )}
      <ul className={s.list}>
        {rows.map((item) => {
          const status = contentStatus(item, today);
          // 一覧には いま 出ている 中身を 出す（直した 分は 下書きとして 知らせる）
          const body = item.live ?? item.draft;
          const unpublished = hasUnpublished(item);
          return (
            <li key={item.id} className={s.row}>
              <p className={s.kind}>{KIND_LABEL[item.kind]}</p>
              <div>
                <p className={s.rowTitle}>{body.title}</p>
                <p className={s.rowSub}>{[('shop' in body && body.shop) || null, periodText(body) ?? '期間は 決めていません', body.sample ? '見本' : null].filter(Boolean).join('・')}</p>
                {'cost' in body && (
                  <p className={s.rowSub}>
                    交換 {formatSteps(item.redeemed)}
                    {body.stock !== null && ` / ${formatSteps(body.stock)}`}人・使った人 {formatSteps(item.used)}人
                  </p>
                )}
              </div>
              <div>
                <p className={s.status} data-status={status}>
                  {STATUS_LABEL[status]}
                </p>
                {unpublished && <p className={s.unpublished}>直した 中身は まだ 公開していません</p>}
              </div>
              <div className={s.buttons}>
                <AdminButton label={`${body.title}を 直す`} onClick={() => onEdit(item)}>
                  直す
                </AdminButton>
                {(status === 'draft' || status === 'stopped' || unpublished) && (
                  <AdminButton label={`${body.title}を 確かめて 公開`} onClick={() => onReview(item)}>
                    確かめて 公開
                  </AdminButton>
                )}
                {(status === 'live' || status === 'waiting') && (
                  <AdminButton label={`${body.title}を 止める`} onClick={() => setStopping(item)}>
                    止める
                  </AdminButton>
                )}
              </div>
            </li>
          );
        })}
        {rows.length === 0 && data.status !== 'loading' && <li className={s.empty}>まだ ありません。上の ボタンから 作れます</li>}
      </ul>
      <p className={pc.footnote}>運営者の 画面からは、利用者の 歩数や お名前は 見られません。</p>
    </PcLayout>
  );
}

// ---------- 入力 ----------

interface Form {
  title: string;
  text: string;
  startsOn: string;
  endsOn: string;
  sample: boolean;
  shop: string;
  mark: Mark;
  url: string;
  how: string;
  cost: string;
  stock: string;
  goal: 'steps' | 'days';
  count: string;
  points: string;
  item: string;
}
// 「見本」は はじめは 入れておく（本物の お店と 決まってから はずす）
const EMPTY: Form = { title: '', text: '', startsOn: '', endsOn: '', sample: true, shop: '', mark: 'shop', url: '', how: '', cost: '', stock: '', goal: 'steps', count: '', points: '', item: '' };

function formOf(body: ContentBody): Form {
  const text = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, v === null ? '' : typeof v === 'number' ? String(v) : v]));
  return { ...EMPTY, ...text } as Form;
}
/** 全角の 数字も 受けとる。数に ならない ものは NaN（checkContent が 直す所を 返す） */
const toNumber = (text: string): number => {
  const plain = text.normalize('NFKC').replace(/[\s,]/g, '');
  return /^\d{1,9}$/.test(plain) ? Number(plain) : NaN;
};
function rawOf(form: Form): Record<string, unknown> {
  return {
    ...form,
    startsOn: form.startsOn || null,
    endsOn: form.endsOn || null,
    url: form.url.trim() || null,
    cost: toNumber(form.cost),
    stock: form.stock.trim() === '' ? null : toNumber(form.stock),
    count: toNumber(form.count),
    points: form.points.trim() === '' ? 0 : toNumber(form.points),
    item: form.item || null,
  };
}
/** 書きかけでも 見え方を 出すための 中身（まだ 使えない 所は 仮の 文に する） */
function previewOf(kind: ContentKind, form: Form): ContentBody {
  const raw = rawOf(form);
  const checked = checkContent(kind, raw);
  if (checked.ok) return checked.body;
  const bad = checked.errors;
  const fill = (key: 'title' | 'text' | 'shop', name: string) => (bad[key] ? form[key].trim() || name : form[key].trim());
  const num = (key: 'cost' | 'count' | 'points') => (Number.isNaN(raw[key]) ? 0 : (raw[key] as number));
  return {
    ...raw,
    title: fill('title', '題'),
    text: fill('text', '説明の 文'),
    shop: fill('shop', 'お店の 名前'),
    startsOn: bad.startsOn ? null : form.startsOn || null,
    endsOn: bad.endsOn ? null : form.endsOn || null,
    url: bad.url ? null : form.url.trim() || null,
    cost: num('cost'),
    stock: Number.isNaN(raw.stock) ? null : raw.stock,
    count: num('count'),
    points: num('points'),
  } as unknown as ContentBody;
}

function EditPage({ account, id, kind, item, onBack, onSaved }: { account: AdminAccount; id: string; kind: ContentKind; item: AdminContent | null; onBack: (message: Message | null) => void; onSaved: (item: AdminContent) => void }) {
  const [first] = useState<Form>(() => (item ? formOf(item.draft) : EMPTY));
  const [form, setForm] = useState<Form>(first);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const sending = useRef(false);
  const formRef = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(first);
  const L = CONTENT_LIMITS;

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    // 直した 所の まちがいの 文は 消す（つぎに のこすときに もう一度 確かめる）
    setErrors(({ [key]: _, ...rest }) => rest);
  };
  const text = (key: 'title' | 'text' | 'shop' | 'how' | 'url' | 'cost' | 'stock' | 'count' | 'points' | 'startsOn' | 'endsOn') => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => set(key, e.target.value),
  });
  const left = (value: string, max: number) => `${[...value.trim()].length} / ${max}文字`;

  const save = async (review: boolean) => {
    if (sending.current) return;
    const checked = checkContent(kind, rawOf(form));
    if (!checked.ok) {
      setErrors(checked.errors);
      setProblem('まだ 直す所が あります。赤い 文の 所を 見てください');
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    // かえていない 下書きは そのまま 確かめる 画面へ
    if (item && !dirty) {
      if (review) onSaved(item);
      else onBack(null);
      return;
    }
    sending.current = true;
    setBusy(true);
    setProblem(null);
    const { status, item: saved } = await saveContent(account, id, kind, checked.body, item?.rev ?? 0);
    sending.current = false;
    setBusy(false);
    if (status !== 'ok' || !saved) setProblem(PROBLEM[status === 'ok' ? 'offline' : status]);
    else if (review) onSaved(saved);
    else onBack({ text: `「${saved.draft.title}」を 下書きに のこしました。まだ 利用者には 出ていません` });
  };

  return (
    <PcLayout
      title={`${KIND_LABEL[kind]}の 入力`}
      account={account}
      topBar={
        <header className={pc.topBar}>
          <h1 className={pc.pageTitle}>
            {KIND_LABEL[kind]}を {item ? '直す' : '作る'}
          </h1>
          <p className={pc.stamp}>{item?.live ? '公開中の 中身は、もう一度 公開するまで かわりません' : 'まだ 利用者には 出ません'}</p>
        </header>
      }
      overlay={
        leaving && (
          <ConfirmDialog label="入力を やめる 確認" title="入れた 中身を のこさずに もどりますか？" action="のこさずに もどる" cancel="入力を つづける" onAction={() => onBack(null)} onClose={() => setLeaving(false)} />
        )
      }
    >
      <div className={s.columns}>
        <div ref={formRef} className={s.form}>
          <Field label="題" count={left(form.title, L.title)} error={errors.title}>
            {(p) => <input {...p} {...text('title')} />}
          </Field>
          <Field label="説明" count={left(form.text, L.text)} error={errors.text}>
            {(p) => <textarea {...p} {...text('text')} rows={3} />}
          </Field>
          {kind !== 'quest' && (
            <>
              <Field label="お店の 名前" count={left(form.shop, L.shop)} error={errors.shop}>
                {(p) => <input {...p} {...text('shop')} />}
              </Field>
              <Choices
                label="絵"
                value={form.mark}
                error={errors.mark}
                onChange={(id) => set('mark', id)}
                options={SHOP_MARKS.map((m) => ({
                  id: m.id,
                  label: (
                    <>
                      <ShopMark mark={m.id} size={32} />
                      {m.label}
                    </>
                  ),
                }))}
              />
            </>
          )}
          {kind === 'ad' && (
            <Field label="お店の ページ（無くても よい）" hint="https:// から はじまる アドレスだけ 使えます" error={errors.url}>
              {(p) => <input {...p} {...text('url')} type="url" inputMode="url" placeholder="https://" autoComplete="off" />}
            </Field>
          )}
          {kind === 'coupon' && (
            <>
              <div className={s.pair}>
                <Field label="交換に いる ポイント" hint="1日 5,000歩の 人で、1日に およそ 70ポイント たまります" error={errors.cost}>
                  {(p) => <input {...p} {...text('cost')} inputMode="numeric" autoComplete="off" />}
                </Field>
                <Field label="数の 限り（人）" hint="空の ままなら 限りなし" error={errors.stock}>
                  {(p) => <input {...p} {...text('stock')} inputMode="numeric" autoComplete="off" />}
                </Field>
              </div>
              <Field label="お店での 使い方（無くても よい）" count={left(form.how, L.how)} error={errors.how}>
                {(p) => <textarea {...p} {...text('how')} rows={2} />}
              </Field>
            </>
          )}
          {kind === 'quest' && (
            <>
              <Choices
                label="目標"
                value={form.goal}
                error={errors.goal}
                onChange={(id) => set('goal', id)}
                options={[
                  { id: 'steps', label: '期間の 中で 歩いた 歩数' },
                  { id: 'days', label: `歩いた 日の 数（1日 ${WALKED_DAY_STEPS}歩から 数えます）` },
                ]}
              />
              <div className={s.pair}>
                <Field label={form.goal === 'days' ? '日数' : '歩数'} error={errors.count}>
                  {(p) => <input {...p} {...text('count')} inputMode="numeric" autoComplete="off" />}
                </Field>
                <Field label="ごほうびの ポイント" hint={`${L.points}ポイントまで`} error={errors.points}>
                  {(p) => <input {...p} {...text('points')} inputMode="numeric" autoComplete="off" />}
                </Field>
              </div>
              <Field label="ごほうびの もの（無くても よい）" error={errors.item}>
                {(p) => (
                  <select {...p} value={form.item} onChange={(e) => set('item', e.target.value)}>
                    <option value="">なし</option>
                    {ITEMS.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </>
          )}
          <div className={s.pair}>
            <Field label={kind === 'quest' ? 'はじまりの 日' : 'はじまりの 日（無くても よい）'} error={errors.startsOn}>
              {(p) => <input {...p} {...text('startsOn')} type="date" min="2026-01-01" max="2099-12-31" />}
            </Field>
            <Field label={kind === 'quest' ? 'おわりの 日' : 'おわりの 日（無くても よい）'} error={errors.endsOn}>
              {(p) => <input {...p} {...text('endsOn')} type="date" min="2026-01-01" max="2099-12-31" />}
            </Field>
          </div>
          {item?.live && kind !== 'ad' && (
            <p className={s.hint}>べつの {KIND_LABEL[kind]}に かえる ときは、新しく 作ってください。もう 受け取った 人は、もう一度 受け取れません</p>
          )}
          <label className={s.check}>
            <input type="checkbox" checked={form.sample} onChange={(e) => set('sample', e.target.checked)} />
            {kind === 'quest' ? '見本として 登録する' : '見本として 出す（利用者の 画面に「見本です」と 出ます。本物の お店のときだけ はずします）'}
          </label>
          {problem && (
            <p className={s.message} data-bad role="alert">
              {problem}
            </p>
          )}
          <div className={s.buttons}>
            <AdminButton main disabled={busy} onClick={() => void save(true)}>
              {busy ? '送っています…' : '下書きに のこして 確かめる'}
            </AdminButton>
            <AdminButton disabled={busy} onClick={() => void save(false)}>
              下書きに のこす
            </AdminButton>
            <AdminButton disabled={busy} onClick={() => (dirty ? setLeaving(true) : onBack(null))}>
              一覧に もどる
            </AdminButton>
          </div>
        </div>
        <Preview kind={kind} body={previewOf(kind, form)} />
      </div>
    </PcLayout>
  );
}

// ---------- 見え方 ----------

/** 利用者の 画面と 同じ 部品で 見せる。押せない ように する（リンクは 確かめる 画面の 表から 開く） */
function Preview({ kind, body }: { kind: ContentKind; body: ContentBody }) {
  const off = { inert: '' } as object;
  const sheets: { label: string; node: JSX.Element }[] =
    kind === 'ad'
      ? [
          { label: 'ホームの 下', node: <AdCard body={body as AdBody} /> },
          { label: '押したあと', node: <AdDetail body={body as AdBody} /> },
        ]
      : kind === 'coupon'
        ? [
            { label: '特典の 一覧', node: <CouponCard body={body as CouponBody} state={`${formatSteps((body as CouponBody).cost)}ポイント`} /> },
            { label: '押したあと', node: <CouponDetail body={body as CouponBody} limited={(body as CouponBody).stock !== null} soldOut={false} points={null} /> },
          ]
        : [{ label: '季節の おだい', node: <QuestPreview body={body as QuestBody} /> }];
  return (
    <section className={s.preview} aria-label="利用者の 画面での 見え方" data-preview={kind}>
      <h2 className={s.previewTitle}>利用者の 画面での 見え方</h2>
      {sheets.map((sheet) => (
        <div key={sheet.label}>
          <p className={s.previewLabel}>{sheet.label}</p>
          <div className={s.previewBox} {...off}>
            {sheet.node}
          </div>
        </div>
      ))}
    </section>
  );
}

const goalText = (body: QuestBody) => (body.goal === 'days' ? `歩いた日が ${formatSteps(body.count)}日で 達成` : `合わせて ${formatSteps(body.count)}歩で 達成`);
const rewardText = (body: QuestBody) => [body.points > 0 ? `${formatSteps(body.points)}ポイント` : null, body.item ? (itemDef(body.item)?.name ?? '（いまは 無い もの）') : null].filter(Boolean).join('と ') || 'まだ 決めていません';

function QuestPreview({ body }: { body: QuestBody }) {
  return (
    <div className={quest.card}>
      <QuestInfo
        quest={{
          id: 'preview',
          title: body.title,
          note: body.text,
          // 日が まだ 決まっていない ときは 今日に しておく
          start: body.startsOn ?? dayKey(now()),
          end: body.endsOn ?? dayKey(now()),
          goal: body.goal === 'days' ? { kind: 'days', days: body.count } : { kind: 'steps', steps: body.count },
          reward: body.item ? { points: body.points, item: body.item } : { points: body.points },
        }}
        value={0}
        target={Math.max(1, body.count)}
      />
    </div>
  );
}

// ---------- 確かめて 公開 ----------

function ReviewPage({ account, item, onBack, onEdit }: { account: AdminAccount; item: AdminContent; onBack: (message: Message | null) => void; onEdit: () => void }) {
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const body = item.draft;
  const today = dayKey(now());
  const over = body.endsOn !== null && body.endsOn < today;
  const waiting = body.startsOn !== null && today < body.startsOn;

  const publish = async () => {
    const { status } = await publishContent(account, item.id, item.rev);
    setAsking(false);
    if (status !== 'ok') setProblem(PROBLEM[status]);
    else onBack({ text: waiting ? `「${body.title}」を 公開しました。${periodText({ startsOn: body.startsOn, endsOn: null })} 利用者の 画面に 出ます` : `「${body.title}」を 公開しました。利用者の 画面に 出ています` });
  };

  const facts: [string, JSX.Element | string][] = [
    ['種類', KIND_LABEL[item.kind]],
    ['出る 期間', periodText(body) ?? '決めていません（止めるまで 出ます）'],
  ];
  if ('cost' in body) {
    facts.push(['交換', `${formatSteps(body.cost)}ポイント`]);
    facts.push(['数の 限り', body.stock === null ? '限りなし' : `${formatSteps(Math.max(body.stock, item.redeemed))}人まで（いままでに ${formatSteps(item.redeemed)}人）`]);
    facts.push(['お店での 使い方', body.how || '（書いていません）']);
  }
  if ('url' in body) {
    facts.push([
      'お店の ページ',
      body.url ? (
        <a href={body.url} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">
          {body.url}
        </a>
      ) : (
        'なし'
      ),
    ]);
  }
  if ('goal' in body) {
    facts.push(['目標', goalText(body)]);
    facts.push(['ごほうび', rewardText(body)]);
  }
  facts.push(['見本か どうか', body.sample ? '見本として 出します' : '本物として 出します']);

  return (
    <PcLayout
      title="見え方を 確かめる"
      account={account}
      topBar={
        <header className={pc.topBar}>
          <h1 className={pc.pageTitle}>見え方を 確かめる</h1>
          <p className={pc.stamp}>まだ 公開していません</p>
        </header>
      }
      overlay={
        asking && (
          <ConfirmDialog label="公開の 確認" title={`「${body.title}」を 公開しますか？`} action="公開する" cancel="公開せずに もどる" onAction={publish} onClose={() => setAsking(false)}>
            {waiting ? `${periodText({ startsOn: body.startsOn, endsOn: null })} すべての 利用者の 画面に 出ます` : 'すべての 利用者の 画面に すぐ 出ます'}
          </ConfirmDialog>
        )
      }
    >
      <div className={s.columns}>
        <div className={s.form}>
          <dl className={s.facts}>
            {facts.map(([name, value]) => (
              // dt と dd を ならべて 表の 形に する
              <FactRow key={name} name={name} value={value} />
            ))}
          </dl>
          {over && (
            <p className={s.message} data-bad role="alert">
              {PROBLEM.over}
            </p>
          )}
          {problem && (
            <p className={s.message} data-bad role="alert">
              {problem}
            </p>
          )}
          <div className={s.buttons}>
            <AdminButton main disabled={over} onClick={() => setAsking(true)}>
              公開する
            </AdminButton>
            <AdminButton onClick={onEdit}>直す</AdminButton>
            <AdminButton onClick={() => onBack({ text: `「${body.title}」は 下書きに あります。まだ 公開していません` })}>公開せずに 一覧へ</AdminButton>
          </div>
        </div>
        <Preview kind={item.kind} body={body} />
      </div>
    </PcLayout>
  );
}

function FactRow({ name, value }: { name: string; value: JSX.Element | string }) {
  return (
    <>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </>
  );
}
