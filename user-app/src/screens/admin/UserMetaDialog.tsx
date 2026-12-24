import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { FieldMessage } from '../../components/FieldMessage';
import type { AdminViewUser } from '../../lib/admin';
import { fetchCareManagers, updateAdminUserMeta, type CareManagerOption } from '../../lib/adminServer';
import { serverConfig } from '../../lib/serverConfig';
import type { AdminAccount } from '../../lib/types';
import s from './adminPhone.module.css';

const CARE_LEVELS = ['要支援1', '要支援2', '要介護1', '要介護2', '要介護3', '要介護4', '要介護5'];

/** 変えられるのは 施設のスタッフだけ。サーバーで 登録するものなので、ブラウザの中だけの モードでは 出さない */
export const canEditUserMeta = (account: AdminAccount) => account.role === 'staff' && serverConfig.status === 'on';

/**
 * よみがな・介護レベル・担当のケアマネージャーを 管理者画面から変える（AM-03・AP-03・監査指摘 H-01）。
 * 本人は 登録のとき 担当の方を えらばない（手順を ふやさない・N-06）ので、施設のスタッフが ここで登録する。
 */
export function UserMetaDialog({ user, onSaved, onClose }: { user: AdminViewUser; onSaved: () => void; onClose: () => void }) {
  const [kana, setKana] = useState(user.kana ?? '');
  const [careLevel, setCareLevel] = useState(user.careLevel ?? '');
  const [careManagerId, setCareManagerId] = useState(user.careManagerId ?? '');
  /** null は 読みこみ中 */
  const [options, setOptions] = useState<CareManagerOption[] | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);

  useEffect(() => {
    let alive = true;
    void fetchCareManagers().then((res) => {
      if (!alive) return;
      setOptions(res.status === 'ok' ? res.careManagers : []);
      setListFailed(res.status !== 'ok');
    });
    return () => {
      alive = false;
    };
  }, []);

  // いまの担当・介護レベルが 一覧に ない（やめた方・前の書き方）ときも、そのまま 残せるようにする
  const levels = user.careLevel && !CARE_LEVELS.includes(user.careLevel) ? [user.careLevel, ...CARE_LEVELS] : CARE_LEVELS;
  const managers = [...(options ?? [])];
  if (user.careManagerId && !managers.some((m) => m.id === user.careManagerId)) {
    managers.unshift({ id: user.careManagerId, name: `${user.careManagerName ?? '名前の わからない方'}（いまの担当）` });
  }

  const save = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await updateAdminUserMeta(user.id, {
        careManagerId: careManagerId || null,
        careLevel: careLevel || null,
        kana: kana.trim() || null,
      });
      if (res.status === 'ok') {
        onSaved();
        onClose();
      } else if (res.status === 'invalid_token') {
        onClose();
      } else if (res.status === 'forbidden') {
        setError('この方の情報は 変えられません（共有が止まっている可能性があります）');
      } else if (res.status === 'invalid') {
        setError('保存できない内容が あります。担当の方と よみがなを 確かめてください');
      } else {
        setError('通信できません。インターネットへの つながりを 確かめて、もう一度 ためしてください');
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <Dialog label="利用者の情報を変える" onClose={busy ? () => {} : onClose}>
      <div className={s.goalDialog}>
        <h2 className={s.goalDialogTitle}>
          {user.name} さんの
          <br />
          情報を変える
        </h2>
        <label className={s.metaField}>
          よみがな
          <input
            className={s.metaInput}
            type="text"
            value={kana}
            maxLength={40}
            autoComplete="off"
            disabled={busy}
            onChange={(e) => setKana(e.target.value)}
          />
        </label>
        <label className={s.metaField}>
          介護レベル
          <select className={s.metaInput} value={careLevel} disabled={busy} onChange={(e) => setCareLevel(e.target.value)}>
            <option value="">なし</option>
            {levels.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </label>
        <label className={s.metaField}>
          担当ケアマネージャー
          <select
            className={s.metaInput}
            value={careManagerId}
            disabled={busy || options === null}
            onChange={(e) => setCareManagerId(e.target.value)}
          >
            <option value="">なし</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <p className={s.metaNote}>
          {listFailed
            ? '担当に えらべる方の一覧を 読みこめませんでした。ほかの項目は 変えられます'
            : '担当を 変えると、本人の記録を 見られる方も 変わります。本人に 伝えてから 変えてください'}
        </p>
        {error && (
          <div className={s.goalDialogError}>
            <FieldMessage>{error}</FieldMessage>
          </div>
        )}
        <div className={s.goalDialogButtons}>
          <Button disabled={busy} onClick={() => void save()}>
            {busy ? '保存しています…' : 'この内容にする'}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            変えずに もどる
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
