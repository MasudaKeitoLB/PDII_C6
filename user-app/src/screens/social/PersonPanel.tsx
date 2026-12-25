import { useState } from 'react';
import { Button } from '../../components/Button';
import { ChoiceGroup } from '../../components/ChoiceGroup';
import { Dialog } from '../../components/Dialog';
import pressable from '../../components/pressable.module.css';
import { RowButton } from '../../components/RowButton';
import { Heading, Lead, Note } from '../../components/Screen';
import type { SocialPerson } from '../../lib/socialParse';
import { clubNameText, REPORT_REASONS, THANKS, thanksText, type ReportReason, type ThanksKind } from '../../lib/socialRules';
import { ActMessage, DoneScreen, Mark, Portrait, SocialScreen, useAct, type ReadyView } from './SocialBits';
import s from './social.module.css';

// ---------- ありがとうを 送る ----------

interface SendThanksProps {
  view: ReadyView;
  /** club は 会の みんなに */
  to: SocialPerson | 'club';
  onBack: () => void;
  onDone: () => void;
  /** おわりの 画面の「ほかの人にも 送る」（なければ 出さない） */
  onMore?: () => void;
}

/** ことばを 選んで 送る（自由な 文章は ない）→ 送りました */
export function SendThanks({ view, to, onBack, onDone, onMore }: SendThanksProps) {
  const { act, message } = useAct(view.userId);
  const [kind, setKind] = useState<ThanksKind | null>(null);
  const [sent, setSent] = useState(false);
  const { home } = view;
  const name = to === 'club' ? (home.club ? `${clubNameText(home.club.name)}の みんな` : '会の みんな') : `${to.nickname}さん`;

  if (sent && kind) {
    return (
      <DoneScreen
        key="sent"
        view={view}
        title="ありがとうを 送りました"
        heading="送りました"
        buttons={
          <>
            <Button onClick={onDone}>おわる</Button>
            {onMore && home.thanksLeft > 0 && (
              <Button variant="secondary" className={s.wide} onClick={onMore}>
                ほかの人にも 送る
              </Button>
            )}
          </>
        }
      >
        <p className={s.sentWord}>{thanksText(kind)}</p>
        <Lead>{name}に 送りました</Lead>
        <Note className={s.gapNote}>{home.thanksLeft > 0 ? `きょうは あと ${home.thanksLeft}回 送れます` : 'きょうの 分は ぜんぶ 送りました。あしたから また 送れます'}</Note>
      </DoneScreen>
    );
  }

  const send = async () => {
    if (!kind) return;
    const texts = {
      limit: 'きょうの 分は ぜんぶ 送りました。あしたから また 送れます',
      limit_person: 'この人には きょう 3回 送りました。あしたから また 送れます',
      gone: 'いまは この人に 送れません',
    };
    const reply = to === 'club' ? await act('thank_club', { p_kind: kind }, texts) : await act('thank', { p_person: to.id, p_kind: kind }, texts);
    if (reply.status === 'ok') setSent(true);
  };

  return (
    <SocialScreen
      key="word"
      view={view}
      title="ことばを 選ぶ"
      onBack={onBack}
      footer={
        <Button disabled={!kind || view.busy} onClick={send}>
          {view.busy ? '送っています…' : '送る'}
        </Button>
      }
    >
      <Heading>{name}に 送る ことば</Heading>
      <div className={s.words} role="radiogroup" aria-label="ことば">
        {THANKS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={kind === t.id}
            className={`${pressable.pressable} ${pressable.shallow} ${s.word}`}
            onClick={() => setKind(t.id)}
          >
            {t.text}
          </button>
        ))}
      </div>
      <ActMessage>{message}</ActMessage>
    </SocialScreen>
  );
}

// ---------- 相手の 画面 ----------

interface PersonPanelProps {
  view: ReadyView;
  person: SocialPerson;
  onBack: () => void;
  /** 戻る ボタンの 文字 */
  backLabel?: string;
}

type Step = 'main' | 'thank' | 'report' | 'removed' | 'blocked' | 'reported';

