import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  History,
  Pencil,
  PiggyBank,
  Play,
  Plus,
  Repeat,
  Target,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { RecurringExecution, WelfareGuardrail } from '../api/client';
import { cn } from '../lib/cn';
import { daysLeftInMonth, inRange, monthName, niceDate, rangeFor, today } from '../lib/dates';
import { go } from '../lib/hooks';
import { limitStatus, money } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { Budget, Goal, RegularBill } from '../lib/types';
import { confirmAction, confirmDelete } from '../utils/swal';
import {
  BillHistorySheet,
  BillSheet,
  BudgetSheet,
  DepositSheet,
  GoalHistorySheet,
  GoalSheet,
} from '../forms/PlanSheets';
import {
  Badge,
  Button,
  Card,
  CategoryIcon,
  Chip,
  EmptyState,
  IconButton,
  Progress,
  Segmented,
  Switch,
  TextField,
  useSave,
} from '../ui';
import { PageHeader } from './Shell';

const toneText = { ok: 'text-muted', close: 'text-warn', over: 'text-danger' };
export type PlanTab = 'budget' | 'goals' | 'bills';

export function Plan({ tab, onBudget }: { tab: PlanTab; onBudget?: () => void }) {
  const store = useStore();
  const d = useData();
  const { busy, run } = useSave();

  // Budget month/year controls
  const now = new Date();
  const [bMonth, setBMonth] = useState(now.getMonth() + 1);
  const [bYear, setBYear] = useState(now.getFullYear());
  const [monthBudget, setMonthBudget] = useState<Budget | null>(null);
  const [budgetSheetOpen, setBudgetSheetOpen] = useState(false);

  // Goals state
  const [goalFilter, setGoalFilter] = useState<'all' | 'active' | 'overdue' | 'completed'>('all');
  const [goalModal, setGoalModal] = useState<{ goal: Goal; mode: 'deposit' | 'withdraw' } | null>(null);
  const [historyGoal, setHistoryGoal] = useState<Goal | null>(null);
  const [editGoal, setEditGoal] = useState<Goal | null>(null);

  // Recurring state
  const [billFilter, setBillFilter] = useState<'all' | 'upcoming' | 'paused' | 'cancelled' | 'generated'>('all');
  const [editBill, setEditBill] = useState<RegularBill | null>(null);
  const [historyBill, setHistoryBill] = useState<RegularBill | null>(null);
  const [executions, setExecutions] = useState<RecurringExecution[]>([]);
  const [welfare, setWelfare] = useState<WelfareGuardrail | null>(null);
  const [reserveInput, setReserveInput] = useState('');

  const [sheet, setSheet] = useState<'goal' | 'bill' | null>(null);

  const loadWelfare = useCallback(async () => {
    try {
      const w = await store.api.getWelfareGuardrail();
      setWelfare(w);
      setReserveInput(w.reserve_amount > 0 ? String(w.reserve_amount) : '');
    } catch {
      /* ignore if offline */
    }
  }, [store.api]);

  useEffect(() => {
    if (tab === 'budget') {
      void loadWelfare();
    }
  }, [tab, loadWelfare]);

  const loadSelectedBudget = useCallback(async () => {
    try {
      setMonthBudget(await store.api.getBudgetMonth(bMonth, bYear));
    } catch {
      setMonthBudget(null);
    }
  }, [store.api, bMonth, bYear]);

  useEffect(() => {
    if (tab === 'budget') {
      void loadSelectedBudget();
    }
  }, [tab, loadSelectedBudget, d.budget]);

  useEffect(() => {
    if (tab === 'bills') {
      store.api
        .getAllRecurringExecutions()
        .then((res) => setExecutions(res || []))
        .catch(() => setExecutions([]));
    }
  }, [tab, store.api, d.regularBills]);

  const activeBudget =
    bMonth === now.getMonth() + 1 && bYear === now.getFullYear() ? (monthBudget ?? d.budget) : (monthBudget ?? d.budget);

  const shiftBudgetMonth = (delta: number) => {
    const dt = new Date(bYear, bMonth - 1 + delta, 1);
    setBMonth(dt.getMonth() + 1);
    setBYear(dt.getFullYear());
  };

  // Compute month spending from confirmed personal expenses (or backend categoryDetails when provided)
  const targetRange = {
    from: `${bYear}-${String(bMonth).padStart(2, '0')}-01`,
    to: new Date(bYear, bMonth, 0).toISOString().slice(0, 10),
  };
  const customOrMonthRange =
    activeBudget.from && activeBudget.to
      ? { from: activeBudget.from, to: activeBudget.to }
      : bMonth === now.getMonth() + 1 && bYear === now.getFullYear()
        ? rangeFor('month', { from: '', to: '' })
        : targetRange;

  const spent = d.transactions.filter((t) => t.kind === 'expense' && inRange(t.date, customOrMonthRange));
  const totalSpent = spent.reduce((n, t) => n + t.amount, 0);
  const s = limitStatus(totalSpent, activeBudget.total);
  const limits = Object.entries(activeBudget.limits)
    .map(([name, limit]) => {
      const detail = activeBudget.categoryDetails?.find((c) => c.category_name === name);
      const used = detail ? detail.spent_amount : spent.filter((t) => t.category === name).reduce((n, t) => n + t.amount, 0);
      return { name, limit, used, categoryId: detail?.category_id, ...limitStatus(used, limit) };
    })
    .sort((a, b) => b.percent - a.percent);

  const newGoal = () => {
    setEditGoal(null);
    setSheet('goal');
  };
  const newBill = () => {
    setEditBill(null);
    setSheet('bill');
  };

  const todayIso = today();
  const goalStatusOf = (g: Goal): 'completed' | 'overdue' | 'active' => {
    if (g.status === 'completed' || g.saved >= g.target) return 'completed';
    if (g.status === 'overdue' || (g.by && g.by < todayIso)) return 'overdue';
    return 'active';
  };
  const filteredGoals = d.goals.filter((g) => goalFilter === 'all' || goalStatusOf(g) === goalFilter);

  const filteredBills = d.regularBills.filter((b) => {
    if (billFilter === 'upcoming') return b.status !== 'cancelled' && b.active;
    if (billFilter === 'paused') return b.status === 'paused' || (!b.active && b.status !== 'cancelled');
    if (billFilter === 'cancelled') return b.status === 'cancelled';
    return true;
  });

  const handleDeleteBudget = async () => {
    if (!activeBudget.id) return;
    const ok = await confirmDelete({
      title: `Delete ${monthName(`${bYear}-${String(bMonth).padStart(2, '0')}`)} budget?`,
      text: 'This removes the overall budget and category limits for this month. Expenses remain untouched.',
      confirmButtonText: 'Delete budget',
    });
    if (!ok) return;
    await run(
      async () => {
        await store.deleteBudget(activeBudget.id!);
        await loadSelectedBudget();
      },
      { text: 'Budget deleted' }
    );
  };

  const handleToggleBill = async (b: RegularBill) => {
    await run(
      () => (b.active ? store.pauseRegularBill(b.id) : store.resumeRegularBill(b.id)),
      { text: b.active ? `Paused ${b.name}` : `Resumed ${b.name}` }
    );
  };

  const handleLogNow = async (b: RegularBill) => {
    await run(() => store.logRegularBillNow(b.id), { text: `Logged ${b.name} into expenses` });
  };

  const handleCancelBill = async (b: RegularBill) => {
    const ok = await confirmAction({
      title: `Cancel "${b.name}"?`,
      text: 'Stops future scheduled executions while keeping previously generated transactions.',
      confirmButtonText: 'Cancel schedule',
      icon: 'warning',
    });
    if (!ok) return;
    await run(() => store.cancelRegularBill(b.id), { text: `Cancelled ${b.name}` });
  };

  const openBudgetEditor = () => {
    if (onBudget && bMonth === now.getMonth() + 1 && bYear === now.getFullYear()) {
      setBudgetSheetOpen(true);
    } else {
      setBudgetSheetOpen(true);
    }
  };

  const action = {
    budget: activeBudget.total ? (
      <div className="flex items-center gap-2">
        <Button size="md" variant="secondary" icon={Pencil} onClick={openBudgetEditor}>
          Edit
        </Button>
        {activeBudget.id && (
          <IconButton icon={Trash2} label="Delete budget" onClick={() => void handleDeleteBudget()} />
        )}
      </div>
    ) : null,
    goals: d.goals.length ? (
      <Button size="md" icon={Plus} onClick={newGoal}>
        New goal
      </Button>
    ) : null,
    bills: d.regularBills.length ? (
      <Button size="md" icon={Plus} onClick={newBill}>
        New bill
      </Button>
    ) : null,
  }[tab];

  const budgetMonthLabel = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(
    new Date(bYear, bMonth - 1, 1)
  );

  return (
    <>
      <PageHeader title="Plan" action={action} />
      <div className="mb-5 md:max-w-md">
        <Segmented
          label="Plan sections"
          value={tab}
          onChange={(t) => go(`plan/${t}`)}
          options={[
            { value: 'budget', label: 'Budget' },
            { value: 'goals', label: 'Goals' },
            { value: 'bills', label: 'Bills' },
          ]}
        />
      </div>

      <div key={tab} className="fm-enter">
        {tab === 'budget' && (
          <>
            <div className="mb-4 flex items-center justify-between gap-2 md:max-w-md">
              <IconButton icon={ChevronLeft} label="Previous month" onClick={() => shiftBudgetMonth(-1)} />
              <span className="text-heading">{budgetMonthLabel}</span>
              <IconButton icon={ChevronRight} label="Next month" onClick={() => shiftBudgetMonth(1)} />
            </div>
            {activeBudget.total ? (
              <div className="grid items-start gap-5 lg:grid-cols-2">
                <Card>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-label text-muted">
                      {totalSpent > activeBudget.total ? 'Over budget by' : `Left to spend in ${budgetMonthLabel}`}
                    </p>
                    <Badge tone={s.tone === 'over' ? 'bad' : s.tone === 'close' ? 'warn' : 'good'}>
                      {s.percent >= 100
                        ? totalSpent > activeBudget.total
                          ? 'Overspending'
                          : 'Limit Reached'
                        : s.percent >= 80
                          ? '80% Warning'
                          : 'On track'}
                    </Badge>
                  </div>
                  <p className="mb-3 text-title-lg tabular-nums">{money(Math.abs(activeBudget.total - totalSpent))}</p>
                  <Progress label="Monthly budget" percent={s.percent} tone={s.tone} />
                  <p className="mt-3 text-body text-muted">
                    {money(totalSpent)} spent of {money(activeBudget.total)} ({Math.round(s.percent)}%).{' '}
                    {daysLeftInMonth()} {daysLeftInMonth() === 1 ? 'day' : 'days'} left.
                  </p>
                  <p className="mt-1 text-label font-medium text-muted">
                    Calculated from confirmed personal expenses only (excludes pending & cancelled items).
                  </p>
                </Card>

                <section className="flex flex-col gap-3">
                  <h2 className="text-heading">Category limits</h2>
                  {limits.map((l) => (
                    <Card key={l.name} className="flex items-center gap-3 p-3.5">
                      <CategoryIcon name={l.name} />
                      <div className="min-w-0 flex-1">
                        <div className="mb-2 flex justify-between gap-2">
                          <span className="text-body font-bold">{l.name}</span>
                          <span className={cn('text-label font-bold', toneText[l.tone])}>
                            {Math.round(l.percent)}% • {l.text}
                          </span>
                        </div>
                        <Progress label={l.name} percent={l.percent} tone={l.tone} />
                        <p className="mt-1.5 text-label font-medium text-muted">
                          {money(l.used)} of {money(l.limit)}
                        </p>
                      </div>
                    </Card>
                  ))}
                  {!limits.length && (
                    <Card>
                      <p className="text-body text-muted">
                        Want alerts on Food or Shopping? Tap Edit to set category budgets.
                      </p>
                    </Card>
                  )}

                  <Card className="mt-2">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h3 className="text-heading">Essentials &amp; grocery reserve</h3>
                        <p className="text-label text-muted">
                          Protect an emergency buffer before calculating safe daily spending.
                        </p>
                      </div>
                      <Switch
                        label="Enable essentials guardrail"
                        hideLabel
                        checked={Boolean(welfare?.enabled)}
                        disabled={busy}
                        onChange={(next) => {
                          void run(
                            async () => {
                              const saved = await store.api.updateWelfareGuardrail({
                                enabled: next,
                                reserve_amount: Number(reserveInput) || welfare?.reserve_amount || 0,
                              });
                              setWelfare(saved);
                            },
                            { text: next ? 'Essentials reserve enabled' : 'Essentials reserve paused' }
                          );
                        }}
                      />
                    </div>
                    <div className="mt-3 flex items-end gap-2">
                      <div className="flex-1">
                        <TextField
                          label="Protected monthly reserve (₹)"
                          inputMode="decimal"
                          placeholder="3000"
                          value={reserveInput}
                          onChange={(e) => setReserveInput(e.target.value.replace(/[^\d.]/g, ''))}
                        />
                      </div>
                      <Button
                        size="md"
                        variant="secondary"
                        disabled={busy}
                        onClick={() => {
                          void run(
                            async () => {
                              const saved = await store.api.updateWelfareGuardrail({
                                enabled: Boolean(welfare?.enabled || Number(reserveInput) > 0),
                                reserve_amount: Number(reserveInput) || 0,
                              });
                              setWelfare(saved);
                            },
                            { text: 'Reserve updated' }
                          );
                        }}
                      >
                        Save
                      </Button>
                    </div>
                    {welfare?.enabled && welfare.reserve_amount > 0 && (
                      <p className="mt-2 text-label text-muted">
                        Safe discretionary left: <b className="text-ink tabular-nums">{money(welfare.safe_remaining)}</b>
                      </p>
                    )}
                  </Card>
                </section>
              </div>
            ) : (
              <Card>
                <EmptyState
                  icon={Target}
                  title={`Set a budget for ${budgetMonthLabel}`}
                  body="Get automatic warnings at 80%, 100%, and overspending."
                  action="Set budget"
                  onAction={openBudgetEditor}
                />
              </Card>
            )}
          </>
        )}

        {tab === 'goals' && (
          <>
            {!!d.goals.length && (
              <div className="mb-4 flex flex-wrap gap-2">
                {(
                  [
                    ['all', `All (${d.goals.length})`],
                    ['active', 'Active'],
                    ['overdue', 'Overdue'],
                    ['completed', 'Completed'],
                  ] as const
                ).map(([k, lbl]) => (
                  <Chip key={k} selected={goalFilter === k} onClick={() => setGoalFilter(k)}>
                    {lbl}
                  </Chip>
                ))}
              </div>
            )}
            {filteredGoals.length ? (
              <div className="grid gap-4 md:grid-cols-2">
                {filteredGoals.map((g) => {
                  const gStatus = goalStatusOf(g);
                  const pct = g.target > 0 ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 0;
                  return (
                    <Card key={g.id}>
                      <div className="mb-3 flex items-center gap-2">
                        <h2 className="min-w-0 flex-1 truncate text-heading">{g.name}</h2>
                        <Badge tone={gStatus === 'completed' ? 'good' : gStatus === 'overdue' ? 'bad' : 'warn'}>
                          {gStatus === 'completed' ? 'Completed' : gStatus === 'overdue' ? 'Overdue' : `${pct}%`}
                        </Badge>
                        <IconButton
                          icon={Pencil}
                          label={`Edit ${g.name}`}
                          className="-my-2.5 text-muted"
                          onClick={() => {
                            setEditGoal(g);
                            setSheet('goal');
                          }}
                        />
                      </div>
                      <Progress label={g.name} percent={pct} tone={gStatus === 'overdue' ? 'over' : 'ok'} />
                      <div className="mt-3">
                        <p className="text-body font-semibold tabular-nums">
                          {money(g.saved)} saved of {money(g.target)}
                        </p>
                        <p className="text-label font-medium text-muted">
                          {gStatus === 'completed'
                            ? 'Goal target reached!'
                            : `${money(Math.max(0, g.target - g.saved))} remaining`}
                          {g.by ? ` • By ${niceDate(g.by)}` : ''}
                        </p>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button size="md" icon={Plus} onClick={() => setGoalModal({ goal: g, mode: 'deposit' })}>
                          Add money
                        </Button>
                        {g.saved > 0 && (
                          <Button
                            size="md"
                            variant="secondary"
                            icon={ArrowUpRight}
                            onClick={() => setGoalModal({ goal: g, mode: 'withdraw' })}
                          >
                            Withdraw
                          </Button>
                        )}
                        <Button size="md" variant="quiet" icon={History} onClick={() => setHistoryGoal(g)}>
                          History
                        </Button>
                      </div>
                    </Card>
                  );
                })}
              </div>
            ) : (
              <Card>
                <EmptyState
                  icon={PiggyBank}
                  title={d.goals.length ? 'No matching savings goals' : 'Save for something'}
                  body={
                    d.goals.length
                      ? 'Switch the status filter above to see your other goals.'
                      : 'Track deposits and withdrawals independently without counting savings as spending.'
                  }
                  action={d.goals.length ? undefined : 'New goal'}
                  onAction={d.goals.length ? undefined : newGoal}
                />
              </Card>
            )}
          </>
        )}

        {tab === 'bills' && (
          <>
            {!!d.regularBills.length && (
              <div className="mb-4 flex flex-wrap gap-2">
                {(
                  [
                    ['all', `All (${d.regularBills.length})`],
                    ['upcoming', 'Upcoming'],
                    ['paused', 'Paused'],
                    ['cancelled', 'Cancelled'],
                    ['generated', `Generated (${executions.length})`],
                  ] as const
                ).map(([k, lbl]) => (
                  <Chip key={k} selected={billFilter === k} onClick={() => setBillFilter(k)}>
                    {lbl}
                  </Chip>
                ))}
              </div>
            )}

            {billFilter === 'generated' ? (
              executions.length ? (
                <Card className="divide-y divide-line md:max-w-2xl">
                  {executions.map((ex) => {
                    const occ = ex.execution_date || ex.scheduled_date || '';
                    return (
                      <div key={ex.id} className="flex items-center justify-between gap-3 py-3">
                        <div>
                          <p className="text-body font-bold">
                            {ex.recurring_title || ex.title || (ex.recurring_id ? `Recurring #${ex.recurring_id}` : 'Generated bill')}
                          </p>
                          <p className="text-label text-muted">
                            {occ ? `Scheduled ${niceDate(occ)}` : ''}
                            {ex.executed_at ? `${occ ? ' • ' : ''}Ran ${niceDate(ex.executed_at)}` : ''}
                          </p>
                        </div>
                        <div className="text-right">
                          {ex.amount != null && <b className="block text-body tabular-nums">{money(Number(ex.amount))}</b>}
                          <Badge tone={ex.status === 'failed' ? 'bad' : 'good'}>{ex.status || 'generated'}</Badge>
                        </div>
                      </div>
                    );
                  })}
                </Card>
              ) : (
                <Card>
                  <EmptyState
                    icon={History}
                    title="No generated expenses yet"
                    body="Executed recurring transactions appear here separately from scheduled items."
                  />
                </Card>
              )
            ) : filteredBills.length ? (
              <Card className="divide-y divide-line py-1.5 md:max-w-2xl">
                {filteredBills.map((b) => {
                  const isCancelled = b.status === 'cancelled';
                  return (
                    <div key={b.id} className="py-3">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditBill(b);
                            setSheet('bill');
                          }}
                          className="-ml-2 flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 text-left hover:bg-surface-hover"
                        >
                          <CategoryIcon name={b.category} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-body font-bold">{b.name}</span>
                            <span className="block text-label text-muted">
                              <b className="text-ink tabular-nums">{money(b.amount)}</b> • {b.repeats} • {b.method} •{' '}
                              {isCancelled ? 'Cancelled' : b.active ? `Next ${niceDate(b.nextDue)}` : 'Paused'}
                            </span>
                          </span>
                        </button>
                        {!isCancelled && (
                          <Switch
                            label={b.active ? `Pause ${b.name}` : `Resume ${b.name}`}
                            hideLabel
                            checked={b.active}
                            disabled={busy}
                            onChange={() => void handleToggleBill(b)}
                          />
                        )}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2 pl-13">
                        {!isCancelled && (
                          <Button size="md" variant="secondary" icon={Play} disabled={busy} onClick={() => void handleLogNow(b)}>
                            Log now
                          </Button>
                        )}
                        <Button size="md" variant="quiet" icon={History} onClick={() => setHistoryBill(b)}>
                          History
                        </Button>
                        {!isCancelled && (
                          <Button
                            size="md"
                            variant="dangerSoft"
                            icon={XCircle}
                            disabled={busy}
                            onClick={() => void handleCancelBill(b)}
                          >
                            Cancel
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </Card>
            ) : (
              <Card>
                <EmptyState
                  icon={Repeat}
                  title="No recurring bills"
                  body="Set daily, weekly, monthly or yearly schedules for rent, Wi-Fi or subscriptions."
                  action="New bill"
                  onAction={newBill}
                />
              </Card>
            )}
          </>
        )}
      </div>

      <BudgetSheet
        open={budgetSheetOpen}
        onClose={() => setBudgetSheetOpen(false)}
        budgetData={activeBudget}
        month={bMonth}
        year={bYear}
        onSaved={() => void loadSelectedBudget()}
      />
      <GoalSheet goal={editGoal} open={sheet === 'goal'} onClose={() => setSheet(null)} />
      <BillSheet bill={editBill} open={sheet === 'bill'} onClose={() => setSheet(null)} />
      <DepositSheet
        goal={goalModal?.goal ?? null}
        mode={goalModal?.mode ?? 'deposit'}
        onClose={() => setGoalModal(null)}
      />
      <GoalHistorySheet goal={historyGoal} onClose={() => setHistoryGoal(null)} />
      <BillHistorySheet bill={historyBill} onClose={() => setHistoryBill(null)} />
    </>
  );
}
