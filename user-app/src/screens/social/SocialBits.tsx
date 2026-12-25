import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import crossIcon from '../../assets/icon/cross.svg';
import checkIcon from '../../assets/icon/check.svg';
import heroSmall from '../../assets/sprite/hero-small.svg';
import { Button } from '../../components/Button';
import { Chevron } from '../../components/Chevron';
import { FieldMessage } from '../../components/FieldMessage';
import { Hero } from '../../components/Hero';
import pressable from '../../components/pressable.module.css';
import { Heading, Lead, Screen } from '../../components/Screen';
import { itemDef } from '../../data/items';
import { useAppState } from '../../flow/AppState';
import type { HeroPose } from '../../lib/battle';
import { formatMonthDay, formatTime, isSameDay, addDays, now } from '../../lib/dates';
import type { Look } from '../../lib/play';
import { loadSocial, socialAct, type SocialAction, type SocialReply, type SocialView } from '../../lib/social';
import type { DemoArgs } from '../../lib/socialDemo';
import type { SocialHome, SocialLook, SocialPerson } from '../../lib/socialParse';
import { codeGroups, CODE_LENGTH } from '../../lib/socialRules';
import { playSound } from '../../lib/sound';
import s from './social.module.css';

// ---------- 画面の わく ----------

export type ReadyView = SocialView & { userId: string; home: SocialHome };
export const isReady = (view: SocialView): view is ReadyView => view.home !== null && view.userId !== null && view.phase !== 'expired' && view.phase !== 'unavailable';

type ScreenProps = ComponentProps<typeof Screen>;

/** みんなの 画面の わく。見本で 動いているときは「見本」、つながらないときは 前の 記録だと 分かる 知らせを 上に 出す */
export function SocialScreen({ view, children, ...props }: ScreenProps & { view: SocialView }) {
  return (
    <Screen {...props}>
      {view.demo && <p className={props.onBack ? `${s.demoTag} ${s.demoTagBeside}` : s.demoTag}>見本の 相手です</p>}
      {view.phase === 'offline' && view.home && view.userId && (
        <div className={s.offlineNote} role="status">
          <p>いまは つながりません。前に 受けとった 記録を 見せています</p>
          <button type="button" className={`${pressable.pressable} ${pressable.shallow} ${s.smallButton}`} onClick={() => view.userId && void loadSocial(view.userId)}>
            もう一度 ためす
          </button>
        </div>
      )}
      {children}
    </Screen>
  );
}

/** 記録が まだ ないとき（読みこみ中・圏外・入りなおし・使えない）の 画面 */
export function SocialWait({ view, title, onBack }: { view: SocialView; title: string; onBack: () => void }) {
  const { navigate } = useAppState();
  const [trying, setTrying] = useState(false);
  const again = async () => {
    if (!view.userId || trying) return;
    setTrying(true);
    await loadSocial(view.userId);
    setTrying(false);
  };

  if (view.phase === 'expired') {
    return (
      <Screen
        key="expired"
        title={title}
        onBack={onBack}
        footer={
          <Button withArrow onClick={() => navigate('login-name')}>
            お名前を 入れなおす
          </Button>
        }
      >
        <Heading>
          もう一度
          <br />
          お名前を 入れてください
        </Heading>
        <Lead>長いあいだ 使わなかったときなどに、ほかの人に 使われないように 確かめています</Lead>
        <Lead>歩いた 記録は 消えません</Lead>
      </Screen>
    );
  }
  if (view.phase === 'unavailable') {
    return (
      <Screen key="unavailable" title={title} onBack={onBack} footer={<Button onClick={onBack}>もどる</Button>}>
        <Heading>
          いまは
          <br />
          使えません
        </Heading>
        <Lead>ほかの人と つながる 準備が できていません。施設の 人に 声を かけてください</Lead>
        <Lead>歩くことと 冒険は これまでどおり 使えます</Lead>
      </Screen>
    );
  }
  if (view.phase === 'offline') {
    return (
      <Screen
        key="offline"
        title={title}
        onBack={onBack}
        footer={
          <Button onClick={again} disabled={trying}>
            {trying ? 'つないでいます…' : 'もう一度 ためす'}
          </Button>
        }
      >
        <Heading>
          いまは
          <br />
          つながりません
        </Heading>
        <Lead>電波の よい 所で もう一度 ためしてください</Lead>
        <Lead>歩いた 記録は この スマホに 残っています</Lead>
      </Screen>
    );
  }
  return (
    <Screen key="loading" title={title} onBack={onBack}>
      <Heading>{title}</Heading>
      <div role="status">
        <Lead>読んでいます…</Lead>
      </div>
    </Screen>
  );
}

// ---------- ボタンの 返事 ----------

const COMMON: Record<string, string> = {
  offline: 'つながりませんでした。もう一度 押してください',
  gone: 'いまは できません。前の 画面に もどって 見なおしてください',
};

/** ボタンを 押して 送る。ok でない 返事は message に 文で 出す（status ごとの 文は texts で わたす） */
export function useAct(userId: string) {
  const [message, setMessage] = useState<string | null>(null);
  const act = async (name: SocialAction, args: DemoArgs = {}, texts: Record<string, string> = {}): Promise<SocialReply> => {
    setMessage(null);
    const reply = await socialAct(userId, name, args);
    if (reply.status !== 'ok' && reply.status !== 'busy') setMessage(texts[reply.status] ?? COMMON[reply.status] ?? COMMON.gone);
    return reply;
  };
  return { act, message, setMessage };
}

export function ActMessage({ children }: { children: string | null }) {
  return children ? <FieldMessage>{children}</FieldMessage> : null;
}

// ---------- 相手 ----------

