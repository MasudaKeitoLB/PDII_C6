// 広告・特典の 見た目。利用者の 画面と、運営者が 公開する前に 確かめる 画面（AdminPcContentsScreen）で 同じ ものを 使う。
import { Chevron } from '../../components/Chevron';
import { FieldMessage } from '../../components/FieldMessage';
import pressable from '../../components/pressable.module.css';
import { hostOf, periodText, type AdBody, type CouponBody } from '../../lib/content';
import { formatSteps } from '../../lib/health';
import { ShopMark } from './ShopMark';
import s from './content.module.css';

export const AD_LABEL = 'お店からの お知らせ（広告）';

/** 本物の お店では ない ことを 書く */
export function SampleNote({ children = 'これは 見本です。本物の お店では ありません' }: { children?: string }) {
  return <p className={s.sample}>{children}</p>;
}

/** ホームの 下の 広告枠。押すと 中身を 大きく 見せる（いきなり 外の ページへ 行かない） */
export function AdCard({ body, onOpen }: { body: AdBody; onOpen?: () => void }) {
  return (
    <section className={s.adSlot} aria-label={AD_LABEL}>
      <p className={s.adLabel}>{AD_LABEL}</p>
      <button type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.card}`} onClick={onOpen}>
        <ShopMark mark={body.mark} size={48} />
        <span className={s.cardText}>
          <span className={s.cardTitle}>{body.title}</span>
          <span className={s.cardShop}>{body.shop}</span>
        </span>
        <Chevron />
      </button>
    </section>
  );
}

/** 広告を 大きく 見せる 中身 */
export function AdDetail({ body }: { body: AdBody }) {
  const period = periodText(body);
  return (
    <div className={s.detail}>
      <p className={s.adLabel}>{AD_LABEL}</p>
      <ShopMark mark={body.mark} size={96} />
      <h1 className={s.detailTitle}>{body.title}</h1>
      <p className={s.detailShop}>{body.shop}</p>
      <p className={s.detailText}>{body.text}</p>
      {period && <p className={s.detailPeriod}>{period}</p>}
      {body.sample && <SampleNote />}
      {body.url && (
        <div className={s.link}>
          <a className={`${pressable.pressable} ${s.linkButton}`} href={body.url} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer">
            お店の ページを ひらく
          </a>
          <p className={s.linkHost}>
            歩歩の 外の ページ（<span>{hostOf(body.url)}</span>）が ひらきます
          </p>
        </div>
      )}
    </div>
  );
}

/** 特典の 一覧の 1つ。state：右下に 出す ようす */
export function CouponCard({ body, state, faded = false, onOpen }: { body: CouponBody; state: string; faded?: boolean; onOpen?: () => void }) {
  return (
    <button type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.card}`} data-faded={faded || undefined} onClick={onOpen}>
      <ShopMark mark={body.mark} size={48} />
      <span className={s.cardText}>
        <span className={s.cardTitle}>{body.title}</span>
        <span className={s.cardShop}>{body.shop}</span>
        <span className={s.cardState}>{state}</span>
      </span>
      <Chevron />
    </button>
  );
}

/** 特典を 大きく 見せる 中身。points：いま 使える ポイント（足りないときの 文に 使う） */
export function CouponDetail({ body, limited, soldOut, points }: { body: CouponBody; limited: boolean; soldOut: boolean; points: number | null }) {
  const period = periodText(body);
  return (
    <div className={s.detail}>
      <ShopMark mark={body.mark} size={96} />
      <h1 className={s.detailTitle}>{body.title}</h1>
      <p className={s.detailShop}>{body.shop}</p>
      <p className={s.cost}>
        <strong>{formatSteps(body.cost)}</strong> ポイントと 交換
      </p>
      <p className={s.detailText}>{body.text}</p>
      {(period || limited) && (
        <p className={s.detailPeriod}>
          {[period, limited ? '数に 限りが あります' : null].filter(Boolean).join('。')}
        </p>
      )}
      {body.sample && <SampleNote>これは 見本です。本物の お店では 使えません</SampleNote>}
      {soldOut ? (
        <FieldMessage>この特典は おわりました</FieldMessage>
      ) : (
        points !== null && points < body.cost && <p className={s.shortNote}>いま 使えるのは {formatSteps(points)}ポイントです。歩いて たまったら 交換できます</p>
      )}
    </div>
  );
}
