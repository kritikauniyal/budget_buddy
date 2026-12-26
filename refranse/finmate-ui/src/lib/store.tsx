import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Draft, FinmateApi } from '../api/client';
import type { AlertPrefs, Budget, Category, Data, Goal, GroupBill, Payment, Profile, RegularBill, Transaction } from './types';

type Status = 'loading' | 'ready' | 'error';
const upsert = <T extends { id: string }>(list: T[], item: T) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list]);

function useStoreValue(api: FinmateApi) {
  const [data, setData] = useState<Data | null>(null);
  const [status, setStatus] = useState<Status>('loading');

  const load = useCallback(async () => {
    setStatus('loading');
    try { setData(await api.load()); setStatus('ready'); } catch { setStatus('error'); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  const actions = useMemo(() => {
    const patch = (fn: (d: Data) => Partial<Data>) => setData((d) => (d ? { ...d, ...fn(d) } : d));
    const inGroup = (id: string, fn: (g: Data['groups'][number]) => Partial<Data['groups'][number]>) => patch((d) => ({ groups: d.groups.map((g) => (g.id === id ? { ...g, ...fn(g) } : g)) }));
    return {
      async saveTransaction(t: Draft<Transaction>) { const saved = await api.saveTransaction(t); patch((d) => ({ transactions: upsert(d.transactions, saved) })); },
      async deleteTransaction(id: string) { await api.deleteTransaction(id); patch((d) => ({ transactions: d.transactions.filter((t) => t.id !== id) })); },
      async createGroup(input: { name: string; type: string; friends: string[] }) { const g = await api.createGroup(input); patch((d) => ({ groups: [...d.groups, g] })); return g.id; },
      async renameGroup(id: string, name: string) { await api.renameGroup(id, name); inGroup(id, () => ({ name })); },
      async deleteGroup(id: string) { await api.deleteGroup(id); patch((d) => ({ groups: d.groups.filter((g) => g.id !== id) })); },
      async saveGroupBill(gid: string, b: Draft<GroupBill>) { const saved = await api.saveGroupBill(gid, b); inGroup(gid, (g) => ({ bills: upsert(g.bills, saved) })); },
      async deleteGroupBill(gid: string, id: string) { await api.deleteGroupBill(gid, id); inGroup(gid, (g) => ({ bills: g.bills.filter((b) => b.id !== id) })); },
      async savePayment(gid: string, p: Draft<Payment>) { const saved = await api.savePayment(gid, p); inGroup(gid, (g) => ({ payments: upsert(g.payments, saved) })); },
      async saveBudget(budget: Budget) { await api.saveBudget(budget); patch(() => ({ budget })); },
      async saveGoal(g: Draft<Goal>) { const saved = await api.saveGoal(g); patch((d) => ({ goals: upsert(d.goals, saved) })); },
      async saveRegularBill(b: Draft<RegularBill>) { const saved = await api.saveRegularBill(b); patch((d) => ({ regularBills: upsert(d.regularBills, saved) })); },
      async deleteGoal(id: string) { await api.deleteGoal(id); patch((d) => ({ goals: d.goals.filter((g) => g.id !== id) })); },
      async deleteRegularBill(id: string) { await api.deleteRegularBill(id); patch((d) => ({ regularBills: d.regularBills.filter((b) => b.id !== id) })); },
      async saveCategory(c: Category) { await api.saveCategory(c); patch((d) => ({ categories: [...d.categories, c] })); },
      async deleteCategory(name: string) { await api.deleteCategory(name); patch((d) => ({ categories: d.categories.filter((c) => c.name !== name) })); },
      async saveAlerts(alerts: AlertPrefs) { await api.saveAlerts(alerts); patch(() => ({ alerts })); },
      async markNoticesRead() { await api.markNoticesRead(); patch((d) => ({ notices: d.notices.map((x) => ({ ...x, read: true })) })); },
      async saveProfile(profile: Profile) { await api.saveProfile(profile); patch(() => ({ profile })); },
    };
  }, [api]);

  return { api, data, status, reload: load, ...actions };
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
