import { ArrowDownLeft, ArrowUpRight, History, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { GoalTransaction, RecurringExecution } from '../api/client';
import { METHODS } from '../lib/categories';
import { addDays, niceDate, today } from '../lib/dates';
import { amountText, money, parseAmount } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { Budget, Goal, PaymentMethod, RegularBill } from '../lib/types';
import { confirmDelete } from '../utils/swal';
import {
  Badge,
  BigAmount,
  Button,
  CategoryIcon,
  EmptyState,
  MoneyField,
  MoreDetails,
  Segmented,
  SelectField,
  Sheet,
  TextField,
  useSave,
} from '../ui';

type P = { open: boolean; onClose: () => void };
export const useKeyed = (open: boolean) => {
  const [k, setK] = useState(0);
  const [was, setWas] = useState(open);
  if (open !== was) {
    setWas(open);
    if (open) setK(k + 1);
  }
  return k;
};

const Footer = ({
  busy,
  save,
  label,
  remove,
}: {
  busy: boolean;
  save: () => void;
  label: string;
  remove?: () => void;
}) => (
  <div className="flex gap-3">
    {remove && (
      <Button variant="dangerSoft" icon={Trash2} className="flex-1" disabled={busy} onClick={remove}>
        Delete
      </Button>
    )}
    <Button className="flex-1" loading={busy} onClick={save}>
      {busy ? 'Saving' : label}
    </Button>
  </div>
);

function BudgetForm({
  open,
  onClose,
  budgetData,
  month,
  year,
  onSaved,
}: P & { budgetData?: Budget; month?: number; year?: number; onSaved?: () => void }) {
  const store = useStore();
  const { budget: storeBudget, categories } = useData();
  const activeBudget = budgetData ?? storeBudget;
  const { busy, run } = useSave();
  const [total, setTotal] = useState(activeBudget.total ? String(activeBudget.total) : '');
  const [from, setFrom] = useState(activeBudget.from ?? '');
  const [to, setTo] = useState(activeBudget.to ?? '');
  const [limits, setLimits] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(activeBudget.limits).map(([k, v]) => [k, String(v)]))
  );
  const [error, setError] = useState('');

  const names = categories.filter((c) => c.kind === 'expense').map((c) => c.name);
  const used = Object.values(limits).filter((v) => parseAmount(v)).length;

  const submit = async () => {
    const n = parseAmount(total);
    if (!n) return setError('Enter how much you want to spend in a month.');
    if (from && to && to < from) return setError('End date must be on or after start date.');
    const clean = Object.fromEntries(
      Object.entries(limits)
        .map(([k, v]) => [k, parseAmount(v) ?? 0])
        .filter(([, v]) => v)
    ) as Record<string, number>;
    if (
      await run(
        async () => {
          await store.saveBudget({
            total: n,
            limits: clean,
            from: from || undefined,
            to: to || undefined,
            month,
            year,
          });
          onSaved?.();
        },
        { text: 'Budget saved' }
      )
    ) {
      onClose();
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      busy={busy}
      title="Monthly budget"
      footer={
        <Button full loading={busy} onClick={submit}>
          {busy ? 'Saving' : 'Save budget'}
        </Button>
      }
    >
      <BigAmount
        label="How much do you want to spend a month?"
        value={total}
        error={error}
        hint="Alerts fire at 80%, 100%, and overspending."
        onValue={(v) => {
          setTotal(v);
          setError('');
        }}
      />
      <MoreDetails summary={from || to ? `${from || '...'} to ${to || '...'}` : 'Custom budget period (optional)'}>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <TextField label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </MoreDetails>
      <MoreDetails summary={used ? `Limits on ${used} categories` : 'Add limits by category (optional)'}>
        {names.map((c) => (
          <MoneyField
            key={c}
            label={c}
            placeholder="No limit"
            value={limits[c] ?? ''}
            onValue={(v) => setLimits({ ...limits, [c]: v })}
          />
        ))}
      </MoreDetails>
    </Sheet>
  );
}

