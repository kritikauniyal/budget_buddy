import {
  Bell,
  CalendarDays,
  CheckCircle2,
  Circle,
  Eye,
  EyeOff,
  FileChartColumn,
  Moon,
  ReceiptIndianRupee as Receipt,
  Sun,
  Users,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ActivationMilestones, WelfareGuardrail } from '../api/client';
import { cn } from '../lib/cn';
import { addDays, daysLeftInMonth, inRange, monthName, niceDate, parse, rangeFor, today } from '../lib/dates';
import { go, useTheme } from '../lib/hooks';
import { limitStatus, money, whoPaysWhom, type Debt } from '../lib/money';
import { entriesOf, type Entry } from '../lib/report';
import { useData, useStore } from '../lib/store';
import type { Group, Transaction } from '../lib/types';
import { SettleSheet } from '../forms/SettleSheet';
import { Button, Card, CardHeader, CategoryIcon, EmptyState, IconButton, Progress, Row } from '../ui';
import type { AddRequest } from '../forms/AddSheet';
import { Logo } from './Shell';

const weekday = (s: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short' }).format(parse(s));
const total = (l: { amount: number }[]) => l.reduce((n, t) => n + t.amount, 0);

export function EntryRow({
  e,
  hide,
  onOpen,
  withDate,
}: {
  e: Entry;
  hide?: boolean;
  withDate?: boolean;
  onOpen: (t: Transaction) => void;
}) {
  const { transactions } = useData();
  const open = () => {
    if (e.groupId) return go(`group/${e.groupId}`);
    const t = transactions.find((x) => x.id === e.id);
    if (t) onOpen(t);
  };
  return (
    <Row
      onClick={open}
      lead={<CategoryIcon name={e.kind === 'income' ? 'income' : e.category} />}
      title={e.title}
      note={[
        withDate && niceDate(e.date),
        e.group ? `${e.group}, your part` : withDate ? e.method : [e.category, e.method].filter(Boolean).join(', '),
      ]
        .filter(Boolean)
        .join(', ')}
      end={
        <span className={cn('text-body font-bold tabular-nums', e.kind === 'income' && 'text-good')}>
          {hide ? '₹••••' : `${e.kind === 'income' ? '+' : ''}${money(e.amount)}`}
        </span>
      }
    />
  );
}

export function Home({
  onAdd,
  onOpen,
  onBudget,
  onNavigate,
}: {
  onAdd: (r: AddRequest) => void;
  onOpen: (t: Transaction) => void;
  onBudget: () => void;
  onNavigate?: (page: string) => void;
}) {
  const d = useData();
  const { api, isOffline, pendingSyncCount, syncNow } = useStore();
  const [theme, setTheme] = useTheme();
  const isDark = theme === 'dark';
  const [hide, setHide] = useState(false);
  const [settle, setSettle] = useState<{ group: Group; debt: Debt } | null>(null);
  const [day, setDay] = useState(today());
  const [welfare, setWelfare] = useState<WelfareGuardrail | null>(null);
  const [milestones, setMilestones] = useState<ActivationMilestones | null>(null);

  useEffect(() => {
    api.getWelfareGuardrail().then(setWelfare).catch(() => {});
  }, [api]);

  const showOnboardingCard = !d.transactions.length && !d.groups.length;
  useEffect(() => {
    if (!showOnboardingCard) return;
    api.getActivationMilestones().then(setMilestones).catch(() => {});
  }, [api, showOnboardingCard]);

  const monthRange = rangeFor('month', { from: '', to: '' });
  const spentList = d.transactions.filter((t) => t.kind === 'expense');
  const spent = total(spentList.filter((t) => inRange(t.date, monthRange)));
  const left = d.budget.total - spent;
  const s = limitStatus(spent, d.budget.total);
  const show = (n: number) => (hide ? '₹••••' : money(n));
  const unread = d.notices.filter((n) => !n.read).length;

  const debts = d.groups.flatMap((group) =>
    whoPaysWhom(group)
      .filter((x) => x.from === 'me' || x.to === 'me')
      .map((debt) => ({ group, debt }))
  );
  const pendingBillsCount = d.groups.reduce(
    (acc, g) => acc + g.bills.filter((b) => b.amount === null).length,
    0
  );
  const pendingApprovalCount = d.groups.reduce(
    (acc, g) => acc + g.bills.filter((b) => b.status === 'pending_approval').length,
    0
  );
  const pendingSettlementApprovalCount = d.groups.reduce(
    (acc, g) => acc + g.payments.filter((p) => p.status === 'recorded' && p.canConfirm).length,
    0
  );

  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today(), i - 6);
    return {
      date,
      sum: total(entriesOf(d, 'all').filter((t) => t.kind === 'expense' && t.date === date)),
    };
  });
  const max = Math.max(...week.map((w) => w.sum), 1);
  const all = entriesOf(d, 'all');
  const recent = all.slice(0, 5);

  const nav = (hash: string, page: string) => {
    if (onNavigate) onNavigate(page);
    go(hash);
  };

  return (
    <>
      <header className="mb-5 flex min-h-11 items-center gap-1">
        <span className="md:hidden">
          <Logo size={44} />
        </span>
        <h1 className="ml-2 flex-1 truncate text-title md:ml-0">Hi, {d.profile.name}</h1>
        <IconButton
          icon={isDark ? Sun : Moon}
          label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={() => setTheme(isDark ? 'light' : 'dark')}
        />
        <IconButton icon={Bell} label="Alerts" badge={unread} onClick={() => nav('alerts', 'Notifications')} />
        <button
          type="button"
          aria-label="Your account"
          onClick={() => nav('account', 'Account')}
          className="ml-1 grid size-11 shrink-0 place-items-center rounded-full bg-hero text-heading text-on-hero hover:opacity-90"
        >
          {d.profile.name[0]?.toUpperCase() || 'F'}
        </button>
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <section aria-label="This month" className="rounded-2xl bg-hero p-5 text-on-hero">
            <div className="flex items-center justify-between text-body text-on-hero-muted">
              {d.budget.total
                ? left < 0
                  ? 'Over budget by'
                  : `Left to spend in ${monthName()}`
                : `Spent in ${monthName()}`}
              <IconButton
                icon={hide ? EyeOff : Eye}
                label={hide ? 'Show amounts' : 'Hide amounts'}
                className="-my-2 -mr-2 text-on-hero-muted hover:bg-white/10 active:bg-white/20"
                onClick={() => setHide(!hide)}
              />
            </div>
            <p className="text-display tabular-nums">{show(d.budget.total ? Math.abs(left) : spent)}</p>

            {d.budget.total ? (
              <>
                <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-white/20">
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width] duration-(--duration-sheet)',
                      s.tone === 'over' ? 'bg-[#FFB08A]' : 'bg-white'
                    )}
                    style={{ width: `${Math.min(100, s.percent)}%` }}
                  />
                </div>
                <p className="mt-3 text-body text-on-hero-muted">
                  {left > 0 ? (
                    <>
                      That&apos;s about <b className="text-on-hero">{show(Math.floor(left / daysLeftInMonth()))} a day</b>.
                      You&apos;ve spent {show(spent)} of {show(d.budget.total)}.
                    </>
                  ) : (
                    <>
                      You&apos;ve spent {show(spent)} of {show(d.budget.total)}.
                    </>
                  )}
                </p>
                {!!d.groups.length && (
                  <p className="mt-1 text-label font-medium text-on-hero-muted">
                    Your own spending, without group bills.
                  </p>
                )}
                {welfare?.enabled && welfare.reserve_amount > 0 && (
                  <p className="mt-1 text-label font-medium text-on-hero-muted">
                    Keeping {show(welfare.reserve_amount)} reserved for essentials.
                  </p>
                )}
              </>
            ) : (
              <Button size="md" variant="secondary" className="mt-4" onClick={onBudget}>
                Set a monthly budget
              </Button>
            )}
          </section>

          <div className="grid grid-cols-2 gap-3 md:hidden">
            <Button icon={Receipt} onClick={() => onAdd({ mode: 'expense' })}>
              Personal
            </Button>
            <Button icon={Users} variant="secondary" onClick={() => onAdd({ mode: 'group' })}>
              Group
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {(
              [
                ['reports', 'Reports', 'Reports', 'See or share', FileChartColumn],
                ['calendar', 'Calendar', 'Calendar', 'Day by day', CalendarDays],
              ] as const
            ).map(([to, page, title, note, Icon]) => (
              <button
                key={to}
                type="button"
                onClick={() => nav(to, page)}
                className="flex min-h-18 min-w-0 items-center gap-3 rounded-xl bg-surface p-3 text-left transition-colors duration-(--duration-fast) hover:bg-surface-hover active:bg-sunk max-[359px]:flex-col max-[359px]:items-start max-[359px]:gap-2"
              >
                <span className="grid size-11 shrink-0 place-items-center rounded-[0.875rem] bg-accent-soft text-accent">
                  <Icon size={22} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-heading">{title}</span>
                  <span className="block text-label font-medium text-muted">{note}</span>
                </span>
              </button>
            ))}
          </div>

          {(pendingBillsCount > 0 || pendingApprovalCount > 0 || pendingSettlementApprovalCount > 0) && (
            <section className="flex items-center justify-between gap-3 rounded-xl bg-warn-soft px-4 py-3 text-ink">
              <div>
                <p className="text-body font-bold text-warn">
                  {pendingBillsCount > 0
                    ? `${pendingBillsCount} pending ${pendingBillsCount === 1 ? 'bill needs' : 'bills need'} confirmation`
                    : pendingSettlementApprovalCount > 0
                      ? `${pendingSettlementApprovalCount} pay ${pendingSettlementApprovalCount === 1 ? 'back awaits' : 'backs await'} your approval`
                      : `${pendingApprovalCount} group ${pendingApprovalCount === 1 ? 'bill' : 'bills'} awaiting member approval`}
                </p>
                <p className="text-label text-muted">Excluded from balances until confirmed and approved.</p>
              </div>
              <Button size="md" variant="secondary" onClick={() => nav('groups', 'Groups')}>
                Review
              </Button>
            </section>
          )}

          {(isOffline || pendingSyncCount > 0) && (
            <section className="flex items-center justify-between gap-3 rounded-xl bg-surface px-4 py-3 text-ink">
              <div className="flex min-w-0 items-center gap-3">
                <WifiOff size={18} className="shrink-0 text-warn" aria-hidden />
                <div className="min-w-0">
                  <p className="text-body font-semibold">
                    {isOffline ? 'Offline mode' : 'Saved offline entries ready'}
                  </p>
                  <p className="text-label text-muted">
                    {pendingSyncCount > 0
                      ? `${pendingSyncCount} ${pendingSyncCount === 1 ? 'entry' : 'entries'} waiting to sync.`
                      : 'Showing your last synced snapshot.'}
                  </p>
                </div>
              </div>
              {pendingSyncCount > 0 && !isOffline && (
                <Button size="md" variant="secondary" onClick={() => void syncNow()}>
                  Sync now
                </Button>
              )}
            </section>
          )}

          {milestones && showOnboardingCard && milestones.completed < milestones.total && (
            <Card>
              <CardHeader
                title={`Getting started (${milestones.completed}/${milestones.total})`}
                action="Help"
                onAction={() => nav('help', 'Help')}
              />
              <div className="mt-3 flex flex-col gap-2">
                {milestones.milestones.map((m) => (
                  <div key={m.id} className="flex items-center gap-2.5 text-body">
                    {m.done ? (
                      <CheckCircle2 size={18} className="shrink-0 text-good" aria-hidden />
                    ) : (
                      <Circle size={18} className="shrink-0 text-muted" aria-hidden />
                    )}
                    <span className={m.done ? 'text-muted line-through' : 'font-medium'}>{m.label}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {debts.slice(0, 2).map((x) => {
            const mine = x.debt.from === 'me';
            const other = x.group.members.find((m) => m.id === (mine ? x.debt.to : x.debt.from))?.name;
            return (
              <section
                key={x.group.id + x.debt.from + x.debt.to}
                className={cn(
                  'flex flex-wrap items-center gap-3 rounded-xl py-3 pl-4 pr-3',
                  mine ? 'bg-danger-soft' : 'bg-good-soft'
                )}
              >
                <div className="min-w-32 flex-1">
                  <p className="text-body font-bold">
                    {mine ? `You owe ${other} ${money(x.debt.amount)}` : `${other} owes you ${money(x.debt.amount)}`}
                  </p>
                  <p className="truncate text-label font-medium text-muted">{x.group.name}</p>
                </div>
                <Button size="md" variant={mine ? 'danger' : 'secondary'} onClick={() => setSettle(x)}>
                  {mine ? 'Pay back' : 'Got paid'}
                </Button>
              </section>
            );
          })}
          {debts.length > 2 && (
            <Button variant="link" size="md" className="-my-3 self-start" onClick={() => nav('groups', 'Groups')}>
              See {debts.length - 2} more
            </Button>
          )}

          <section>
            <div className="mb-1 flex items-center justify-between">
              <h2 className="text-title">Recent</h2>
              <Button variant="link" size="md" className="-mr-2" onClick={() => nav('money', 'Transactions')}>
                See all
              </Button>
            </div>
            <Card className="p-1">
              {recent.length ? (
                recent.map((t) => <EntryRow key={t.id} e={t} hide={hide} withDate onOpen={onOpen} />)
              ) : (
                <EmptyState
                  icon={Receipt}
                  title="Nothing here yet"
                  body="Add your first expense. It takes a few seconds."
                  action="Add expense"
                  onAction={() => onAdd({ mode: 'expense' })}
                />
              )}
            </Card>
          </section>
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <div className="flex items-baseline justify-between">
              <h2 className="text-heading">Last 7 days</h2>
              <p aria-live="polite" className="text-label tabular-nums">
                {niceDate(day)}, {show(week.find((w) => w.date === day)?.sum ?? 0)}
              </p>
            </div>
            <div className="mt-3 grid grid-cols-7 gap-1.5">
              {week.map((w) => (
                <button
                  key={w.date}
                  type="button"
                  aria-pressed={w.date === day}
                  aria-label={`${weekday(w.date)}, ${niceDate(w.date)}, ${money(w.sum)} spent`}
                  onClick={() => setDay(w.date)}
                  className={cn(
                    'group flex h-30 flex-col justify-end gap-2 rounded-sm text-caption',
                    w.date === day ? 'text-ink' : 'text-muted'
                  )}
                >
                  <span
                    className={cn(
                      'block w-full rounded-sm transition-colors duration-(--duration-fast)',
                      w.date === day ? 'bg-accent' : 'bg-sunk group-hover:bg-sunk-hover'
                    )}
                    style={{ height: Math.max(6, (w.sum / max) * 88) }}
                  />
                  {weekday(w.date)}
                </button>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Coming up" action="See bills" onAction={() => nav('plan/bills', 'Recurring')} />
            {d.regularBills
              .filter((b) => b.active)
              .slice(0, 3)
              .map((b) => (
                <div key={b.id} className="mt-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-body font-semibold">{b.name}</p>
                    <p className="text-label font-medium text-muted">Due {niceDate(b.nextDue)}</p>
                  </div>
                  <p className="text-body font-bold tabular-nums">{show(b.amount)}</p>
                </div>
              ))}
            {!d.regularBills.some((b) => b.active) && <p className="mt-2 text-body text-muted">No bills coming up.</p>}
          </Card>

          <Card>
            <CardHeader title="Savings goals" action="See goals" onAction={() => nav('plan/goals', 'Savings')} />
            {d.goals.slice(0, 2).map((g) => (
              <div key={g.id} className="mt-3.5">
                <div className="mb-2 flex justify-between text-body font-semibold">
                  <span>{g.name}</span>
                  <span>{g.target > 0 ? Math.floor((g.saved / g.target) * 100) : 0}%</span>
                </div>
                <Progress label={g.name} percent={g.target > 0 ? (g.saved / g.target) * 100 : 0} />
              </div>
            ))}
            {!d.goals.length && <p className="mt-2 text-body text-muted">No goals yet.</p>}
          </Card>
        </div>
      </div>

      {settle && (
        <SettleSheet
          group={settle.group}
          debt={debts.some((x) => x.group.id === settle.group.id) ? settle.debt : null}
          onClose={() => setSettle(null)}
        />
      )}
    </>
  );
}