/** 相手の すがた。ありがとうを 送る・やめる・受け取らない（運営の 人にも 知らせられる） */
export function PersonPanel({ view, person, onBack, backLabel }: PersonPanelProps) {
  const { act, message, setMessage } = useAct(view.userId);
  const [step, setStep] = useState<Step>('main');
  const [asking, setAsking] = useState<'remove' | 'block' | null>(null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const { home } = view;
  const isFriend = home.friends.some((p) => p.id === person.id);
  const canThank = isFriend || Boolean(home.club?.members.some((p) => p.id === person.id));

  const remove = async () => {
    setAsking(null);
    if ((await act('remove', { p_person: person.id })).status === 'ok') setStep('removed');
  };
  const block = async (why: ReportReason | null) => {
    setAsking(null);
    const reply = await act('block', why ? { p_person: person.id, p_reason: why } : { p_person: person.id });
    if (reply.status !== 'ok') return;
    setStep(why && (reply.data as { reported?: unknown }).reported === true ? 'reported' : 'blocked');
  };

  if (step === 'thank') return <SendThanks view={view} to={person} onBack={() => setStep('main')} onDone={onBack} />;

  if (step === 'removed') {
    return (
      <DoneScreen key="removed" view={view} title="ともだちを やめました" heading="やめました" pose="stand" buttons={<Button onClick={onBack}>おわる</Button>}>
        <Lead>{person.nickname}さんには 知らせていません</Lead>
      </DoneScreen>
    );
  }
  if (step === 'blocked' || step === 'reported') {
    return (
      <DoneScreen
        key="blocked"
        view={view}
        title="受け取らないように しました"
        heading={
          <>
            受け取らないように
            <br />
            しました
          </>
        }
        pose="stand"
        buttons={<Button onClick={onBack}>おわる</Button>}
      >
        <Lead>{person.nickname}さんには 知らせていません</Lead>
        {step === 'reported' && <Lead>運営の 人には 知らせました。見て 確かめます</Lead>}
        <Note className={s.gapNote}>「ともだち」の 設定で 元に 戻せます</Note>
      </DoneScreen>
    );
  }

  if (step === 'report') {
    return (
      <SocialScreen
        key="report"
        view={view}
        title="運営の 人に 知らせる"
        onBack={() => {
          setMessage(null);
          setStep('main');
        }}
        footer={
          <Button className={s.wide} disabled={!reason || view.busy} onClick={() => reason && block(reason)}>
            {view.busy ? '送っています…' : '知らせて 受け取らない'}
          </Button>
        }
      >
        <Heading>どんな ことが ありましたか</Heading>
        <Note className={s.gapNote}>{person.nickname}さんには 知らせません</Note>
        <div className={s.gap}>
          <ChoiceGroup label="どんな ことが ありましたか" options={REPORT_REASONS.map((r) => ({ value: r.id, label: r.text }))} value={reason} onChange={setReason} />
        </div>
        <ActMessage>{message}</ActMessage>
      </SocialScreen>
    );
  }

  return (
    <SocialScreen
      key="main"
      view={view}
      title={`${person.nickname}さん`}
      onBack={onBack}
      backLabel={backLabel}
      footer={canThank ? <Button className={s.wide} onClick={() => setStep('thank')}>ありがとうを 送る</Button> : undefined}
      overlay={
        asking && (
          <Dialog label={asking === 'remove' ? 'ともだちを やめる 確認' : '受け取らないように する 確認'} onClose={() => setAsking(null)}>
            <div className={s.confirm}>
              {asking === 'remove' ? (
                <>
                  <p className={s.confirmTitle}>{person.nickname}さんと ともだちを やめますか？</p>
                  <p className={s.confirmText}>相手には 知らせません</p>
                </>
              ) : (
                <>
                  <p className={s.confirmTitle}>{person.nickname}さんからは もう 受け取らないように しますか？</p>
                  <p className={s.confirmText}>申しこみも ありがとうも とどかなく なります。相手には 知らせません</p>
                </>
              )}
              <div className={s.confirmButtons}>
                <Button className={s.danger} onClick={asking === 'remove' ? remove : () => block(null)}>
                  {asking === 'remove' ? 'やめる' : '受け取らない'}
                </Button>
                {asking === 'block' && (
                  <Button
                    variant="secondary"
                    className={s.confirmBack}
                    onClick={() => {
                      setAsking(null);
                      setReason(null);
                      setStep('report');
                    }}
                  >
                    運営の人にも 知らせる
                  </Button>
                )}
                <Button variant="secondary" className={s.confirmBack} onClick={() => setAsking(null)}>
                  もどる
                </Button>
              </div>
            </div>
          </Dialog>
        )
      }
    >
      <Portrait person={person} />
      <ActMessage>{message}</ActMessage>
      <div className={s.rows}>
        {isFriend && <RowButton icon={<Mark>別</Mark>} label="ともだちを やめる" onClick={() => setAsking('remove')} />}
        <RowButton icon={<Mark>止</Mark>} label="もう 受け取らない" onClick={() => setAsking('block')} />
      </div>
      <Note className={s.gapNote}>どちらも 相手には 知らせません</Note>
    </SocialScreen>
  );
}
