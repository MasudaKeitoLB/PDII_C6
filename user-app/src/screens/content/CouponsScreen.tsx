import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FieldMessage } from '../../components/FieldMessage';
import { Heading, Screen } from '../../components/Screen';
import { useAppState, useUser } from '../../flow/AppState';
import type { LiveCoupon, Redemption } from '../../lib/content';
import { couponPoints, loadUserContents, markCouponUsed, redeemCoupon, useUserContents, type RedeemStatus, type UseStatus } from '../../lib/contentStore';
import { dayKey, formatDateTime, now } from '../../lib/dates';
import { formatSteps } from '../../lib/health';
import { pointBalance } from '../../lib/play';
import { CouponCard, CouponDetail, SampleNote } from './parts';
import { ShopMark } from './ShopMark';
import s from './content.module.css';

const OFFLINE = 'いま つながりません。電波の よい所で、もう一度 おためしください';
const REDEEM_MESSAGE: Record<Exclude<RedeemStatus, 'ok'>, string> = {
  short: 'まだ 交換できませんでした。歩いた 記録が とどいてから、もう一度 おためしください',
  sold_out: 'この特典は おわりました。ポイントは へっていません',
  gone: 'この特典は いま 出ていません。ポイントは へっていません',
  changed: '特典の 中身が かわりました。もう一度 見てから えらんでください',
  offline: OFFLINE,
};
const USE_MESSAGE: Record<Exclude<UseStatus, 'ok' | 'used'>, string> = {
  expired: '使える 日を すぎています',
  gone: 'この特典は 見つかりませんでした',
  offline: OFFLINE,
};

/** T-05 お店の 特典（S-11）：ポイントと 交換し、お店で 見せて 使う */
export function CouponsScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const { state, contents, mine } = useUserContents(user.id);
  const [open, setOpen] = useState<{ id: string; view: 'detail' | 'ticket' } | null>(null);

  const coupons = contents.filter((c): c is LiveCoupon => c.kind === 'coupon');
  const points = couponPoints(user);
  const ticket = open?.view === 'ticket' ? mine.find((r) => r.id === open.id) : undefined;
  const detail = open?.view === 'detail' ? coupons.find((c) => c.id === open.id) : undefined;
  // 見ている 間に 運営者が 止めたら 一覧に もどる
  const lost = open !== null && !ticket && !detail;
  useEffect(() => {
    if (lost) setOpen(null);
  }, [lost]);

  if (ticket) return <TicketPage key={ticket.id} userId={user.id} ticket={ticket} onBack={() => setOpen(null)} />;
  if (detail) return <DetailPage key={detail.id} userId={user.id} coupon={detail} points={points} onBack={() => setOpen(null)} onDone={() => setOpen({ id: detail.id, view: 'ticket' })} />;

  const owned = new Set(mine.map((r) => r.id));
  const choices = coupons.filter((c) => !owned.has(c.id));
  const tickets = [...mine].sort((a, b) => Number(a.usedAt !== null) - Number(b.usedAt !== null));

  return (
    <Screen title="お店の 特典" onBack={() => navigate('treasure')}>
      <Heading>お店の 特典</Heading>
      <p className={s.points}>
        <span>使える ポイント</span>
        <strong>{formatSteps(points)}</strong>
      </p>
      {points < pointBalance(user) && <p className={s.lead}>特典には、歩いて ためた ポイントが 使えます。おだいなどで もらった 分は ガチャで 使えます</p>}
      {state === 'loading' && <p className={s.state}>特典を 読んでいます…</p>}
      {state === 'offline' && (
        <div className={s.state} role="alert">
          <p>いま つながりません。{mine.length > 0 && '交換した 特典は 見せられます'}</p>
          <Button variant="secondary" onClick={() => void loadUserContents(user.id, true)}>
            もう一度 つなぐ
          </Button>
        </div>
      )}
      {tickets.length > 0 && (
        <section className={s.section} aria-label="交換した 特典">
          <h2 className={s.sectionTitle}>交換した 特典</h2>
          <div className={s.cards}>
            {tickets.map((r) => (
              <CouponCard key={r.id} body={r.body} state={r.usedAt ? '使いました' : 'お店で 見せる'} faded={r.usedAt !== null} onOpen={() => setOpen({ id: r.id, view: 'ticket' })} />
            ))}
          </div>
        </section>
      )}
      {choices.length > 0 && (
        <section className={s.section} aria-label="えらべる 特典">
          <h2 className={s.sectionTitle}>えらべる 特典</h2>
          <div className={s.cards}>
            {choices.map((c) => (
              <CouponCard key={c.id} body={c.body} state={c.soldOut ? 'おわりました' : `${formatSteps(c.body.cost)}ポイント`} faded={c.soldOut} onOpen={() => setOpen({ id: c.id, view: 'detail' })} />
            ))}
          </div>
        </section>
      )}
      {state === 'ready' && choices.length === 0 && <p className={s.state}>{tickets.length > 0 ? 'ほかの 特典は いま ありません' : 'いま 出ている 特典は ありません'}</p>}
    </Screen>
  );
}

