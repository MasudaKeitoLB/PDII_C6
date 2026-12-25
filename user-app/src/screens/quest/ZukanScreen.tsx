import { useState, type CSSProperties } from 'react';
import checkIcon from '../../assets/icon/check.svg';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { EnemySprite } from '../../components/EnemySprite';
import { ItemSprite } from '../../components/ItemSprite';
import { NewsMark } from '../../components/NewsMark';
import pressable from '../../components/pressable.module.css';
import { RowButton } from '../../components/RowButton';
import { Heading, Lead, Screen } from '../../components/Screen';
import { AREAS } from '../../data/areas';
import type { EnemyDef } from '../../data/enemies';
import { itemDef, ITEMS, type ItemDef, type ItemSlot } from '../../data/items';
import { useAppState, useUser } from '../../flow/AppState';
import { now } from '../../lib/dates';
import { END_PASS_NAME } from '../../lib/game';
import { formatSteps } from '../../lib/health';
import { itemCounts, playOf } from '../../lib/play';
import { updatePlay } from '../../lib/store';
import type { EnemyId } from '../../lib/types';
import { allCount, allRoadsReward, claimZukan, pageCount, pageEnemies, rareCount, roadReward, ZUKAN_PAGES, type ZukanPage, type ZukanReward } from '../../lib/zukan';
import { RewardDialog, type Reward } from './RewardDialog';
import s from './quest.module.css';

const KANJI = ['一', '二', '三', '四', '五', '六', '七'];
const pageName = (page: ZukanPage) => (page === 'end' ? END_PASS_NAME : AREAS[page - 1].name);

const SLOTS: { slot: ItemSlot; name: string; mark: string }[] = [
  { slot: 'hat', name: 'ぼうし', mark: '帽' },
  { slot: 'cloth', name: 'きもの', mark: '着' },
  { slot: 'tool', name: 'つえ', mark: '杖' },
  { slot: 'charm', name: 'かざり', mark: '飾' },
];
const ITEM_LIST: readonly ItemDef[] = ITEMS;

type Page = { kind: 'road'; page: ZukanPage } | { kind: 'items'; slot: ItemSlot };
type Detail = { kind: 'enemy'; def: EnemyDef; times: number } | { kind: 'item'; def: ItemDef; times: number };

const isBig = (def: EnemyDef) => def.kind === 'boss' || def.kind === 'ura';

function RoadMark({ page }: { page: ZukanPage }) {
  const color = page === 'end' ? 'var(--color-gold)' : AREAS[page - 1].color;
  return (
    <span className={s.road} style={{ '--thread': color } as CSSProperties} aria-hidden="true">
      {page === 'end' ? '峠' : KANJI[page - 1]}
    </span>
  );
}

/** そろえると もらえる もの。そろうと 受け取る ボタンが 出る */
function RewardCard({ reward, what, onClaim }: { reward: ZukanReward; what: string; onClaim: (r: ZukanReward) => void }) {
  const name = itemDef(reward.item)?.name ?? reward.itemName;
  return (
    <section className={`${s.card} ${s.list} ${reward.done && !reward.got ? s.cardGold : ''}`} aria-label={`そろえると もらえる ${name}`}>
      <p className={s.text}>{what}</p>
      <div className={s.rewardLine}>
        <ItemSprite id={reward.item} size={48} hidden={!reward.got} />
        <p>{name}</p>
      </div>
      {reward.got ? (
        <p className={s.done}>
          <img src={checkIcon} alt="" />
          受け取りました
        </p>
      ) : reward.done ? (
        <Button className={s.claim} aria-label={`${name}を 受け取る`} onClick={() => onClaim(reward)}>
          受け取る
        </Button>
      ) : (
        <p className={s.count}>
          いま {reward.met}体 ／ {reward.total}体
        </p>
      )}
    </section>
  );
}

