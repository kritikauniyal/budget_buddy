import { Pencil, PiggyBank, Plus, Repeat, Target } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn';
import { daysLeftInMonth, inRange, monthName, niceDate, rangeFor } from '../lib/dates';
import { go } from '../lib/hooks';
import { limitStatus, money } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { Goal, RegularBill } from '../lib/types';
import { BillSheet, DepositSheet, GoalSheet } from '../forms/PlanSheets';
import { Button, Card, CategoryIcon, EmptyState, IconButton, Progress, Segmented, Switch, useSave } from '../ui';
import { PageHeader } from './Shell';

const toneText = { ok: 'text-muted', close: 'text-warn', over: 'text-danger' };
export type PlanTab = 'budget' | 'goals' | 'bills';

export function Plan({ tab, onBudget }: { tab: PlanTab; onBudget: () => void }) {
  const store = useStore();
  const d = useData();
  const { run } = useSave();
  const [sheet, setSheet] = useState<'goal' | 'bill' | null>(null);
  const [goal, setGoal] = useState<Goal | null>(null);
  const [editGoal, setEditGoal] = useState<Goal | null>(null);
  const [editBill, setEditBill] = useState<RegularBill | null>(null);
  const newGoal = () => { setEditGoal(null); setSheet('goal'); };
  const newBill = () => { setEditBill(null); setSheet('bill'); };
  const month = rangeFor('month', { from: '', to: '' });
  const spent = d.transactions.filter((t) => t.kind === 'expense' && inRange(t.date, month));
  const total = spent.reduce((n, t) => n + t.amount, 0);
  const s = limitStatus(total, d.budget.total);
  const limits = Object.entries(d.budget.limits).map(([name, limit]) => { const used = spent.filter((t) => t.category === name).reduce((n, t) => n + t.amount, 0); return { name, limit, used, ...limitStatus(used, limit) }; }).sort((a, b) => b.percent - a.percent);
  const action = { budget: d.budget.total ? <Button size="md" variant="secondary" icon={Pencil} onClick={onBudget}>Change</Button> : null, goals: d.goals.length ? <Button size="md" icon={Plus} onClick={newGoal}>New goal</Button> : null, bills: d.regularBills.length ? <Button size="md" icon={Plus} onClick={newBill}>New bill</Button> : null }[tab];
  return (
    <>
      <PageHeader title="Plan" action={action} />
      <div className="mb-5 md:max-w-md"><Segmented label="Plan sections" value={tab} onChange={(t) => go(`plan/${t}`)} options={[{ value: 'budget', label: 'Budget' }, { value: 'goals', label: 'Goals' }, { value: 'bills', label: 'Bills' }]} /></div>
      <div key={tab} className="fm-enter">
        {tab === 'budget' && (d.budget.total ? (
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <Card><p className="text-label text-muted">{total > d.budget.total ? 'Over budget by' : `Left to spend in ${monthName()}`}</p><p className="mb-3 text-title-lg tabular-nums">{money(Math.abs(d.budget.total - total))}</p><Progress label="Monthly budget" percent={s.percent} tone={s.tone} /><p className="mt-3 text-body text-muted">{money(total)} spent of {money(d.budget.total)}. {daysLeftInMonth()} {daysLeftInMonth() === 1 ? 'day' : 'days'} left.</p>{!!d.groups.length && <p className="mt-1 text-label font-medium text-muted">Your own spending. Group bills aren't counted here.</p>}</Card>
            <section className="flex flex-col gap-3"><h2 className="text-heading">Limits by category</h2>{limits.map((l) => <Card key={l.name} className="flex items-center gap-3 p-3.5"><CategoryIcon name={l.name} /><div className="min-w-0 flex-1"><div className="mb-2 flex justify-between gap-2"><span className="text-body font-bold">{l.name}</span><span className={cn('text-label font-bold', toneText[l.tone])}>{l.text}</span></div><Progress label={l.name} percent={l.percent} tone={l.tone} /><p className="mt-1.5 text-label font-medium text-muted">{money(l.used)} of {money(l.limit)}</p></div></Card>)}{!limits.length && <Card><p className="text-body text-muted">Want to watch one kind of spending? Tap Change and set a limit for it.</p></Card>}</section>
          </div>
        ) : <Card><EmptyState icon={Target} title="Set a monthly budget" body="Pick one number. We'll tell you what's left each day." action="Set budget" onAction={onBudget} /></Card>)}
        {tab === 'goals' && (d.goals.length ? <div className="grid gap-4 md:grid-cols-2">{d.goals.map((g) => { const done = g.saved >= g.target; return <Card key={g.id}><div className="mb-3 flex items-center gap-1 text-heading"><h2 className="min-w-0 truncate">{g.name}</h2><IconButton icon={Pencil} label={`Edit ${g.name}`} className="-my-2.5 mr-auto text-muted" onClick={() => { setEditGoal(g); setSheet('goal'); }} /><span className={done ? 'text-good' : 'text-accent'}>{Math.min(100, Math.floor((g.saved / g.target) * 100))}%</span></div><Progress label={g.name} percent={(g.saved / g.target) * 100} /><div className="mt-3 flex items-end justify-between gap-3"><div><p className="text-body font-semibold tabular-nums">{money(g.saved)} of {money(g.target)}</p><p className="text-label font-medium text-muted">{done ? 'You did it!' : g.by ? `Finish by ${niceDate(g.by)}` : `${money(g.target - g.saved)} to go`}</p></div>{!done && <Button size="md" variant="quiet" onClick={() => setGoal(g)}>Add money</Button>}</div></Card>; })}</div> : <Card><EmptyState icon={PiggyBank} title="Save for something" body="A trip, a phone or a rainy day. Track it here." action="New goal" onAction={newGoal} /></Card>)}
        {tab === 'bills' && (d.regularBills.length ? <Card className="py-1.5 md:max-w-2xl">{d.regularBills.map((b) => <div key={b.id} className="flex items-center gap-1 border-b border-line last:border-0"><button type="button" onClick={() => { setEditBill(b); setSheet('bill'); }} className="-ml-2 flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 text-left hover:bg-surface-hover active:bg-sunk"><CategoryIcon name={b.category} /><span className="min-w-0 flex-1"><span className="block truncate text-body font-semibold"><span className="sr-only">Edit </span>{b.name}</span><span className="block text-label font-medium text-muted"><b className="font-bold text-ink tabular-nums">{money(b.amount)}</b>, {b.active ? `next on ${niceDate(b.nextDue)}` : 'paused'}</span></span></button><Switch label={b.active ? `Pause ${b.name}` : `Turn on ${b.name}`} hideLabel checked={b.active} onChange={(v) => { void run(() => store.saveRegularBill({ ...b, active: v })); }} /></div>)}</Card> : <Card><EmptyState icon={Repeat} title="Never forget a bill" body="Add rent, Wi-Fi or Netflix once. We'll record it every time." action="New bill" onAction={newBill} /></Card>)}
      </div>
      <GoalSheet goal={editGoal} open={sheet === 'goal'} onClose={() => setSheet(null)} /><BillSheet bill={editBill} open={sheet === 'bill'} onClose={() => setSheet(null)} /><DepositSheet goal={goal} onClose={() => setGoal(null)} />
    </>
  );
}