function DetailPage({ userId, coupon, points, onBack, onDone }: { userId: string; coupon: LiveCoupon; points: number; onBack: () => void; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const { cost } = coupon.body;
  const enough = points >= cost && !coupon.soldOut;

  const redeem = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    const { status } = await redeemCoupon(userId, coupon);
    sending.current = false;
    if (status === 'ok') {
      onDone();
      return;
    }
    setBusy(false);
    setAsking(false);
    setError(REDEEM_MESSAGE[status]);
  };

  return (
    <Screen
      title="特典の 中身"
      onBack={onBack}
      backLabel="一覧"
      footer={enough && <Button onClick={() => setAsking(true)}>ポイントと 交換する</Button>}
      overlay={
        asking && (
          <Dialog label="特典の 交換の 確認" onClose={busy ? () => {} : () => setAsking(false)}>
            <div className={s.confirm}>
              <p className={s.confirmTitle}>
                {formatSteps(cost)}ポイントと
                <br />
                交換しますか？
              </p>
              <p className={s.confirmText}>
                {coupon.body.title}
                {'\n'}交換すると 残りは {formatSteps(points - cost)}ポイント
              </p>
              <div className={s.confirmButtons}>
                <Button disabled={busy} onClick={() => void redeem()}>
                  {busy ? '交換しています…' : '交換する'}
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => setAsking(false)}>
                  交換せずに もどる
                </Button>
              </div>
            </div>
          </Dialog>
        )
      }
    >
      {error && <FieldMessage>{error}</FieldMessage>}
      <CouponDetail body={coupon.body} limited={coupon.limited} soldOut={coupon.soldOut} points={points} />
    </Screen>
  );
}

/** お店で 見せる 画面。使ったら「使いました」に なり、もう一度は 使えない */
function TicketPage({ userId, ticket, onBack }: { userId: string; ticket: Redemption; onBack: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const { body, usedAt } = ticket;
  const expired = usedAt === null && body.endsOn !== null && body.endsOn < dayKey(now());

  const use = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    const { status } = await markCouponUsed(userId, ticket.id);
    sending.current = false;
    setBusy(false);
    setAsking(false);
    setError(status === 'ok' || status === 'used' ? null : USE_MESSAGE[status]);
  };

  return (
    <Screen
      title="お店で 見せる 画面"
      onBack={onBack}
      backLabel="一覧"
      footer={!usedAt && !expired && <Button onClick={() => setAsking(true)}>お店で 使う</Button>}
      overlay={
        asking && (
          <Dialog label="特典を 使う 確認" onClose={busy ? () => {} : () => setAsking(false)}>
            <div className={s.confirm}>
              <p className={s.confirmTitle}>
                いま お店で
                <br />
                使いますか？
              </p>
              <p className={s.confirmText}>使えるのは 1回だけです。{'\n'}お店の人の 前で 押してください</p>
              <div className={s.confirmButtons}>
                <Button disabled={busy} onClick={() => void use()}>
                  {busy ? '送っています…' : 'いま 使う'}
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => setAsking(false)}>
                  まだ 使わない
                </Button>
              </div>
            </div>
          </Dialog>
        )
      }
    >
      {error && <FieldMessage>{error}</FieldMessage>}
      {!usedAt && !expired && <p className={s.how}>{body.how || 'お店の人に この画面を 見せてください'}</p>}
      {expired && <p className={s.shortNote}>使える 日を すぎました</p>}
      <section className={s.ticket} data-used={usedAt !== null || undefined} aria-label="お店で 見せる 特典">
        <ShopMark mark={body.mark} size={72} />
        <h1 className={s.detailTitle}>{body.title}</h1>
        <p className={s.detailShop}>{body.shop}</p>
        {usedAt ? (
          <>
            <p className={s.usedMark}>使いました</p>
            <p className={s.detailPeriod}>{formatDateTime(new Date(usedAt))}に 使いました</p>
          </>
        ) : (
          <>
            <p className={s.ticketCodeLabel}>特典の 番号</p>
            <p className={s.ticketCode}>{ticket.code}</p>
            <p className={s.detailPeriod}>{formatDateTime(new Date(ticket.redeemedAt))}に 交換</p>
          </>
        )}
      </section>
      {body.sample && <SampleNote>見本の 特典です。本物の お店では 使えません</SampleNote>}
    </Screen>
  );
}
