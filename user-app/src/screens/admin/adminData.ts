import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAppState } from '../../flow/AppState';
import { canSeeUser, summarize, visibleUsers, type AdminViewUser, type UserSummary } from '../../lib/admin';
import { fetchAdminUserDetail, fetchAdminUsers } from '../../lib/adminServer';
import { now } from '../../lib/dates';
import { serverConfig } from '../../lib/serverConfig';
import { getStore, useStore } from '../../lib/store';
import type { AdminAccount } from '../../lib/types';

/**
 * 利用者の一覧（AM-02・AP-02）のデータ。
 * 一覧を開いたとき・「更新」「最新にする」を押したときの データを出し、その時点を表示する（N-19）。
 */
export function useAdminSnapshot(account: AdminAccount) {
  const isServer = serverConfig.status === 'on';
  const takeLocal = useCallback(() => {
    const at = now();
    return { at, list: visibleUsers(account, getStore().users).map((u) => summarize(u, at)) };
  }, [account]);

  const [snapshot, setSnapshot] = useState<{ at: Date; list: UserSummary[]; loading: boolean; error: string | null }>(() => {
    if (isServer) return { at: now(), list: [], loading: true, error: null };
    const local = takeLocal();
    return { at: local.at, list: local.list, loading: false, error: null };
  });

  const seqRef = useRef(0);

  const refreshServer = useCallback(async () => {
    const seq = ++seqRef.current;
    setSnapshot((prev) => ({ ...prev, loading: true, error: null }));
    const res = await fetchAdminUsers();
    if (seq !== seqRef.current) return;
    if (res.status === 'ok') {
      setSnapshot({
        at: res.fetchedAt,
        list: res.users.map((u) => summarize(u, res.fetchedAt, res.today)),
        loading: false,
        error: null,
      });
      return;
    }
    if (res.status === 'offline') {
      setSnapshot((prev) => ({
        ...prev,
        loading: false,
        error: '通信できません。インターネットへの つながりを 確かめて、もう一度 ためしてください',
      }));
    }
  }, []);

  useEffect(() => {
    if (!isServer) return;
    void refreshServer();
  }, [isServer, account.id, refreshServer]);

  const refresh = useCallback(() => {
    if (isServer) {
      void refreshServer();
      return;
    }
    const local = takeLocal();
    setSnapshot({ at: local.at, list: local.list, loading: false, error: null });
  }, [isServer, refreshServer, takeLocal]);

  return {
    fetchedAt: snapshot.at,
    list: snapshot.list,
    loading: snapshot.loading,
    error: snapshot.error,
    refresh,
  };
}

/**
 * 測定結果（AM-03・AP-03）で見ている利用者。
 * 本人が共有をやめたら すぐに見られなくなる（N-14）ので、いつも 今のデータで確かめる。
 */
export function useAdminSelectedUser(): {
  account: AdminAccount;
  user: AdminViewUser | null;
  summary: UserSummary | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
} {
  const { admin, adminUserId } = useAppState();
  if (!admin) throw new Error('管理者のログインが 必要です');

  const isServer = serverConfig.status === 'on';
  const localUser = useStore((s) => (isServer ? null : s.users.find((u) => u.id === adminUserId) ?? null));
  const localVisible = !isServer && localUser && canSeeUser(admin, localUser) ? localUser : null;
  const localSummary = useMemo(() => (localVisible ? summarize(localVisible, now()) : null), [localVisible]);

  const [remote, setRemote] = useState<{
    user: AdminViewUser | null;
    summary: UserSummary | null;
    loading: boolean;
    error: string | null;
  }>(() => ({ user: null, summary: null, loading: isServer && Boolean(adminUserId), error: null }));

  const seqRef = useRef(0);

  const loadRemote = useCallback(async () => {
    if (!isServer) return;
    if (!adminUserId) {
      setRemote({ user: null, summary: null, loading: false, error: null });
      return;
    }
    const seq = ++seqRef.current;
    setRemote((prev) => ({ ...prev, loading: true, error: null }));
    const res = await fetchAdminUserDetail(adminUserId);
    if (seq !== seqRef.current) return;
    if (res.status === 'ok') {
      setRemote({
        user: res.user,
        summary: summarize(res.user, res.fetchedAt, res.today),
        loading: false,
        error: null,
      });
      return;
    }
    if (res.status === 'forbidden') {
      setRemote({ user: null, summary: null, loading: false, error: null });
      return;
    }
    if (res.status === 'offline') {
      setRemote((prev) => ({
        ...prev,
        loading: false,
        error: '通信できません。インターネットへの つながりを 確かめて、もう一度 ためしてください',
      }));
    }
  }, [isServer, adminUserId]);

  useEffect(() => {
    if (isServer) void loadRemote();
  }, [isServer, admin.id, loadRemote]);

  if (!isServer) {
    return {
      account: admin,
      user: localVisible,
      summary: localSummary,
      loading: false,
      error: null,
      refresh: () => {},
    };
  }

  return {
    account: admin,
    user: remote.user,
    summary: remote.summary,
    loading: remote.loading,
    error: remote.error,
    refresh: () => {
      void loadRemote();
    },
  };
}

/** 並び順・期間などの おぼえ（ページを開いている間だけ。読みこみなおすと はじめにもどる） */
const remembered = new Map<string, unknown>();

/** 一覧の並び順・期間などを このページの間 おぼえておく（一覧→詳しく→一覧 と もどっても そのまま） */
export function useRemembered<T>(key: string, initial: T, isValid: (v: unknown) => v is T): [T, (v: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const saved = remembered.get(key);
    return isValid(saved) ? saved : initial;
  });
  const set = useCallback(
    (v: T) => {
      setValue(v);
      remembered.set(key, v);
    },
    [key],
  );
  return [value, set];
}

export const isPeriod = (v: unknown): v is 'week' | 'month' => v === 'week' || v === 'month';
