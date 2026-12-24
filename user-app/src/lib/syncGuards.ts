// 端末に 残した「まだ サーバーに 送っていない 変更」（hoho.sync.v1）を 読むときの 形の 確かめ（L-04）。
// 中身が こわれた ものだけを 除き、こわれていない 変更は かならず 残す（歩数を なくさない ことを 先に 考える）。
// そのため、知らない 項目が 足されていても 通し、値の 大きさ（上限 など）は サーバーに まかせる。

import type { ChangeBody, OutboxItem } from './outbox.ts';
import type { RegisterPayload, WireGame } from './syncMerge.ts';
import type { Gender, ShareTarget, TextSize } from './types.ts';

// 種類を ふやしたとき ここが 型の エラーに なるように、名前を ぜんぶ 書く
const TARGETS: Record<ShareTarget, true> = { facility: true, careManager: true };
const GENDERS: Record<Gender, true> = { female: true, male: true, unanswered: true };
const SIZES: Record<TextSize, true> = { normal: true, large: true, xlarge: true };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isTextOrNone = (v: unknown) => v === null || v === undefined || isText(v);
const isKey = (table: object, v: unknown) => isText(v) && Object.prototype.hasOwnProperty.call(table, v);
const isTime = (v: unknown) => isText(v) && !Number.isNaN(Date.parse(v));
const isDay = (v: unknown) => isText(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);

function isWireGame(v: unknown): v is WireGame {
  if (!isObject(v) || !isObject(v.seen)) return false;
  return [v.seed, v.totalSteps, v.lap, v.pos, v.level, v.exp, v.points, ...Object.values(v.seen)].every(isNumber);
}

/** 名前・呼び名・身長・体重・文字の大きさ（登録と 変更で 同じ） */
function hasProfileBase(v: unknown): v is Record<string, unknown> {
  return isObject(v) && isText(v.name) && isText(v.nickname) && isNumber(v.heightCm) && isNumber(v.weightKg) && isKey(SIZES, v.textSize);
}

/** 登録が すむまで 持っておく 送る中身 */
export function isRegisterPayload(v: unknown): v is RegisterPayload {
  if (!isObject(v) || !hasProfileBase(v.profile) || !isObject(v.shares)) return false;
  const p = v.profile;
  const shares = v.shares;
  return (
    isDay(p.birthday) &&
    (p.letter === null || isText(p.letter)) &&
    isKey(GENDERS, p.gender) &&
    isNumber(p.dailyGoalSteps) &&
    isTextOrNone(p.facilityId) &&
    isTextOrNone(p.careManagerId) &&
    Object.keys(TARGETS).every((t) => {
      const s = shares[t];
      return isObject(s) && typeof s.agreed === 'boolean' && isTime(s.changedAt);
    }) &&
    isWireGame(v.game) &&
    isTime(v.registeredAt)
  );
}

export function isChangeBody(v: unknown): v is ChangeBody {
  if (!isObject(v)) return false;
  switch (v.type) {
    case 'day':
      return isDay(v.date) && isNumber(v.steps) && v.steps >= 0 && isTime(v.at);
    case 'game':
      return isWireGame(v.game) && isTime(v.at);
    case 'profile':
      return hasProfileBase(v.profile) && isTime(v.changedAt);
    case 'goal':
      return isNumber(v.dailyGoalSteps) && isTime(v.changedAt);
    case 'share':
      return isKey(TARGETS, v.target) && typeof v.agreed === 'boolean' && isTime(v.changedAt);
    default:
      return false;
  }
}

/** 送信待ちの 1件。だれの 分かは 呼ぶ側で 確かめる */
export function isOutboxItem(v: unknown): v is OutboxItem {
  return isObject(v) && isText(v.key) && isText(v.userId) && isNumber(v.rev) && isChangeBody(v.body);
}
