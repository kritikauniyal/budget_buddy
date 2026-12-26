import { useMemo, useState } from 'react';
import type { FinmateApi } from './api/client';
import { AddSheet, type AddRequest } from './forms/AddSheet';
import { BudgetSheet } from './forms/PlanSheets';
import { go, useApplyTheme, useRoute } from './lib/hooks';
import { FinmateProvider, useStore } from './lib/store';
import type { Transaction } from './lib/types';
import { Account, Alerts, AlertSettings, Categories, Help, ProfileScreen, Security } from './screens/Account';
import { Auth } from './screens/Auth';
import { Gallery } from './screens/Gallery';
import { Groups, GroupScreen } from './screens/Groups';
import { Home } from './screens/Home';
import { Money, TransactionSheet } from './screens/Money';
import { Calendar, Reports } from './screens/Reports';
import { Plan, type PlanTab } from './screens/Plan';
import { Shell } from './screens/Shell';
import { Card, ErrorState, PageSkeleton, ToastProvider } from './ui';

function Screens({ onSignOut }: { onSignOut: () => void }) {
  const { data, status, reload } = useStore();
  const [route, arg] = useRoute();
  const [add, setAdd] = useState<AddRequest | null>(null);
  const [tx, setTx] = useState<Transaction | null>(null);
  const [budget, setBudget] = useState(false);
  const onBudget = () => setBudget(true);
  const screen = () => {
    if (!data) return status === 'error' ? <Card><ErrorState onRetry={() => void reload()} /></Card> : <PageSkeleton />;
    switch (route) {
      case 'money': return <Money onOpen={setTx} onAdd={setAdd} />;
      case 'calendar': return <Calendar />;
      case 'reports': return <Reports />;
      case 'groups': return <Groups />;
      case 'group': return <GroupScreen key={arg} id={arg} onAdd={setAdd} />;
      case 'plan': return <Plan tab={(['budget', 'goals', 'bills'].includes(arg) ? arg : 'budget') as PlanTab} onBudget={onBudget} />;
      case 'account': return <Account onSignOut={onSignOut} />;
      case 'profile': return <ProfileScreen />;
      case 'alerts': return arg === 'settings' ? <AlertSettings /> : <Alerts />;
      case 'categories': return <Categories />;
      case 'security': return <Security />;
      case 'help': return <Help />;
      case 'design': return <Gallery />;
      default: return <Home onAdd={setAdd} onOpen={setTx} onBudget={onBudget} />;
    }
  };
  return (
    <Shell route={route} onAdd={() => setAdd({ mode: route === 'group' ? 'group' : 'expense', groupId: route === 'group' ? arg : undefined })}>
      {screen()}
      {data && <><AddSheet request={add} onClose={() => setAdd(null)} /><BudgetSheet open={budget} onClose={() => setBudget(false)} /><TransactionSheet t={tx} onClose={() => setTx(null)} onEdit={(t) => { setTx(null); setAdd({ mode: t.kind, edit: t }); }} /></>}
    </Shell>
  );
}

export function App({ api, signedIn = false }: { api: FinmateApi; signedIn?: boolean }) {
  useApplyTheme();
  const [inside, setInside] = useState(signedIn);
  const screens = useMemo(() => <FinmateProvider api={api}><Screens onSignOut={() => { void api.signOut(); setInside(false); go('home'); }} /></FinmateProvider>, [api]);
  return <ToastProvider>{inside ? screens : <Auth api={api} onDone={() => setInside(true)} />}</ToastProvider>;
}