function EnemyCell({ def, times, onOpen }: { def: EnemyDef; times: number; onOpen: () => void }) {
  const sprite = <EnemySprite id={def.id as EnemyId} scale={isBig(def) ? 0.52 : 1} />;
  const tag = def.kind === 'rare' ? 'レア' : isBig(def) ? 'ボス' : null;
  if (times > 0) {
    return (
      <button type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.cell}`} onClick={onOpen} data-zukan={def.id}>
        {tag && <span className={s.tag}>{tag}</span>}
        <span className={s.picture}>{sprite}</span>
        <span className={s.cellName}>{def.name}</span>
        <span className={s.cellNote}>{formatSteps(times)}回 会った</span>
      </button>
    );
  }
  // まだ 会っていない レアは、名前も 姿も 出さない（世界観.md 6章）
  const secret = def.kind === 'rare';
  return (
    <div className={`${s.cell} ${s.cellYet}`} data-zukan={secret ? 'secret' : def.id} data-yet>
      {tag && <span className={s.tag}>{tag}</span>}
      <span className={s.picture}>{secret ? <span className={s.unknown}>？？？</span> : <span className={s.pale}>{sprite}</span>}</span>
      {!secret && <span className={s.cellName}>{def.name}</span>}
      <span className={s.cellNote}>これから 会える</span>
    </div>
  );
}

function ItemCell({ def, times, onOpen }: { def: ItemDef; times: number; onOpen: () => void }) {
  if (times > 0) {
    return (
      <button type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.cell}`} onClick={onOpen} data-zukan={def.id}>
        <span className={s.picture}>
          <ItemSprite id={def.id} size={76} />
        </span>
        <span className={s.cellName}>{def.name}</span>
        {times > 1 && <span className={s.cellNote}>{formatSteps(times)}こ</span>}
      </button>
    );
  }
  return (
    <div className={`${s.cell} ${s.cellYet}`} data-zukan={def.id} data-yet>
      <span className={s.picture}>
        <ItemSprite id={def.id} size={76} hidden />
      </span>
      <span className={s.cellNote}>これから</span>
    </div>
  );
}

function DetailDialog({ detail, onClose }: { detail: Detail; onClose: () => void }) {
  const { def, times } = detail;
  return (
    <Dialog label={def.name} onClose={onClose}>
      <div className={s.detail}>
        {detail.kind === 'enemy' ? <EnemySprite id={detail.def.id as EnemyId} scale={isBig(detail.def) ? 0.8 : 1.5} /> : <ItemSprite id={def.id} size={128} />}
        <h2 className={s.detailName}>{def.name}</h2>
        <p className={s.detailText}>{def.note}</p>
        <p className={s.count}>{detail.kind === 'enemy' ? `${formatSteps(times)}回 会いました` : `${formatSteps(times)}こ 持っています`}</p>
        <Button onClick={onClose}>とじる</Button>
      </div>
    </Dialog>
  );
}

/**
 * T-04 図鑑（S-16）：会った 敵 100体と、手に入れたもの。
 * 表紙（道の 一覧）から 1ページずつ 開くので、いちどに 出す 絵は 14体まで（100体でも 軽く 開く）
 */