/** Hero に 着がえ（look）が 入ったら、そのまま 着て 出る。まだ 受けとらない 版では 今の 絵の まま */
const LookHero: (props: { pose: HeroPose; look?: Look }) => JSX.Element = Hero;

export function DressedHero({ look, pose = 'stand' }: { look: SocialLook; pose?: HeroPose }) {
  return <LookHero pose={pose} look={{ ...look, changedAt: null }} />;
}

/** 着ている ものの 名前（知らない ものは 出さない） */
export function lookNames(look: SocialLook): string[] {
  return [look.hat, look.cloth, look.tool].flatMap((id) => (id ? (itemDef(id)?.name ?? []) : []));
}

/** 相手の 行：押すと その人の 画面へ */
export function PersonRow({ person, note, onClick }: { person: SocialPerson; note?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className={`${pressable.pressable} ${pressable.shallow} ${s.person}`}
      onClick={() => {
        onClick();
        playSound('tap');
      }}
    >
      <span className={s.face} aria-hidden="true">
        <img src={heroSmall} alt="" />
      </span>
      <span className={s.personText}>
        <span className={s.personName}>{person.nickname}</span>
        <span className={s.personNote}>{note ?? `レベル ${person.level}`}</span>
      </span>
      <Chevron className={s.personArrow} />
    </button>
  );
}

/** 相手の すがた（大きく） */
export function Portrait({ person }: { person: SocialPerson }) {
  const names = lookNames(person.look);
  return (
    <section className={s.portrait} aria-label={`${person.nickname}さんの すがた`}>
      <span className={s.portraitScene} aria-hidden="true">
        <DressedHero look={person.look} />
      </span>
      <div className={s.portraitText}>
        <p className={s.portraitName}>{person.nickname}</p>
        <p className={s.levelBadge}>レベル {person.level}</p>
        {names.length > 0 && <p className={s.portraitLook}>{names.join('・')}</p>}
      </div>
    </section>
  );
}

// ---------- 見えるもの・見えないもの ----------

export function SeenList({ shown, hidden }: { shown: string[]; hidden: string[] }) {
  const part = (title: string, icon: string, items: string[], className: string) => (
    <section className={`${s.seen} ${className}`} aria-label={title}>
      <h2 className={s.seenTitle}>
        <img src={icon} alt="" />
        {title}
      </h2>
      <ul className={s.seenItems}>
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </section>
  );
  return (
    <div className={s.seenList}>
      {part('相手に 見えるもの', checkIcon, shown, s.seenOn)}
      {part('相手に 見えないもの', crossIcon, hidden, s.seenOff)}
    </div>
  );
}

// ---------- 番号 ----------

/** 番号を 3けたずつ 大きく 出す */
export function CodeText({ code }: { code: string }) {
  return (
    <p className={s.code} aria-label={[...code].join(' ')}>
      {codeGroups(code).map((group, i) => (
        <span key={i}>{group}</span>
      ))}
    </p>
  );
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** 番号を 入れる 数字の ボタン（パソコンの キーでも 入る） */
export function CodePad({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const add = (d: string) => value.length < CODE_LENGTH && onChange(value + d);
  const back = () => onChange(value.slice(0, -1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) add(e.key);
      else if (e.key === 'Backspace') back();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const key = (label: ReactNode, onClick: () => void, className = '', name?: string) => (
    <button
      key={name ?? String(label)}
      type="button"
      className={`${pressable.pressable} ${pressable.shallow} ${s.key} ${className}`}
      aria-label={name}
      onClick={() => {
        onClick();
        playSound('tap');
      }}
    >
      {label}
    </button>
  );
  return (
    <>
      <p className={s.slots} role="status" aria-label={value ? `いま ${[...value].join(' ')}` : 'まだ 入っていません'}>
        {[0, 1, 2].map((g) => (
          <span key={g} className={s.slotGroup}>
            {[0, 1, 2].map((i) => {
              const at = g * 3 + i;
              return (
                <span key={i} className={s.slot} data-next={at === value.length || undefined}>
                  {value[at] ?? ''}
                </span>
              );
            })}
          </span>
        ))}
      </p>
      <div className={s.keys} role="group" aria-label="数字">
        {KEYS.map((d) => key(d, () => add(d)))}
        {key('消す', back, s.keyBack, '1つ 消す')}
        {key('0', () => add('0'))}
      </div>
    </>
  );
}

// ---------- そのほか ----------

/** 1文字の しるし（入口や 行の 左） */
export function Mark({ children }: { children: string }) {
  return (
    <span className={s.mark} aria-hidden="true">
      {children}
    </span>
  );
}

/** ありがとうの 日時：きょう 10:05／きのう 10:05／12月3日 */
export function thanksTime(at: string, today: Date = now()): string {
  const d = new Date(at);
  if (isSameDay(d, today)) return `きょう ${formatTime(d)}`;
  if (isSameDay(d, addDays(today, -1))) return `きのう ${formatTime(d)}`;
  return formatMonthDay(d);
}

/** おわりの 画面（送りました・つながりました など） */
export function DoneScreen({ view, title, heading, children, buttons, person, pose = 'cheer' }: { view: SocialView; title: string; heading: ReactNode; children?: ReactNode; buttons: ReactNode; person?: SocialPerson; pose?: HeroPose }) {
  return (
    <SocialScreen key="done" view={view} title={title} background="kinari" footer={buttons}>
      <div className={s.doneScene} aria-hidden="true">
        <DressedHero look={person?.look ?? { hat: null, cloth: null, tool: null }} pose={pose} />
      </div>
      <div className={s.done}>
        <Heading>{heading}</Heading>
        {children}
      </div>
    </SocialScreen>
  );
}
