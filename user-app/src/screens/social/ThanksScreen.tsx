import { useEffect, useState } from 'react';
import heroSmall from '../../assets/sprite/hero-small.svg';
import { Button } from '../../components/Button';
import pressable from '../../components/pressable.module.css';
import { RowButton } from '../../components/RowButton';
import { Heading, Lead, Note } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';
import { useSocial } from '../../flow/useSocial';
import { markThanksSeen } from '../../lib/social';
import type { SocialPerson } from '../../lib/socialParse';
import { clubNameText, thanksText } from '../../lib/socialRules';
import { unseenThanks, type SocialSeen } from '../../lib/socialSeen';
import { playSound } from '../../lib/sound';
import { PersonPanel, SendThanks } from './PersonPanel';
import { isReady, Mark, PersonRow, SocialScreen, SocialWait, thanksTime } from './SocialBits';
import s from './social.module.css';

type Step = { at: 'inbox' | 'to' } | { at: 'word'; to: SocialPerson | 'club' } | { at: 'person'; person: SocialPerson };

/** G-05 ありがとう（S-05）：とどいた ありがとうを 見る・決まった ことばを 送る。自由な 文章は 送れない */
export function ThanksScreen() {
  const { navigate } = useAppState();
  const view = useSocial();
  const [step, setStep] = useState<Step>({ at: 'inbox' });
  /** この画面を 開いたときの 見たしるし（見ている間は「あたらしい」を 出したままに する） */
  const [opened, setOpened] = useState<SocialSeen | null>(null);
  const back = () => navigate('together');
  const inbox = () => setStep({ at: 'inbox' });
  const { userId, home, phase, seen } = view;

  useEffect(() => {
    if (phase !== 'ready' || !userId || !home || step.at !== 'inbox') return;
    setOpened((prev) => prev ?? seen);
    markThanksSeen(userId);
  }, [phase, userId, home, seen, step.at]);

  if (!isReady(view)) return <SocialWait view={view} title="ありがとう" onBack={back} />;
  const { friends, club, thanks, thanksLeft, thanksClubLeft } = view.home;

  if (step.at === 'person') return <PersonPanel view={view} person={step.person} onBack={inbox} />;
  if (step.at === 'word') return <SendThanks view={view} to={step.to} onBack={() => setStep({ at: 'to' })} onDone={inbox} onMore={() => setStep({ at: 'to' })} />;

  const clubmates = (club?.members ?? []).filter((m) => !friends.some((f) => f.id === m.id));
  const nobody = friends.length === 0 && clubmates.length === 0;

  if (step.at === 'to') {
    return (
      <SocialScreen key="to" view={view} title="だれに 送りますか" onBack={inbox}>
        <Heading>だれに 送りますか？</Heading>
        <Note className={s.gapNote}>{thanksLeft > 0 ? `きょうは あと ${thanksLeft}回 送れます` : 'きょうの 分は ぜんぶ 送りました。あしたから また 送れます'}</Note>
        {thanksLeft > 0 && (
          <>
            {club && club.people > 1 && thanksClubLeft > 0 && (
              <div className={`${s.rows} ${s.rowsTight}`}>
                <RowButton icon={<Mark>皆</Mark>} label={`${clubNameText(club.name)}の みんな`} onClick={() => setStep({ at: 'word', to: 'club' })} />
              </div>
            )}
            {friends.length > 0 && (
              <section className={s.section} aria-label="ともだち">
                <h2 className={s.sectionTitle}>ともだち</h2>
                <div className={s.people}>
                  {friends.map((p) => (
                    <PersonRow key={p.id} person={p} onClick={() => setStep({ at: 'word', to: p })} />
                  ))}
                </div>
              </section>
            )}
            {clubmates.length > 0 && (
              <section className={s.section} aria-label="会の なかま">
                <h2 className={s.sectionTitle}>会の なかま</h2>
                <div className={s.people}>
                  {clubmates.map((p) => (
                    <PersonRow key={p.id} person={p} onClick={() => setStep({ at: 'word', to: p })} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </SocialScreen>
    );
  }

  const fresh = new Set(opened ? unseenThanks(opened, thanks) : []);
  return (
    <SocialScreen
      key="inbox"
      view={view}
      title="ありがとう"
      onBack={back}
      footer={
        nobody ? (
          <Button withArrow onClick={() => navigate('together-friends')}>
            ともだちと つながる
          </Button>
        ) : (
          <Button withArrow onClick={() => setStep({ at: 'to' })}>
            ありがとうを 送る
          </Button>
        )
      }
    >
      <Heading>とどいた ありがとう</Heading>
      {thanks.length === 0 ? (
        <Lead>{nobody ? 'ともだちや 会の なかまと、ありがとうを 送り合えます' : 'とどくと、ここに 出ます'}</Lead>
      ) : (
        <ul className={s.letters}>
          {thanks.map((t) => (
            <li key={`${t.at}${t.from.id}${t.kind}`}>
              <button
                type="button"
                className={`${pressable.pressable} ${pressable.shallow} ${s.letter}`}
                onClick={() => {
                  setStep({ at: 'person', person: t.from });
                  playSound('tap');
                }}
              >
                <span className={s.face} aria-hidden="true">
                  <img src={heroSmall} alt="" />
                </span>
                <span className={s.letterText}>
                  <span className={s.letterFrom}>
                    {t.from.nickname}さんから
                    {fresh.has(t) && <span className={s.newTag}>あたらしい</span>}
                  </span>
                  <span className={s.letterWord}>{thanksText(t.kind)}</span>
                  <span className={s.letterDate}>{thanksTime(t.at)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </SocialScreen>
  );
}
