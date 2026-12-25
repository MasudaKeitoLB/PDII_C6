import { useEffect, useState } from 'react';
import { Button } from '../../components/Button';
import { ChoiceGroup } from '../../components/ChoiceGroup';
import { Dialog } from '../../components/Dialog';
import pressable from '../../components/pressable.module.css';
import { ProgressBar } from '../../components/ProgressBar';
import { RowButton } from '../../components/RowButton';
import { Heading, Lead, Note } from '../../components/Screen';
import { useAppState, useUser } from '../../flow/AppState';
import { useSocial } from '../../flow/useSocial';
import { formatSteps } from '../../lib/health';
import { playOf } from '../../lib/play';
import { markTemariSeen } from '../../lib/social';
import { parseClubs, parseClubSummary, type Club, type ClubSummary, type SocialPerson } from '../../lib/socialParse';
import { CLUB_GOALS, CLUB_NAMES, clubNameText, codeOk, CODE_LENGTH, SOCIAL_RULES, type ClubGoal, type ClubName } from '../../lib/socialRules';
import { newTemari } from '../../lib/socialSeen';
import { playSound } from '../../lib/sound';
import { PersonPanel, SendThanks } from './PersonPanel';
import { ActMessage, CodePad, CodeText, DressedHero, isReady, Mark, PersonRow, SeenList, SocialScreen, SocialWait, useAct, type ReadyView } from './SocialBits';
import { Temari } from './Temari';
import s from './social.module.css';

type Step =
  | { at: 'top' | 'search' | 'enter' | 'name' | 'goal' | 'open' | 'number' | 'members' | 'thank' }
  | { at: 'join'; club: ClubSummary; from: 'search' | 'enter' }
  | { at: 'make' }
  | { at: 'person'; person: SocialPerson };

interface NewClub {
  name: ClubName | null;
  goal: ClubGoal;
  open: boolean | null;
}

const goalNote = (goal: number) => CLUB_GOALS.find((g) => g.steps === goal)?.note ?? `${formatSteps(goal)}歩で 1つ`;
const WRONG = '番号が ちがうようです';
const JOIN_TEXTS = {
  invalid: WRONG,
  none: 'この 番号の 会は ありません',
  full: `この 会は いっぱいです。${SOCIAL_RULES.clubPeopleMax}人まで 入れます`,
  limit: 'きょうは ここまでです。あしたから また できます',
  already: 'もう 会に 入っています',
};

/** できた てまりを みんなで 喜ぶ（目標に 届いたあと、はじめて 会を 開いたとき） */
function Celebration({ view, club, count, onClose }: { view: ReadyView; club: Club; count: number; onClose: () => void }) {
  const user = useUser();
  useEffect(() => playSound('areaClear'), []);
  const { hat, cloth, tool } = playOf(user).look;
  const looks = [club.members[0]?.look, { hat, cloth, tool }, club.members[1]?.look].filter((x) => x !== undefined);
  return (
    <SocialScreen
      key="celebration"
      view={view}
      title="てまりが できました"
      background="navy"
      footer={
        <Button withArrow onClick={onClose}>
          つぎの てまりへ
        </Button>
      }
    >
      <div className={s.party}>
        <h1 className={s.partyTitle}>てまりが できました</h1>
        <Temari ratio={1} size={184} className={s.partyTemari} />
        <div className={s.partyPeople} aria-hidden="true">
          {looks.map((look, i) => (
            <DressedHero key={i} look={look} pose="cheer" />
          ))}
        </div>
        <p className={s.partyText}>
          {clubNameText(club.name)}の みんなで
          <br />
          {count > 1 ? `${count}つ できました` : `${formatSteps(club.goal)}歩 歩きました`}
        </p>
        <p className={s.partySub}>これまでに できた てまり {club.made}つ</p>
      </div>
    </SocialScreen>
  );
}

