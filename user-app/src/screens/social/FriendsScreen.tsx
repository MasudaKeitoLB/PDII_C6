import { useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import pressable from '../../components/pressable.module.css';
import { RowButton } from '../../components/RowButton';
import { Heading, Lead, Note } from '../../components/Screen';
import { useAppState } from '../../flow/AppState';
import { useSocial } from '../../flow/useSocial';
import { formatMonthDay } from '../../lib/dates';
import { getSocial } from '../../lib/social';
import { DEMO_FRIEND } from '../../lib/socialDemo';
import type { SocialPerson } from '../../lib/socialParse';
import { codeGroups, codeOk, CODE_LENGTH, SOCIAL_RULES } from '../../lib/socialRules';
import { PersonPanel } from './PersonPanel';
import { ActMessage, CodePad, CodeText, DoneScreen, isReady, Mark, PersonRow, Portrait, SeenList, SocialScreen, SocialWait, useAct } from './SocialBits';
import s from './social.module.css';

type Step =
  | { at: 'list' | 'number' | 'enter' | 'sent' | 'settings' | 'blocked' | 'outgoing' }
  | { at: 'answer' | 'person' | 'connected'; person: SocialPerson };

const WRONG = '番号が ちがうようです。もう一度 見くらべてください';

/** G-03 ともだち（S-03）：番号を 教え合い、相手が 承知したら つながる。見えるのは 呼び名・レベル・着がえ だけ */
export function FriendsScreen() {
  const { navigate } = useAppState();
  const view = useSocial();
  const { act, message, setMessage } = useAct(view.userId ?? '');
  const [step, setStep] = useState<Step>({ at: 'list' });
  const [code, setCode] = useState('');
  const [renewing, setRenewing] = useState(false);
  const back = () => navigate('together');

  if (!isReady(view)) return <SocialWait view={view} title="ともだち" onBack={back} />;
  const { home } = view;
  const go = (next: Step) => {
    setMessage(null);
    setStep(next);
  };
  const toList = () => go({ at: 'list' });

  // ---------- 相手の 画面 ----------

  if (step.at === 'person') return <PersonPanel view={view} person={step.person} onBack={toList} />;

  if (step.at === 'answer') {
    const { person } = step;
    const answer = async (accept: boolean) => {
      const reply = await act('answer', { p_person: person.id, p_accept: accept }, {
        full: `ともだちは ${SOCIAL_RULES.friendsMax}人までです`,
        gone: 'この 申しこみは もう ありません',
      });
      if (reply.status === 'ok') go(accept ? { at: 'connected', person } : { at: 'list' });
    };
    return (
      <SocialScreen
        key="answer"
        view={view}
        title={`${person.nickname}さんからの 申しこみ`}
        onBack={toList}
        footerRow
        footer={
          <>
            <Button disabled={view.busy} onClick={() => answer(true)}>
              つながる
            </Button>
            <Button variant="secondary" disabled={view.busy} onClick={() => answer(false)}>
              ことわる
            </Button>
          </>
        }
      >
        <Heading>ともだちの 申しこみ</Heading>
        <Portrait person={person} />
        <ActMessage>{message}</ActMessage>
        <Lead>知っている人なら「つながる」を 押してください</Lead>
        <Note className={s.gapNote}>ことわっても 相手には 知らせません</Note>
        <div className={s.rows}>
          <RowButton icon={<Mark>止</Mark>} label="受け取らない に する" onClick={() => go({ at: 'person', person })} />
        </div>
      </SocialScreen>
    );
  }

  if (step.at === 'connected') {
    return (
      <DoneScreen key="connected" view={view} title="つながりました" heading="つながりました" person={step.person} buttons={<Button onClick={toList}>おわる</Button>}>
        <Lead>{step.person.nickname}さんと ともだちに なりました</Lead>
      </DoneScreen>
    );
  }

  // ---------- はじめて：番号を 作る ----------

  if (home.number === null && step.at !== 'blocked') {
    return (
      <SocialScreen
        key="intro"
        view={view}
        title="ともだち"
        onBack={back}
        footer={
          <Button disabled={view.busy} onClick={() => act('number', { p_action: 'create' })}>
            ともだち番号を 作る
          </Button>
        }
      >
        <Heading>番号を 教え合って つながります</Heading>
        <SeenList shown={['呼び名・レベル・着がえ', '送った ありがとう']} hidden={['お名前・歩数・体の 記録', '施設・いつ 使ったか']} />
        <ActMessage>{message}</ActMessage>
        {home.blocked.length > 0 && (
          <div className={s.rows}>
            <RowButton icon={<Mark>止</Mark>} label="受け取らない人" value={`${home.blocked.length}人`} onClick={() => go({ at: 'blocked' })} />
          </div>
        )}
      </SocialScreen>
    );
  }

  // ---------- 番号を 見せる・入れる ----------

  if (step.at === 'number' && home.number) {
    return (
      <SocialScreen key="number" view={view} title="わたしの ともだち番号" onBack={toList} footer={<Button onClick={toList}>おわる</Button>}>
        <Heading>わたしの 番号</Heading>
        <CodeText code={home.number} />
        <Lead>この 番号を 相手に 見せるか、読みあげてください</Lead>
        <Note className={s.gapNote}>知らない人には 教えないでください。番号は「設定」で 作りなおせます</Note>
      </SocialScreen>
    );
  }

  if (step.at === 'enter') {
    const send = async () => {
      if (!codeOk(code, 'friend')) {
        setMessage(codeOk(code, 'club') ? 'これは 会の 番号です。「いっしょに 歩く会」で 入れてください' : WRONG);
        return;
      }
      const reply = await act('request', { p_number: code }, {
        invalid: WRONG,
        self: 'これは あなたの 番号です。相手の 番号を 入れてください',
        friend: 'もう ともだちに なっている人です',
        blocked: '受け取らない に している人です。「設定」から もとに もどせます',
        limit: 'きょうは ここまでです。あしたから また 送れます',
        full: `ともだちは ${SOCIAL_RULES.friendsMax}人までです`,
        connected: '',
      });
      if (reply.status === 'ok') go({ at: 'sent' });
      else if (reply.status === 'connected') {
        // 相手も 申しこんでいたので、その場で つながった
        setCode('');
        const added = getSocial().home?.friends.find((f) => !home.friends.some((old) => old.id === f.id));
        go(added ? { at: 'connected', person: added } : { at: 'list' });
      }
    };
    return (
      <SocialScreen
        key="enter"
        view={view}
        title="相手の 番号を 入れる"
        onBack={toList}
        footer={
          <Button disabled={code.length < CODE_LENGTH || view.busy} onClick={send}>
            {view.busy ? '送っています…' : '申しこむ'}
          </Button>
        }
      >
        <Heading>相手の 番号</Heading>
        <CodePad
          value={code}
          onChange={(next) => {
            setMessage(null);
            setCode(next);
          }}
        />
        <ActMessage>{message || null}</ActMessage>
        {view.demo && <Note className={s.gapNote}>見本の 番号：{codeGroups(DEMO_FRIEND.number).join(' ')}</Note>}
      </SocialScreen>
    );
  }

  if (step.at === 'sent') {
    return (
      <DoneScreen
        key="sent"
        view={view}
        title="申しこみを 送りました"
        heading="送りました"
        buttons={
          <Button
            onClick={() => {
              setCode('');
              toList();
            }}
          >
            おわる
          </Button>
        }
      >
        <Lead>相手が「つながる」を 押すと、ともだちに なります</Lead>
        <Note className={s.gapNote}>番号の人が いないときや、相手が 受けていないときは、何も 起きません</Note>
      </DoneScreen>
    );
  }

  // ---------- 設定 ----------

  if (step.at === 'blocked') {
    return (
      <SocialScreen key="blocked" view={view} title="受け取らない人" onBack={() => go({ at: home.number === null ? 'list' : 'settings' })}>
        <Heading>受け取らない人</Heading>
        {home.blocked.length === 0 ? <Lead>いまは だれも いません</Lead> : <Lead>もとに もどしても 相手には 知らせません</Lead>}
        <ActMessage>{message}</ActMessage>
        <ul className={s.blockedList}>
          {home.blocked.map((b) => (
            <li key={b.id} className={s.blockedItem}>
              <span className={s.personName}>{b.nickname}</span>
              <button
                type="button"
                className={`${pressable.pressable} ${pressable.shallow} ${s.smallButton}`}
                disabled={view.busy}
                aria-label={`${b.nickname}さんを もとに もどす`}
                onClick={() => act('unblock', { p_person: b.id })}
              >
                もどす
              </button>
            </li>
          ))}
        </ul>
      </SocialScreen>
    );
  }

  if (step.at === 'outgoing') {
    return (
      <SocialScreen key="outgoing" view={view} title="送った 申しこみ" onBack={() => go({ at: 'settings' })}>
        <Heading>送った 申しこみ</Heading>
        <Lead>{home.outgoing.length === 0 ? 'いまは ありません' : `${SOCIAL_RULES.requestDays}日 たつと 消えます`}</Lead>
        <ul className={s.sentList}>
          {home.outgoing.map((o) => (
            <li key={o.number}>
              <span className={s.sentCode}>{codeGroups(o.number).join(' ')}</span>
              <span className={s.sentDate}>{formatMonthDay(new Date(o.sentAt))}</span>
            </li>
          ))}
        </ul>
      </SocialScreen>
    );
  }

  if (step.at === 'settings') {
    return (
      <SocialScreen
        key="settings"
        view={view}
        title="ともだちの 設定"
        onBack={toList}
        overlay={
          renewing && (
            <Dialog label="番号を 作りなおす 確認" onClose={() => setRenewing(false)}>
              <div className={s.confirm}>
                <p className={s.confirmTitle}>番号を 作りなおしますか？</p>
                <p className={s.confirmText}>前の 番号は 使えなく なります。いまの ともだちは そのままです</p>
                <div className={s.confirmButtons}>
                  <Button
                    onClick={async () => {
                      setRenewing(false);
                      const reply = await act('number', { p_action: 'renew' }, { limit: 'きょうは もう 作りなおせません。あしたから また できます' });
                      if (reply.status === 'ok') go({ at: 'number' });
                    }}
                  >
                    作りなおす
                  </Button>
                  <Button variant="secondary" className={s.confirmBack} onClick={() => setRenewing(false)}>
                    もどる
                  </Button>
                </div>
              </div>
            </Dialog>
          )
        }
      >
        <Heading>設定</Heading>
        <ActMessage>{message}</ActMessage>
        <div className={s.rows}>
          <RowButton
            icon={<Mark>受</Mark>}
            label="申しこみ"
            value={home.accepts ? '受ける' : '受けない'}
            pressed={home.accepts}
            onClick={() => act('number', { p_action: home.accepts ? 'close' : 'open' })}
          />
          <RowButton icon={<Mark>番</Mark>} label="番号を 作りなおす" onClick={() => setRenewing(true)} />
          <RowButton icon={<Mark>送</Mark>} label="送った 申しこみ" value={`${home.outgoing.length}件`} onClick={() => go({ at: 'outgoing' })} />
          <RowButton icon={<Mark>止</Mark>} label="受け取らない人" value={`${home.blocked.length}人`} onClick={() => go({ at: 'blocked' })} />
        </div>
        <Note className={s.gapNote}>「受けない」に しても、相手には 分かりません</Note>
      </SocialScreen>
    );
  }

  // ---------- 一覧 ----------

  return (
    <SocialScreen
      key="list"
      view={view}
      title="ともだち"
      onBack={back}
      footerRow
      footer={
        <>
          <Button onClick={() => go({ at: 'number' })}>番号を 見せる</Button>
          <Button
            variant="secondary"
            onClick={() => {
              setCode('');
              go({ at: 'enter' });
            }}
          >
            番号を 入れる
          </Button>
        </>
      }
    >
      <Heading>ともだち</Heading>
      {home.incoming.length > 0 && (
        <section className={s.section} aria-label="とどいた 申しこみ">
          <h2 className={s.sectionTitle}>申しこみが とどいています</h2>
          <div className={s.people}>
            {home.incoming.map((p) => (
              <PersonRow key={p.id} person={p} note="申しこみを 見る" onClick={() => go({ at: 'answer', person: p })} />
            ))}
          </div>
        </section>
      )}
      {home.friends.length === 0 ? (
        <Lead>番号を 教え合うと、ここに ならびます</Lead>
      ) : (
        <section className={s.section} aria-label="ともだちの 一覧">
          {home.incoming.length > 0 && <h2 className={s.sectionTitle}>ともだち</h2>}
          <div className={s.people}>
            {home.friends.map((p) => (
              <PersonRow key={p.id} person={p} onClick={() => go({ at: 'person', person: p })} />
            ))}
          </div>
        </section>
      )}
      <div className={s.rows}>
        <RowButton icon={<Mark>設</Mark>} label="設定" onClick={() => go({ at: 'settings' })} />
      </div>
    </SocialScreen>
  );
}
