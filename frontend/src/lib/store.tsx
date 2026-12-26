import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Draft, FinmateApi } from '../api/client';
import { enqueueOutbox, loadCachedData, loadOutbox, saveCachedData, saveOutbox, type OutboxItem } from './offline';
import type { AlertPrefs, Budget, Category, Data, Goal, GroupBill, Payment, PaymentMethod, Profile, RegularBill, SplitMethod, Transaction } from './types';

type Status = 'loading' | 'ready' | 'error';
const upsert = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list];

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (typeof err === 'object' && err !== null && (err as { isNetwork?: boolean }).isNetwork) return true;
  if (err instanceof TypeError) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : '';
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('unable to connect') ||
    msg.includes('backend server is not running')
  );
}

function useStoreValue(api: FinmateApi) {
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && navigator.onLine === false
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(() => loadOutbox().length);

  const load = useCallback(async () => {
    setStatus((prev) => (prev === 'ready' ? prev : 'loading'));
    try {
      const fresh = await api.load();
      saveCachedData(fresh);
      setData(fresh);
      setIsOffline(false);
      setStatus('ready');
    } catch (err) {
      const cached = loadCachedData();
      if (cached && isNetworkFailure(err)) {
        setData(cached);
        setIsOffline(true);
        setStatus('ready');
      } else {
        setStatus('error');
      }
    }
  }, [api]);

  const syncNow = useCallback(async () => {
    const queue = loadOutbox();
    if (!queue.length) {
      setPendingSyncCount(0);
      return 0;
    }
    const remaining: OutboxItem[] = [];
    let synced = 0;
    for (let i = 0; i < queue.length; i += 1) {
      const item = queue[i];
      try {
        if (item.kind === 'transaction') {
          await api.saveTransaction(item.payload, item.idempotencyKey);
        } else {
          await api.saveGroupBill(item.groupId, item.payload, item.idempotencyKey);
        }
        synced += 1;
      } catch (err) {
        if (isNetworkFailure(err)) {
          remaining.push(...queue.slice(i));
          break;
        }
        /* drop malformed offline draft only if server rejects permanently */
      }
    }
    saveOutbox(remaining);
    setPendingSyncCount(remaining.length);
    if (synced > 0) {
      await load();
      window.dispatchEvent(new Event('finmate-notifications-updated'));
    }
    return synced;
  }, [api, load]);

  useEffect(() => {
    void load();
    const onReload = () => void load();
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
      void syncNow().then((n) => {
        if (n === 0) void load();
      });
    };
    window.addEventListener('finmate-reload-store', onReload);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('finmate-reload-store', onReload);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, [load, syncNow]);

  const actions = useMemo(() => {
    const patch = (fn: (d: Data) => Partial<Data>) =>
      setData((d) => {
        if (!d) return d;
        const next = { ...d, ...fn(d) };
        saveCachedData(next);
        return next;
      });
    const inGroup = (id: string, fn: (g: Data['groups'][number]) => Partial<Data['groups'][number]>) =>
      patch((d) => ({ groups: d.groups.map((g) => (g.id === id ? { ...g, ...fn(g) } : g)) }));
    return {
      async saveTransaction(t: Draft<Transaction>, idempotencyKey?: string) {
        const key = idempotencyKey || `offline-tx-${Date.now()}`;
        try {
          const saved = await api.saveTransaction(t, key);
          patch((d) => ({ transactions: upsert(d.transactions, saved) }));
          window.dispatchEvent(new Event('finmate-notifications-updated'));
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
          const queued = enqueueOutbox({
            id: `queued-${Date.now()}`,
            kind: 'transaction',
            payload: t,
            idempotencyKey: key,
            createdAt: new Date().toISOString(),
          });
          setPendingSyncCount(queued.length);
          setIsOffline(true);
          const optimistic: Transaction = {
            ...t,
            id: t.id || `offline_${Date.now()}`,
          };
          patch((d) => ({ transactions: upsert(d.transactions, optimistic) }));
        }
      },
      async deleteTransaction(id: string) {
        await api.deleteTransaction(id);
        patch((d) => ({ transactions: d.transactions.filter((t) => t.id !== id) }));
      },
      async createGroup(input: {
        name: string;
        type: string;
        description?: string;
        requiredApprovals?: number;
        defaultSplit?: SplitMethod;
        defaultMethod?: PaymentMethod;
        friends: string[];
        contacts?: Array<{ name: string; email?: string | null; phone?: string | null }>;
      }) {
        const g = await api.createGroup(input);
        patch((d) => ({ groups: [...d.groups, g] }));
        return g.id;
      },
      async renameGroup(
        id: string,
        name: string,
        requiredApprovals?: number,
        extras?: {
          description?: string;
          type?: string;
          defaultSplit?: SplitMethod;
          defaultMethod?: PaymentMethod;
        }
      ) {
        await api.renameGroup(id, name, requiredApprovals, extras);
        inGroup(id, () => ({
          name,
          ...(requiredApprovals !== undefined ? { requiredApprovals } : {}),
          ...(extras?.description !== undefined ? { description: extras.description } : {}),
          ...(extras?.type !== undefined ? { type: extras.type } : {}),
          ...(extras?.defaultSplit !== undefined ? { defaultSplit: extras.defaultSplit } : {}),
          ...(extras?.defaultMethod !== undefined ? { defaultMethod: extras.defaultMethod } : {}),
        }));
      },
      async deleteGroup(id: string) {
        await api.deleteGroup(id);
        patch((d) => ({ groups: d.groups.filter((g) => g.id !== id) }));
      },
      async removeGroupMember(gid: string, uid: string) {
        await api.removeGroupMember(gid, uid);
        inGroup(gid, (g) => ({ members: g.members.filter((m) => m.id !== uid) }));
      },
      async saveGroupBill(gid: string, b: Draft<GroupBill>, idempotencyKey?: string) {
        const key = idempotencyKey || `offline-gb-${Date.now()}`;
        try {
          const saved = await api.saveGroupBill(gid, b, key);
          inGroup(gid, (g) => ({ bills: upsert(g.bills, saved) }));
          window.dispatchEvent(new Event('finmate-notifications-updated'));
        } catch (err) {
          if (!isNetworkFailure(err)) throw err;
          const queued = enqueueOutbox({
            id: `queued-${Date.now()}`,
            kind: 'group_bill',
            groupId: gid,
            payload: b,
            idempotencyKey: key,
            createdAt: new Date().toISOString(),
          });
          setPendingSyncCount(queued.length);
          setIsOffline(true);
          const optimistic: GroupBill = {
            ...b,
            id: b.id || `offline_${Date.now()}`,
          };
          inGroup(gid, (g) => ({ bills: upsert(g.bills, optimistic) }));
        }
      },
      async deleteGroupBill(gid: string, id: string) {
        await api.deleteGroupBill(gid, id);
        inGroup(gid, (g) => ({ bills: g.bills.filter((b) => b.id !== id) }));
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async cancelPendingGroupBill(gid: string, id: string) {
        await api.cancelPendingGroupBill(gid, id);
        inGroup(gid, (g) => ({ bills: g.bills.filter((b) => b.id !== id) }));
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async approveGroupBill(gid: string, id: string) {
        await api.approveGroupBill(gid, id);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async rejectGroupBill(gid: string, id: string, note?: string) {
        await api.rejectGroupBill(gid, id, note);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async savePayment(gid: string, p: Draft<Payment>, idempotencyKey?: string) {
        await api.savePayment(gid, p, idempotencyKey);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async confirmPayment(gid: string, sid: string) {
        await api.confirmPayment(gid, sid);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async cancelPayment(gid: string, sid: string) {
        await api.cancelPayment(gid, sid);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async saveBudget(budget: Budget) {
        await api.saveBudget(budget);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async deleteBudget(budgetId: number) {
        await api.deleteBudget(budgetId);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async saveGoal(g: Draft<Goal>) {
        const saved = await api.saveGoal(g);
        patch((d) => ({ goals: upsert(d.goals, saved) }));
        await load();
      },
      async depositGoal(id: string, amount: number, note?: string) {
        await api.depositGoal(id, amount, note);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async withdrawGoal(id: string, amount: number, note?: string) {
        await api.withdrawGoal(id, amount, note);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async saveRegularBill(b: Draft<RegularBill>) {
        const saved = await api.saveRegularBill(b);
        patch((d) => ({ regularBills: upsert(d.regularBills, saved) }));
        await load();
      },
      async pauseRegularBill(id: string) {
        await api.pauseRegularBill(id);
        await load();
      },
      async resumeRegularBill(id: string) {
        await api.resumeRegularBill(id);
        await load();
      },
      async cancelRegularBill(id: string) {
        await api.cancelRegularBill(id);
        await load();
      },
      async logRegularBillNow(id: string) {
        await api.logRegularBillNow(id);
        await load();
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async deleteGoal(id: string) {
        await api.deleteGoal(id);
        patch((d) => ({ goals: d.goals.filter((g) => g.id !== id) }));
      },
      async deleteRegularBill(id: string) {
        await api.deleteRegularBill(id);
        patch((d) => ({ regularBills: d.regularBills.filter((b) => b.id !== id) }));
      },
      async saveCategory(c: Category) {
        await api.saveCategory(c);
        patch((d) => ({ categories: [...d.categories, c] }));
      },
      async deleteCategory(name: string, kind: 'expense' | 'income' = 'expense') {
        await api.deleteCategory(name, kind);
        patch((d) => ({
          categories: d.categories.filter((c) => !(c.name === name && c.kind === kind)),
        }));
      },
      async saveAlerts(alerts: AlertPrefs) {
        await api.saveAlerts(alerts);
        patch(() => ({ alerts }));
      },
      async markNoticeRead(id: string) {
        await api.markNoticeRead(id);
        patch((d) => ({ notices: d.notices.map((x) => (x.id === id ? { ...x, read: true } : x)) }));
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async markNoticesRead() {
        await api.markNoticesRead();
        patch((d) => ({ notices: d.notices.map((x) => ({ ...x, read: true })) }));
        window.dispatchEvent(new Event('finmate-notifications-updated'));
      },
      async saveProfile(profile: Profile) {
        await api.saveProfile(profile);
        patch(() => ({ profile }));
      },
    };
  }, [api]);

  return { api, data, status, isOffline, pendingSyncCount, reload: load, syncNow, ...actions };
}

type Store = ReturnType<typeof useStoreValue>;
const Ctx = createContext<Store | null>(null);

export function FinmateProvider({ api, children }: { api: FinmateApi; children: ReactNode }) {
  return <Ctx.Provider value={useStoreValue(api)}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore needs FinmateProvider above it');
  return s;
}

export function useData() {
  const { data } = useStore();
  if (!data) throw new Error('useData needs loaded data');
  return data;
}