/** 会の 画面：いまの てまり・なかま・ありがとう・番号・ぬける */
function ClubTop({ view, club, go, onBack }: { view: ReadyView; club: Club; go: (step: Step) => void; onBack: () => void }) {
  const { act, message } = useAct(view.userId);
  const [leaving, setLeaving] = useState(false);
  const need = SOCIAL_RULES.clubPeopleMin - club.people;
  const started = club.made > 0 || club.steps > 0;
  const name = clubNameText(club.name);
  return (
    <SocialScreen
      key="club"
      view={view}
      title={name}
      onBack={onBack}
      footer={need > 0 ? <Button className={s.wide} onClick={() => go({ at: 'number' })}>会の 番号を 見せる</Button> : <Button className={s.wide} onClick={() => go({ at: 'thank' })}>みんなに ありがとう</Button>}
      overlay={
        leaving && (
          <Dialog label="会を ぬける 確認" onClose={() => setLeaving(false)}>
            <div className={s.confirm}>
              <p className={s.confirmTitle}>{name}を ぬけますか？</p>
              <p className={s.confirmText}>これまでに 歩いた分は、みんなの てまりに 残ります</p>
              <div className={s.confirmButtons}>
                <Button
                  className={s.danger}
                  onClick={async () => {
                    setLeaving(false);
                    await act('club_leave');
                  }}
                >
                  ぬける
                </Button>
                <Button variant="secondary" className={s.confirmBack} onClick={() => setLeaving(false)}>
                  もどる
                </Button>
              </div>
            </div>
          </Dialog>
        )
      }
    >
      <Heading>{name}</Heading>
      <section className={s.temariCard} aria-label="みんなの てまり">
        <Temari ratio={club.steps / club.goal} size={148} />
        {need > 0 && !started ? (
          <>
            <p className={s.temariMain}>あと {need}人で はじまります</p>
            <p className={s.temariSub}>{SOCIAL_RULES.clubPeopleMin}人 そろうと、歩いた分で てまりに 色が つきます</p>
          </>
        ) : (
          <>
            <p className={s.temariMain}>
              {formatSteps(club.steps)}歩<span className={s.temariGoal}> / {formatSteps(club.goal)}歩</span>
            </p>
            <ProgressBar value={club.steps / club.goal} variant="card" className={s.temariBar} label={`いまの てまり ${formatSteps(club.goal)}歩のうち ${formatSteps(club.steps)}歩`} />
            <p className={s.temariSub}>
              {need > 0
                ? `いまは ${club.people}人なので お休み中です。${SOCIAL_RULES.clubPeopleMin}人に なると また ふえます`
                : view.demo
                  ? '見本では、歩いた分を すぐに 足します'
                  : '歩いた分は、つぎの日から まとめて 足します'}
            </p>
          </>
        )}
        {club.made > 0 && <p className={s.temariMade}>できた てまり {club.made}つ</p>}
      </section>
      <ActMessage>{message}</ActMessage>
      <div className={s.rows}>
        <RowButton icon={<Mark>仲</Mark>} label="なかま" value={`${club.people}人`} onClick={() => go({ at: 'members' })} />
        {need <= 0 && <RowButton icon={<Mark>番</Mark>} label="会の 番号を 見せる" onClick={() => go({ at: 'number' })} />}
        <RowButton icon={<Mark>出</Mark>} label="会を ぬける" onClick={() => setLeaving(true)} />
      </div>
    </SocialScreen>
  );
}

