import { useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FieldMessage } from '../../components/FieldMessage';
import { GoalPicker } from '../../components/GoalPicker';
import { updateAdminUserGoal } from '../../lib/adminServer';
import { serverConfig } from '../../lib/serverConfig';
import { setGoal } from '../../lib/store';
import type { AdminViewUser } from '../../lib/admin';
import s from './adminPhone.module.css';

/**
 * 1日の目標歩数を 管理者画面から変える（AM-03・AP-03「変更する」・M-19）。
 * 利用者アプリと同じ部品（U-07）を使う。サーバーのモードでは、本人のアプリが 開いていれば 1分ほどで、
 * 閉じていれば 次に開いたときに 取りこむ（lib/sync.ts の pullGoal）。ブラウザの中だけのモードでは すぐ反映される。
 * だれが決めるかは まだ決まっていない（16章）ので、本人と相談して決める前提の文をそえる。
 */
export function GoalDialog({ user, onSaved, onClose }: { user: AdminViewUser; onSaved?: () => void; onClose: () => void }) {
  const [goal, setGoalDraft] = useState(user.dailyGoalSteps);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  const save = async () => {
    if (sending.current) return;
    if (serverConfig.status !== 'on') {
      setGoal(user.id, goal);
      onSaved?.();
      onClose();
      return;
    }

    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await updateAdminUserGoal(user.id, goal);
      if (res.status === 'ok') {
        onSaved?.();
        onClose();
        return;
      }
      if (res.status === 'forbidden') {
        setError('この方の目標は 変えられません（共有が止まっている可能性があります）');
        return;
      }
      if (res.status === 'invalid') {
        setError('目標歩数の値が 正しくありません');
        return;
      }
      if (res.status === 'invalid_token') {
        onClose();
        return;
      }
      setError('通信できません。インターネットへの つながりを 確かめて、もう一度 ためしてください');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog label="1日の目標歩数を変える" onClose={busy ? () => {} : onClose}>
      <div className={s.goalDialog}>
        <h2 className={s.goalDialogTitle}>
          {user.name} さんの
          <br />
          1日の目標歩数を変える
        </h2>
        <p className={s.goalDialogLead}>
          {serverConfig.status === 'on'
            ? '本人と相談して 決めてください。本人のアプリには 1分ほどで 反映されます（閉じているときは 次に開いたとき）'
            : '本人と相談して 決めてください。本人のアプリにも すぐ反映されます'}
        </p>
        <GoalPicker value={goal} onChange={setGoalDraft} withGuide={false} />
        {error && (
          <div className={s.goalDialogError}>
            <FieldMessage>{error}</FieldMessage>
          </div>
        )}
        <div className={s.goalDialogButtons}>
          <Button disabled={busy} onClick={() => void save()}>
            {busy ? '保存しています…' : 'この目標にする'}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            変えずに もどる
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