export const BudgetSheet = (p: P & { budgetData?: Budget; month?: number; year?: number; onSaved?: () => void }) => (
  <BudgetForm key={`${p.month || ''}-${p.year || ''}-${useKeyed(p.open)}`} {...p} />
);

function GoalForm({ open, onClose, goal }: P & { goal?: Goal | null }) {
  const store = useStore();
  const { busy, run } = useSave();
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? amountText(goal.target) : '');
  const [saved, setSaved] = useState(goal?.saved ? amountText(goal.saved) : '');
  const [by, setBy] = useState(goal?.by ?? '');
  const [note, setNote] = useState(goal?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    const n = parseAmount(target);
    const x: Record<string, string> = {};
    if (!name.trim()) x.name = 'Give your goal a name.';
    if (!n) x.target = 'Enter how much you want to save.';
    setErrors(x);
    if (Object.keys(x).length || !n) return;
    if (
      await run(
        () =>
          store.saveGoal({
            ...goal,
            name: name.trim(),
            target: n,
            saved: parseAmount(saved) ?? 0,
            by: by || undefined,
            note: note.trim() || undefined,
          }),
        { text: goal ? 'Changes saved' : 'Goal added' }
      )
    ) {
      onClose();
    }
  };

  const remove = async () => {
    if (!goal) return;
    const ok = await confirmDelete({
      title: `Delete "${goal.name}"?`,
      text: 'This savings goal and its contribution history will be removed.',
      confirmButtonText: 'Delete goal',
    });
    if (!ok) return;
    if (await run(() => store.deleteGoal(goal.id), { text: `${goal.name} deleted` })) {
      onClose();
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      busy={busy}
      title={goal ? 'Edit goal' : 'New savings goal'}
      footer={<Footer busy={busy} save={submit} label="Save goal" remove={goal ? remove : undefined} />}
    >
      <TextField
        label="What are you saving for?"
        placeholder="Goa trip"
        value={name}
        error={errors.name}
        onChange={(e) => {
          setName(e.target.value);
          setErrors({ ...errors, name: '' });
        }}
      />
      <MoneyField
        label="How much do you need?"
        value={target}
        error={errors.target}
        onValue={(v) => {
          setTarget(v);
          setErrors({ ...errors, target: '' });
        }}
      />
      <MoreDetails summary="Target date, initial saved & notes" open={!!goal || undefined}>
        <MoneyField label="Already saved (optional)" value={saved} onValue={setSaved} />
        <TextField label="Finish by (optional)" type="date" value={by} onChange={(e) => setBy(e.target.value)} />
        <TextField label="Description (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      </MoreDetails>
    </Sheet>
  );
}

export const GoalSheet = (p: P & { goal?: Goal | null }) => <GoalForm key={useKeyed(p.open)} {...p} />;

export function DepositSheet({
  goal,
  mode = 'deposit',
  onClose,
}: {
  goal: Goal | null;
  mode?: 'deposit' | 'withdraw';
  onClose: () => void;
}) {
  const store = useStore();
  const { busy, run } = useSave();
  const [last, setLast] = useState(goal);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  if (goal && goal !== last) {
    setLast(goal);
    setAmount('');
    setNote('');
    setError('');
  }
  if (!last) return null;

  const isWithdraw = mode === 'withdraw';
  const submit = async () => {
    const n = parseAmount(amount);
    if (!n) return setError(isWithdraw ? 'Enter how much to withdraw.' : 'Enter how much you put aside.');
    if (isWithdraw && n > last.saved) {
      return setError(`You can withdraw up to ${money(last.saved)} from ${last.name}.`);
    }
    if (
      await run(
        () => (isWithdraw ? store.withdrawGoal(last.id, n, note.trim()) : store.depositGoal(last.id, n, note.trim())),
        { text: isWithdraw ? `Withdrew from ${last.name}` : `Added to ${last.name}` }
      )
    ) {
      onClose();
    }
  };

  return (
    <Sheet
      open={!!goal}
      onClose={onClose}
      busy={busy}
      title={isWithdraw ? `Withdraw from ${last.name}` : `Add to ${last.name}`}
      footer={
        <Button full loading={busy} variant={isWithdraw ? 'secondary' : 'primary'} onClick={submit}>
          {busy ? 'Saving' : isWithdraw ? 'Withdraw money' : 'Add money'}
        </Button>
      }
    >
      <BigAmount
        label={isWithdraw ? 'How much are you taking out?' : 'How much did you put aside?'}
        hint={isWithdraw ? `Available saved balance: ${money(last.saved)}` : `Target remaining: ${money(Math.max(0, last.target - last.saved))}`}
        value={amount}
        error={error}
        onValue={(v) => {
          setAmount(v);
          setError('');
        }}
      />
      <TextField label="Note (optional)" placeholder="Monthly savings transfer" value={note} onChange={(e) => setNote(e.target.value)} />
    </Sheet>
  );
}