/** G-04 いっしょに 歩く会（S-04）：みんなの 歩いた分で てまりを 作る。順位と ひとりずつの 歩数は 出さない */
export function CommunityScreen() {
  const { navigate } = useAppState();
  const view = useSocial();
  const { act, message, setMessage } = useAct(view.userId ?? '');
  const [step, setStep] = useState<Step>({ at: 'top' });
  const [code, setCode] = useState('');
  const [clubs, setClubs] = useState<ClubSummary[] | null>(null);
  const [draft, setDraft] = useState<NewClub>({ name: null, goal: 50_000, open: null });
  const back = () => navigate('together');

  if (!isReady(view)) return <SocialWait view={view} title="いっしょに 歩く会" onBack={back} />;
  const { home } = view;
  const { club } = home;
  const go = (next: Step) => {
    setMessage(null);
    setStep(next);
  };
  const toTop = () => go({ at: 'top' });

  // ---------- 会に 入っている ----------

  if (club) {
    const fresh = newTemari(view.seen, club);
    if (fresh > 0) return <Celebration view={view} club={club} count={fresh} onClose={() => markTemariSeen(view.userId)} />;
    if (step.at === 'person') return <PersonPanel view={view} person={step.person} onBack={() => go({ at: 'members' })} />;
    if (step.at === 'thank') return <SendThanks view={view} to="club" onBack={toTop} onDone={toTop} />;
    if (step.at === 'number') {
      return (
        <SocialScreen key="number" view={view} title="会の 番号" onBack={toTop} footer={<Button onClick={toTop}>おわる</Button>}>
          <Heading>{clubNameText(club.name)}の 番号</Heading>
          <CodeText code={club.number} />
          <Lead>いっしょに 歩きたい人に 見せるか、読みあげてください</Lead>
          <Note className={s.gapNote}>{club.open ? '「会を さがす」にも 出ています' : 'この 番号を 知っている人だけが 入れます'}</Note>
        </SocialScreen>
      );
    }
    if (step.at === 'members') {
      return (
        <SocialScreen key="members" view={view} title="会の なかま" onBack={toTop}>
          <Heading>なかま {club.people}人</Heading>
          {club.members.length === 0 && club.hidden === 0 && <Lead>いまは あなた ひとりです</Lead>}
          <div className={`${s.people} ${s.gap}`}>
            {club.members.map((p) => (
              <PersonRow key={p.id} person={p} onClick={() => go({ at: 'person', person: p })} />
            ))}
          </div>
          {club.hidden > 0 && <Note className={s.gapNote}>受け取らないように した人が {club.hidden}人 います</Note>}
        </SocialScreen>
      );
    }
    return <ClubTop view={view} club={club} go={go} onBack={back} />;
  }

  // ---------- 入る前：見えるもの・見えないもの ----------

  const terms = (hidden: number) => (
    <>
      <SeenList shown={['呼び名・レベル・着がえ', 'みんなの 歩数の 合計']} hidden={['ひとりずつの 歩数', 'お名前・体の 記録・施設']} />
      {hidden > 0 && <p className={s.warn}>受け取らないように した人が {hidden}人 います</p>}
      <Note className={s.gapNote}>{view.demo ? '見本では、入ってから 歩いた分を すぐに 数えます' : '入った つぎの日から 歩いた分を 数えます'}。いつでも ぬけられます</Note>
    </>
  );

  if (step.at === 'join') {
    const target = step.club;
    return (
      <SocialScreen
        key="join"
        view={view}
        title={`${clubNameText(target.name)}に 入る`}
        onBack={() => go({ at: step.from })}
        footer={
          <Button
            disabled={view.busy}
            onClick={async () => {
              const reply = await act('club_join', { p_number: target.number }, JOIN_TEXTS);
              if (reply.status === 'ok') toTop();
            }}
          >
            {view.busy ? '送っています…' : '入る'}
          </Button>
        }
      >
        <Heading>{clubNameText(target.name)}に 入りますか？</Heading>
        <Note className={s.gapNote}>
          いま {target.people}人・{goalNote(target.goal)}
        </Note>
        <ActMessage>{message}</ActMessage>
        {terms(target.hidden)}
      </SocialScreen>
    );
  }

  if (step.at === 'search') {
    return (
      <SocialScreen key="search" view={view} title="会を さがす" onBack={toTop}>
        <Heading>会を さがす</Heading>
        <ActMessage>{message}</ActMessage>
        {clubs === null ? (
          !message && (
            <div role="status">
              <Lead>さがしています…</Lead>
            </div>
          )
        ) : clubs.length === 0 ? (
          <>
            <Lead>いま 入れる会は ありません</Lead>
            <div className={s.rows}>
              <RowButton icon={<Mark>作</Mark>} label="新しく 作る" onClick={() => go({ at: 'name' })} />
            </div>
          </>
        ) : (
          <div className={`${s.rows} ${s.rowsTight}`}>
            {clubs.map((c) => (
              <RowButton
                key={c.number}
                icon={<Mark>{clubNameText(c.name).slice(0, 1)}</Mark>}
                label={clubNameText(c.name)}
                value={`${c.people}人`}
                onClick={async () => {
                  // 受け取らない人が いるかは、入る前の 画面で 知らせる
                  const reply = await act('club_find', { p_number: c.number }, JOIN_TEXTS);
                  const found = reply.status === 'ok' ? parseClubSummary((reply.data as { club?: unknown }).club) : null;
                  if (found) go({ at: 'join', club: found, from: 'search' });
                }}
              />
            ))}
          </div>
        )}
      </SocialScreen>
    );
  }

  if (step.at === 'enter') {
    return (
      <SocialScreen
        key="enter"
        view={view}
        title="会の 番号を 入れる"
        onBack={toTop}
        footer={
          <Button
            disabled={code.length < CODE_LENGTH || view.busy}
            onClick={async () => {
              if (!codeOk(code, 'club')) {
                setMessage(codeOk(code, 'friend') ? 'これは ともだち番号です。「ともだち」で 入れてください' : WRONG);
                return;
              }
              const reply = await act('club_find', { p_number: code }, JOIN_TEXTS);
              const found = reply.status === 'ok' ? parseClubSummary((reply.data as { club?: unknown }).club) : null;
              if (found) go({ at: 'join', club: found, from: 'enter' });
            }}
          >
            つぎへ
          </Button>
        }
      >
        <Heading>会の 番号</Heading>
        <CodePad
          value={code}
          onChange={(next) => {
            setMessage(null);
            setCode(next);
          }}
        />
        <ActMessage>{message}</ActMessage>
      </SocialScreen>
    );
  }

  // ---------- 会を 作る：名前 → 大きさ → だれが 入れるか → 確かめ ----------

  if (step.at === 'name') {
    return (
      <SocialScreen
        key="name"
        view={view}
        title="会の 名前"
        onBack={toTop}
        footer={
          <Button withArrow disabled={draft.name === null} onClick={() => go({ at: 'goal' })}>
            つぎへ
          </Button>
        }
      >
        <Heading>会の 名前</Heading>
        <div className={s.words} role="radiogroup" aria-label="会の 名前">
          {CLUB_NAMES.map((n) => (
            <button
              key={n.id}
              type="button"
              role="radio"
              aria-checked={draft.name === n.id}
              aria-label={n.text}
              className={`${pressable.pressable} ${pressable.shallow} ${s.word}`}
              onClick={() => setDraft({ ...draft, name: n.id })}
            >
              {n.text.replace(/の会$/, '')}
            </button>
          ))}
        </div>
      </SocialScreen>
    );
  }
  if (step.at === 'goal') {
    return (
      <SocialScreen
        key="goal"
        view={view}
        title="てまりの 大きさ"
        onBack={() => go({ at: 'name' })}
        footer={
          <Button withArrow onClick={() => go({ at: 'open' })}>
            つぎへ
          </Button>
        }
      >
        <Heading>てまりの 大きさ</Heading>
        <Lead>みんなの 歩数を 合わせて 作ります。しめきりは ありません</Lead>
        <div className={s.gap}>
          <ChoiceGroup label="てまりの 大きさ" options={CLUB_GOALS.map((g) => ({ value: String(g.steps), label: g.note }))} value={String(draft.goal)} onChange={(v) => setDraft({ ...draft, goal: Number(v) as ClubGoal })} />
        </div>
      </SocialScreen>
    );
  }
  if (step.at === 'open') {
    return (
      <SocialScreen
        key="open"
        view={view}
        title="だれが 入れるか"
        onBack={() => go({ at: 'goal' })}
        footer={
          <Button withArrow disabled={draft.open === null} onClick={() => go({ at: 'make' })}>
            つぎへ
          </Button>
        }
      >
        <Heading>だれが 入れますか？</Heading>
        <div className={s.gap}>
          <ChoiceGroup
            label="だれが 入れますか"
            options={[
              { value: 'code', label: '番号を 知る人だけ' },
              { value: 'open', label: 'だれでも' },
            ]}
            value={draft.open === null ? null : draft.open ? 'open' : 'code'}
            onChange={(v) => setDraft({ ...draft, open: v === 'open' })}
          />
        </div>
        <Note className={s.gapNote}>「だれでも」に すると、「会を さがす」に 会の 名前と 人数が 出ます</Note>
      </SocialScreen>
    );
  }
  if (step.at === 'make' && draft.name !== null && draft.open !== null) {
    return (
      <SocialScreen
        key="make"
        view={view}
        title="会を 作る 確かめ"
        onBack={() => go({ at: 'open' })}
        footer={
          <Button
            disabled={view.busy}
            onClick={async () => {
              const reply = await act('club_create', { p_name: draft.name, p_goal: draft.goal, p_open: draft.open }, JOIN_TEXTS);
              if (reply.status === 'ok') {
                setDraft({ name: null, goal: 50_000, open: null });
                toTop();
              }
            }}
          >
            {view.busy ? '送っています…' : '作って 入る'}
          </Button>
        }
      >
        <Heading>{clubNameText(draft.name)}を 作りますか？</Heading>
        <Note className={s.gapNote}>
          {goalNote(draft.goal)}・{draft.open ? 'だれでも 入れる' : '番号を 知る人だけ'}
        </Note>
        <ActMessage>{message}</ActMessage>
        {terms(0)}
      </SocialScreen>
    );
  }

  // ---------- はじめ ----------

  const search = async () => {
    setClubs(null);
    go({ at: 'search' });
    const reply = await act('clubs');
    if (reply.status === 'ok') setClubs(parseClubs(reply.data));
  };
  return (
    <SocialScreen key="top" view={view} title="いっしょに 歩く会" onBack={back}>
      <Heading>いっしょに 歩く会</Heading>
      <div className={s.clubIntro}>
        <Temari ratio={0.5} size={120} />
        <Lead className={s.clubIntroText}>みんなの 歩いた分を 合わせて、てまりを 作ります</Lead>
      </div>
      <div className={s.rows}>
        <RowButton icon={<Mark>探</Mark>} label="会を さがす" onClick={search} />
        <RowButton
          icon={<Mark>番</Mark>}
          label="番号で 入る"
          onClick={() => {
            setCode('');
            go({ at: 'enter' });
          }}
        />
        <RowButton icon={<Mark>作</Mark>} label="新しく 作る" onClick={() => go({ at: 'name' })} />
      </div>
      <Note className={s.gapNote}>{SOCIAL_RULES.clubPeopleMax}人まで。順番や くらべる 表示は ありません</Note>
    </SocialScreen>
  );
}
