// ガチャ（S-07）。ポイントで 引く くじ。お金は 使わない。
// 1回の ねだん・出やすさ・かならず 出る 回数・もどす ポイントは まだ チームで 決めていない「案」。変えるときは 下の 定数だけを 直す
// （画面の 数字と ことばも ここから 作るので、表示と 中身が ずれない）。
// このファイルは React・絵・保存を 知らない（node --test で そのまま 読む）。

import { ITEMS, itemDef, type ItemDef } from '../data/items.ts';
import { addBonus, addGains, spendPoints, type PlayState } from './play.ts';

export type Rarity = ItemDef['rarity'];

/** 1回の ねだん（ポイント）。ふつうの 敵 3体ぶん（案） */
export const GACHA_COST = 30;
/** もう 持っている ものが 出たときに もどす ポイント（案） */
export const GACHA_REFUND = 10;
/** めずらしいものは、この 回数までに かならず 1回は 出る（案） */
export const GACHA_PITY = 20;
/** 出やすさ（案）。10回に 何回と 言える 数に する。合計は 1 */
export const GACHA_RATES: Readonly<Record<Rarity, number>> = { 1: 0.7, 2: 0.2, 3: 0.1 };

export const RARITY_LABEL: Readonly<Record<Rarity, string>> = { 1: 'よく 出るもの', 2: 'ときどき 出るもの', 3: 'めずらしいもの' };

const ALL_ITEMS: readonly ItemDef[] = ITEMS;
/** ガチャから 出る もの */
export const GACHA_ITEMS: readonly ItemDef[] = ALL_ITEMS.filter((i) => i.from.includes('gacha'));

export interface GachaOdds {
  rarity: Rarity;
  /** つぎの 1回で この 出やすさの ものが 出る 確率（0〜1） */
  rate: number;
  items: readonly ItemDef[];
}

/**
 * つぎの 1回の 確率の 表（画面に 出すのも、引くのも この 表）。合計は いつも 1。
 * since：めずらしいものが 出てから 何回 引いたか。かならず 出る 回では めずらしいものだけに なる。
 * ものが 1つも ない 出やすさは 表に 出さず、その分を ほかへ 同じ 割合で 分ける
 */
export function gachaOdds(since = 0, items: readonly ItemDef[] = GACHA_ITEMS): GachaOdds[] {
  const rows = ([1, 2, 3] as const).map((rarity) => ({ rarity, items: items.filter((i) => i.rarity === rarity) })).filter((r) => r.items.length > 0);
  const sure = since >= GACHA_PITY - 1 && rows.some((r) => r.rarity === 3);
  const weight = (rarity: Rarity) => (sure ? Number(rarity === 3) : GACHA_RATES[rarity]);
  const total = rows.reduce((sum, r) => sum + weight(r.rarity), 0);
  return rows.map((r) => ({ ...r, rate: weight(r.rarity) / total })).filter((r) => r.rate > 0);
}

/** 「10回に 7回くらい」。10回に 1回より 少ないときは「20回に 1回くらい」 */
export function rateWords(rate: number): string {
  if (rate >= 1) return 'かならず';
  const inTen = Math.round(rate * 10);
  return inTen >= 1 ? `10回に ${inTen}回くらい` : `${Math.round(1 / rate)}回に 1回くらい`;
}

/** 「70%」 */
export function ratePercent(rate: number): string {
  return `${Math.round(rate * 1000) / 10}%`;
}

/** めずらしいものが 出てから 何回 引いたか。2つの端末で 引いた分も 合わせて 数える（保存は しない） */
export function pullsSinceRare(play: PlayState): number {
  let since = 0;
  for (const g of play.gains) {
    if (g.from !== 'gacha') continue;
    since = itemDef(g.item)?.rarity === 3 ? 0 : since + 1;
  }
  return since;
}

/** 表の とおりに 1つ えらぶ。同じ 出やすさの 中では どれも 同じ 確率。rand は 0以上1未満の 数を 出す 関数 */
export function pickItem(odds: readonly GachaOdds[], rand: () => number): ItemDef {
  let at = rand();
  // 小数の 計算の ずれで さいごまで 進んでも、表に ある ものから 出す
  const row = odds.find((o) => (at -= o.rate) < 0) ?? odds[odds.length - 1];
  return row.items[Math.floor(rand() * row.items.length)];
}

export interface GachaResult {
  item: ItemDef;
  /** もう 持っていた ときに もどった ポイント。はじめて なら 0 */
  refund: number;
}

const pullKey = (pullId: string) => `gacha:${pullId}`;
const refundKey = (pullId: string) => `gacha-back:${pullId}`;

/** その回の 結果（記録から 読む）。まだ 引いていなければ null */
export function gachaResult(play: PlayState, pullId: string): GachaResult | null {
  const gain = play.gains.find((g) => g.id === pullKey(pullId));
  const item = gain && itemDef(gain.item);
  return item ? { item, refund: play.points.find((e) => e.id === refundKey(pullId))?.points ?? 0 } : null;
}

/**
 * 1回 引く。ポイントを へらす・ものを 足す・同じものなら ポイントを もどす を まとめて した 記録を 返す。
 * pullId は「この 1回」の しるし。足りないときと、同じ pullId で もう 引いたとき（二度押し）は 何も 変えない
 */
export function pullGacha(play: PlayState, earned: number, pull: { pullId: string; at: string }, rand: () => number, items: readonly ItemDef[] = GACHA_ITEMS): PlayState {
  const odds = gachaOdds(pullsSinceRare(play), items);
  if (odds.length === 0) return play;
  const id = pullKey(pull.pullId);
  const item = pickItem(odds, rand);
  const paid = spendPoints(play, earned, { id, at: pull.at, kind: 'gacha', cost: GACHA_COST, ref: item.id });
  if (!paid) return play;
  const owned = play.gains.some((g) => g.item === item.id);
  const got = addGains(paid, [{ id, at: pull.at, item: item.id, from: 'gacha' }]);
  return owned ? addBonus(got, { id: refundKey(pull.pullId), at: pull.at, points: GACHA_REFUND, ref: id }) : got;
}