export function ZukanScreen() {
  const { navigate } = useAppState();
  const user = useUser();
  const play = playOf(user);
  const { seen } = user.game;
  const [page, setPage] = useState<Page | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [reward, setReward] = useState<Reward | null>(null);
  const counts = itemCounts(play);

  const claim = (r: ZukanReward) => {
    updatePlay(user.id, (p, u) => claimZukan(p, u.game.seen, r.gainId, now()));
    setReward({ title: '図鑑が そろいました', item: r.item, itemName: r.itemName });
  };
  const overlay = reward ? (
    <RewardDialog reward={reward} onClose={() => setReward(null)} />
  ) : (
    detail && <DetailDialog detail={detail} onClose={() => setDetail(null)} />
  );

  if (page?.kind === 'road') {
    const list = pageEnemies(page.page);
    const count = pageCount(page.page, seen);
    const thread = roadReward(page.page, seen, play);
    return (
      // key：ページを かえたら いちばん上から 見せる
      <Screen key={`road-${page.page}`} title={`図鑑 ${pageName(page.page)}`} onBack={() => setPage(null)} overlay={overlay}>
        <Heading className={s.heading}>{pageName(page.page)}</Heading>
        <Lead className={s.lead}>
          会えた 敵 {count.met}体 ／ {count.total}体
        </Lead>
        {thread && <RewardCard reward={thread} what="ふつうの 敵 12体に 会うと もらえます" onClaim={claim} />}
        <ul className={s.grid}>
          {list.map((def) => {
            const times = seen[def.id as EnemyId] ?? 0;
            return (
              <li key={def.id}>
                <EnemyCell def={def} times={times} onOpen={() => setDetail({ kind: 'enemy', def, times })} />
              </li>
            );
          })}
        </ul>
      </Screen>
    );
  }

  if (page?.kind === 'items') {
    const name = SLOTS.find((x) => x.slot === page.slot)!.name;
    const list = ITEM_LIST.filter((i) => i.slot === page.slot);
    return (
      <Screen key={`items-${page.slot}`} title={`図鑑 ${name}`} onBack={() => setPage(null)} overlay={overlay}>
        <Heading className={s.heading}>{name}</Heading>
        <Lead className={s.lead}>
          集めた もの {list.filter((i) => counts[i.id] > 0).length}こ ／ {list.length}こ
        </Lead>
        <ul className={s.grid}>
          {list.map((def) => (
            <li key={def.id}>
              <ItemCell def={def} times={counts[def.id] ?? 0} onOpen={() => setDetail({ kind: 'item', def, times: counts[def.id] ?? 0 })} />
            </li>
          ))}
        </ul>
      </Screen>
    );
  }

  const all = allCount(seen);
  const rare = rareCount(seen);
  const staff = allRoadsReward(seen, play);
  return (
    <Screen key="cover" title="図鑑" onBack={() => navigate('treasure')} overlay={overlay}>
      <Heading className={s.heading}>図鑑</Heading>
      <div className={s.totals}>
        <p>
          会えた 敵 {all.met}体 ／ {all.total}体
        </p>
        <p>
          レア {rare.met}／{rare.total}
        </p>
      </div>
      <section className={s.section} aria-label="敵">
        <h2 className={s.sectionTitle}>会えた 敵</h2>
        <div className={`${s.list} ${s.rows}`}>
          {ZUKAN_PAGES.map((p) => {
            const c = pageCount(p, seen);
            const r = roadReward(p, seen, play);
            return (
              <RowButton
                key={p}
                icon={
                  <NewsMark show={r !== null && r.done && !r.got}>
                    <RoadMark page={p} />
                  </NewsMark>
                }
                label={pageName(p)}
                value={`${c.met}/${c.total}`}
                onClick={() => setPage({ kind: 'road', page: p })}
              />
            );
          })}
        </div>
        <RewardCard reward={staff} what="七つの 道の 98体に 会うと もらえます" onClaim={claim} />
      </section>
      <section className={s.section} aria-label="手に入れた もの">
        <h2 className={s.sectionTitle}>手に入れた もの</h2>
        <div className={s.list}>
          {SLOTS.map(({ slot, name, mark }) => {
            const list = ITEM_LIST.filter((i) => i.slot === slot);
            return (
              <RowButton
                key={slot}
                icon={
                  <span className={s.road} style={{ '--thread': 'var(--color-white)' } as CSSProperties} aria-hidden="true">
                    {mark}
                  </span>
                }
                label={name}
                value={`${list.filter((i) => counts[i.id] > 0).length}/${list.length}`}
                onClick={() => setPage({ kind: 'items', slot })}
              />
            );
          })}
        </div>
      </section>
    </Screen>
  );
}