export function GoalHistorySheet({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const { api } = useStore();
  const [rows, setRows] = useState<GoalTransaction[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!goal) return;
    setLoading(true);
    api
      .getGoalHistory(goal.id)
      .then((res) => setRows(res || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [api, goal]);

  return (
    <Sheet open={!!goal} onClose={onClose} title={goal ? `${goal.name} history` : 'Goal history'}>
      {loading ? (
        <p className="py-4 text-center text-body text-muted">Loading transactions…</p>
      ) : rows.length ? (
        <div className="divide-y divide-line">
          {rows.map((tx) => {
            const kind = tx.tx_type || tx.transaction_type || 'deposit';
            const isOut = kind === 'withdrawal' || kind === 'withdraw';
            return (
              <div key={tx.id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex items-center gap-2.5">
                  <span className={isOut ? 'text-danger' : 'text-good'}>
                    {isOut ? <ArrowUpRight size={18} aria-hidden /> : <ArrowDownLeft size={18} aria-hidden />}
                  </span>
                  <div>
                    <p className="text-body font-semibold">{isOut ? 'Withdrawal' : 'Deposit'}</p>
                    <p className="text-label text-muted">
                      {tx.created_at ? niceDate(tx.created_at) : ''}
                      {tx.note ? ` • ${tx.note}` : ''}
                    </p>
                  </div>
                </div>
                <b className={`text-body tabular-nums ${isOut ? 'text-danger' : 'text-good'}`}>
                  {isOut ? '-' : '+'}{money(Number(tx.amount || 0))}
                </b>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={History} title="No transactions yet" body="Deposits and withdrawals will appear here." />
      )}
    </Sheet>
  );
}

function BillForm({ open, onClose, bill }: P & { bill?: RegularBill | null }) {
  const store = useStore();
  const data = useData();
  const { busy, run } = useSave();
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? amountText(bill.amount) : '');
  const [due, setDue] = useState(bill?.nextDue ?? addDays(today(), 1));
  const [repeats, setRepeats] = useState<RegularBill['repeats']>(bill?.repeats ?? 'monthly');
  const [category, setCategory] = useState(bill?.category ?? 'Bills');
  const [method, setMethod] = useState<PaymentMethod>(bill?.method ?? 'UPI');
  const [ends, setEnds] = useState(bill?.ends ?? '');
  const [groupId, setGroupId] = useState(bill?.groupId ?? '');
  const [note, setNote] = useState(bill?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = async () => {
    const n = parseAmount(amount);
    const x: Record<string, string> = {};
    if (!name.trim()) x.name = 'Enter the name of the bill.';
    if (!n) x.amount = 'Enter how much the bill is.';
    if (ends && ends < due) x.ends = 'The end date is before the next due date.';
    setErrors(x);
    if (Object.keys(x).length || !n) return;
    if (
      await run(
        () =>
          store.saveRegularBill({
            id: bill?.id,
            name: name.trim(),
            amount: n,
            nextDue: due,
            repeats,
            category,
            method,
            ends: ends || undefined,
            groupId: groupId || undefined,
            note: note.trim() || undefined,
            active: bill?.active ?? true,
          }),
        { text: bill ? 'Changes saved' : "Bill added. We'll record it automatically on schedule" }
      )
    ) {
      onClose();
    }
  };

  const remove = async () => {
    if (!bill) return;
    const ok = await confirmDelete({
      title: `Delete "${bill.name}"?`,
      text: 'This recurring schedule will be removed permanently.',
      confirmButtonText: 'Delete bill',
    });
    if (!ok) return;
    if (await run(() => store.deleteRegularBill(bill.id), { text: `${bill.name} deleted` })) {
      onClose();
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      busy={busy}
      title={bill ? 'Edit recurring bill' : 'New recurring bill'}
      footer={<Footer busy={busy} save={submit} label="Save bill" remove={bill ? remove : undefined} />}
    >
      <TextField
        label="Which bill?"
        placeholder="Rent, Wi-Fi, Netflix"
        value={name}
        error={errors.name}
        onChange={(e) => {
          setName(e.target.value);
          setErrors({ ...errors, name: '' });
        }}
      />
      <div className="grid grid-cols-2 gap-3">
        <MoneyField
          label="Amount"
          value={amount}
          error={errors.amount}
          onValue={(v) => {
            setAmount(v);
            setErrors({ ...errors, amount: '' });
          }}
        />
        <TextField label="Start / next due" type="date" value={due} onChange={(e) => setDue(e.target.value || due)} />
      </div>
      <div>
        <p className="mb-1.5 text-label">Repeats every</p>
        <Segmented
          label="Repeats every"
          value={repeats}
          onChange={setRepeats}
          options={[
            { value: 'daily', label: 'Day' },
            { value: 'weekly', label: 'Week' },
            { value: 'monthly', label: 'Month' },
            { value: 'yearly', label: 'Year' },
          ]}
        />
      </div>
      <MoreDetails summary={`${category}, ${method}`} open={!!errors.ends || undefined}>
        <SelectField
          label="Category"
          value={category}
          onValue={setCategory}
          options={data.categories
            .filter((c) => c.kind === 'expense')
            .map((c) => ({ value: c.name, label: c.name, lead: <CategoryIcon name={c.name} color={c.color} size={30} /> }))}
        />
        <SelectField
          label="Paid with"
          value={method}
          onValue={setMethod}
          options={METHODS.map((m) => ({ value: m, label: m }))}
        />
        <SelectField
          label="Scope"
          value={groupId}
          onValue={setGroupId}
          options={[{ value: '', label: 'Personal expense' }, ...data.groups.map((g) => ({ value: g.id, label: g.name }))]}
        />
        <TextField label="End date (optional)" type="date" error={errors.ends} value={ends} onChange={(e) => setEnds(e.target.value)} />
        <TextField label="Description (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      </MoreDetails>
    </Sheet>
  );
}

export const BillSheet = (p: P & { bill?: RegularBill | null }) => <BillForm key={useKeyed(p.open)} {...p} />;

export function BillHistorySheet({ bill, onClose }: { bill: RegularBill | null; onClose: () => void }) {
  const { api } = useStore();
  const [rows, setRows] = useState<RecurringExecution[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!bill) return;
    setLoading(true);
    api
      .getRegularBillHistory(bill.id)
      .then((res) => setRows(res || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [api, bill]);

  return (
    <Sheet open={!!bill} onClose={onClose} title={bill ? `Executions • ${bill.name}` : 'Execution history'}>
      {loading ? (
        <p className="py-4 text-center text-body text-muted">Loading executions…</p>
      ) : rows.length ? (
        <div className="divide-y divide-line">
          {rows.map((ex) => {
            const occ = ex.execution_date || ex.scheduled_date || '';
            return (
              <div key={ex.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-body font-semibold">
                    {occ ? `Occurrence: ${niceDate(occ)}` : 'Execution'}
                  </p>
                  <p className="text-label text-muted">
                    {ex.notes || (ex.executed_at ? `Ran ${niceDate(ex.executed_at)}` : '')}
                  </p>
                </div>
                <div className="text-right">
                  {ex.amount != null && <b className="block text-body tabular-nums">{money(Number(ex.amount))}</b>}
                  <Badge tone={ex.status === 'failed' ? 'bad' : 'good'}>{ex.status || 'generated'}</Badge>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={History} title="No generated expenses yet" body="Generated transactions will be listed here after each schedule runs." />
      )}
    </Sheet>
  );
}
