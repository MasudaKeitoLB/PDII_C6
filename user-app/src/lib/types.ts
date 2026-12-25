import type { EnemyId } from '../data/enemies.ts';
import type { PlayState } from './play.ts';

export type Gender = 'female' | 'male' | 'unanswered';

export interface Birthday {
  year: number | null;
  month: number | null;
  day: number | null;
}

export interface CompleteBirthday {
  year: number;
  month: number;
  day: number;
}

/** 文字の大きさ（M-02 / N-01）。ふつう・大きい・とても大きい の3段階 */
export type TextSize = 'normal' | 'large' | 'xlarge';

/** 利用者登録（M-01）で決める内容 */
export interface Profile {
  name: string;
  birthday: CompleteBirthday;
  /** ログインの安全性（N-13）：好きなローマ字1文字（16章で採用）。使わない設定のときは null */
  letter: string | null;
  nickname: string;
  gender: Gender;
  heightCm: number;
  weightKg: number;
  dailyGoalSteps: number;
}

/** 管理者側との共有（M-14）の同意の記録 */
export interface ShareConsent {
  agreed: boolean;
  decidedAt: string;
}

/** 記録を見せる相手（M-14）：施設のスタッフ と 担当のケアマネージャー */
export type ShareTarget = 'facility' | 'careManager';

/** 相手ごとの 見せる／見せない と、変えた日時（12章「共有と同意の記録」） */
export interface ShareState {
  agreed: boolean;
  changedAt: string;
}

/** 敵の id（敵100体の表 src/data/enemies.ts から決まる） */
export type { EnemyId };

/** 立ち止まって開いたときに まとめて見せる、歩いた分の冒険（16章：成果だけを画面に表示） */
export interface PendingAdventure {
  steps: number;
  /** たおした敵（会った順）。たおしたボスも ここに入る */
  enemies: EnemyId[];
  exp: number;
  points: number;
  fromLevel: number;
  toLevel: number;
  /** いま戦っている途中のボス（left：のこりの歩数、total：はじめの歩数）。戦っていなければ null */
  boss: { id: EnemyId; left: number; total: number } | null;
  /**
   * この成果を 作りはじめた ときに 戦っていた ボスと、その ときの のこりの歩数（戦闘の HPバーを「前の残り → 今の残り」で 見せる）。
   * 戦っていなければ null。古い記録には 無いので 任意の項目にし、normalizeGame で うめる
   */
  bossBefore?: { id: EnemyId; left: number; total: number } | null;
  /**
   * この成果を 作りはじめた ときの 位置（巡りの中の歩数）。戦闘の 場面を その道に するため
   * （次の巡りを はじめると 位置は 0 に もどるが、成果は 年こしの峠の ものの ままに する）。
   * 古い記録には 無いので 任意の項目にし、normalizeGame で「いまの位置 − 成果の歩数」で うめる
   */
  fromPos?: number;
  /** 今回 こえたエリアの番号 */
  clearedAreas: number[];
  /** 今回 会えたレア */
  rares: EnemyId[];
}

/**
 * ゲームの記録（12章）：本人だけが見る。
 * いまのエリア・ボスの残り・次の敵・次の出会いまでの歩数は、pos と seed から計算で出す（保存しない）。
 */
export interface GameState {
  /** 記録の形の番号（古い形は normalizeGame で この形に直す） */
  v: 3;
  /** 出会う敵を決める種（人ごとに ちがう） */
  seed: number;
  /** 今までに歩いた歩数の合計 */
  totalSteps: number;
  /** 何巡り目か（1から） */
  lap: number;
  /** いまの巡りの中で 進んだ歩数（0 が エリア1の入口） */
  pos: number;
  /** レベルと、いまのレベルの中で たまった経験値（totalSteps から決まる。画面とサーバーのために残す） */
  level: number;
  exp: number;
  points: number;
  /** 敵ごとの 会った回数（レアの記録も ここ） */
  seen: Partial<Record<EnemyId, number>>;
  pending: PendingAdventure | null;
}

/** 利用者（サーバーに置く 利用者情報・日ごとの記録・ゲームの記録・共有の記録） */
export interface AppUser extends Profile {
  id: string;
  /** 名前順に並べるときの よみがな（管理者画面）。わからないときは null */
  kana: string | null;
  /** 介護レベル（管理者側が登録する・12章）。未登録は null */
  careLevel: string | null;
  facilityId: string;
  /** 担当のケアマネージャー（管理者側のアカウントID） */
  careManagerId: string | null;
  /** サーバーから取得した 担当ケアマネージャーの名前（表示用） */
  careManagerName?: string | null;
  /** サーバーから取得した 施設の名前（表示用） */
  facilityName?: string | null;
  shares: Record<ShareTarget, ShareState>;
  textSize: TextSize;
  /** 日ごとの歩数（日付 YYYY-MM-DD → 歩数） */
  days: Record<string, number>;
  /** 最後に記録を受け取った日時（N-19） */
  lastSyncAt: string | null;
  /**
   * 1日の目標歩数を 最後に 変えた日時（本人が この端末で 変えた／サーバーから 取りこんだ）。
   * 管理者も 目標を 変えるので、サーバーの 目標の 変更日時と くらべて あとのほうを残す。前の版の 記録には ない
   */
  goalChangedAt?: string | null;
  /** 名前・呼び名・身長・体重・文字の大きさを 最後に 変えた日時（goalChangedAt と 同じ 使い方）。前の版の 記録には ない */
  profileChangedAt?: string | null;
  /**
   * この端末で 歩いた分の うち、もう days と game に 入れた歩数（日付 → 歩数）。サーバーと つながっている人だけ。
   * 送る分の 台帳（syncQueue の localDays）に ここを 追いつかせるので、同じ歩数を 2回 入れない（H-03）
   */
  ownDays?: Record<string, number>;
  game: GameState;
  /** サブMVPの 遊びの記録。前の版の 記録には ない（読むときは lib/play.ts の playOf を 使う） */
  play?: PlayState;
  /** その日の 目標歩数（日付 → 歩数）。あとで 目標を 変えても、過ぎた日の「達成」が 消えないように 残す（M-09） */
  dayGoals?: Record<string, number>;
  registeredAt: string;
  /** デモ用のサンプルの利用者 */
  sample: boolean;
}

export interface LoginCredentials {
  name: string;
  birthday: CompleteBirthday;
  letter: string | null;
}

export type AdminRole = 'staff' | 'careManager';

/** 管理者側のアカウント（運営者が発行する・M-15） */
export interface AdminAccount {
  /** ログインに使うアカウントID */
  id: string;
  /** デモ用の仮パスワード（サーバー認証では ブラウザに持たない） */
  password?: string;
  name: string;
  role: AdminRole;
  /** 画面に出す 所属 */
  organization: string;
  facilityId: string;
}
