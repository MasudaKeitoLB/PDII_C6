import { FieldMessage } from '../../components/FieldMessage';

/** 入れなかった理由。合わなかった ときは どれが合わなかったかを 言わない（なりすまし対策 N-13） */
export type LoginFailure =
  | { kind: 'mismatch' }
  /** サーバーに つながらなかった */
  | { kind: 'offline' }
  /** まちがいが つづいて、サーバーが 少し待たせている */
  | { kind: 'wait'; seconds: number };

/** 困ったときの相手を書く */
export function LoginFailedMessage({ withLetter, failure }: { withLetter: boolean; failure: LoginFailure }) {
  if (failure.kind === 'offline') {
    return (
      <FieldMessage>
        ネットに つながりませんでした。
        <br />
        つながる場所で もう一度 ためしてください
      </FieldMessage>
    );
  }
  if (failure.kind === 'wait') {
    const minutes = Math.max(1, Math.ceil(failure.seconds / 60));
    return (
      <FieldMessage>
        まちがいが つづいたので、少し 待ってください。
        <br />
        あと {minutes}分ほどで もう一度 できます
      </FieldMessage>
    );
  }
  return (
    <FieldMessage>
      {withLetter ? 'お名前・誕生日・文字' : 'お名前・誕生日'}の どれかが 登録とちがうようです。
      <br />
      わからないときは 施設のスタッフに 声をかけてください
    </FieldMessage>
  );
}
