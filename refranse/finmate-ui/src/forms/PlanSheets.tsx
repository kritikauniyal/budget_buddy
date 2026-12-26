import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { METHODS } from '../lib/categories';
import { addDays, today } from '../lib/dates';
import { amountText, parseAmount } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { Goal, PaymentMethod, RegularBill } from '../lib/types';
import { BigAmount, Button, CategoryIcon, MoneyField, MoreDetails, Segmented, SelectField, Sheet, TextField, useSave, useToast } from '../ui';

type P = { open: boolean; onClose: () => void };
export const useKeyed = (open: boolean) => { const [k, setK] = useState(0); const [was, setWas] = useState(open); if (open !== was) { setWas(open); if (open) setK(k + 1); } return k; };

const Footer = ({ busy, save, label, remove }: { busy: boolean; save: () => void; label: string; remove?: () => void }) => <div className="flex gap-3">{remove && <Button variant="dangerSoft" icon={Trash2} className="flex-1" disabled={busy} onClick={remove}>Delete</Button>}<Button className="flex-1" loading={busy} onClick={save}>{busy ? 'Saving' : label}</Button></div>;

function BudgetForm({ open, onClose }: P) {
  const store = useStore();
  const { budget, categories } = useData();
  const { busy, run } = useSave();
  const [total, setTotal] = useState(budget.total ? String(budget.total) : '');
  const [limits, setLimits] = useState<Record<string, string>>(Object.fromEntries(Object.entries(budget.limits).map(([k, v]) => [k, String(v)])));
  const [error, setError] = useState('');
  const names = categories.filter((c) => c.kind === 'expense').map((c) => c.name);
  const used = Object.values(limits).filter((v) => parseAmount(v)).length;
  const submit = async () => {
    const n = parseAmount(total);
    if (!n) return setError('Enter how much you want to spend in a month.');
    const clean = Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, parseAmount(v) ?? 0]).filter(([, v]) => v)) as Record<string, number>;
    if (await run(() => store.saveBudget({ total: n, limits: clean }), { text: 'Budget saved' })) onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} busy={busy} title="Monthly budget" footer={<Button full loading={busy} onClick={submit}>{busy ? 'Saving' : 'Save budget'}</Button>}>
      <BigAmount label="How much do you want to spend a month?" value={total} error={error} hint="It starts fresh on the 1st of each month." onValue={(v) => { setTotal(v); setError(''); }} />
      <MoreDetails summary={used ? `Limits on ${used} categories` : 'Add limits by category (optional)'}>{names.map((c) => <MoneyField key={c} label={c} placeholder="No limit" value={limits[c] ?? ''} onValue={(v) => setLimits({ ...limits, [c]: v })} />)}</MoreDetails>
    </Sheet>
  );
}
export const BudgetSheet = (p: P) => <BudgetForm key={useKeyed(p.open)} {...p} />;

function GoalForm({ open, onClose, goal }: P & { goal?: Goal | null }) {
  const toast = useToast();
  const store = useStore();
  const { busy, run } = useSave();
  const [name, setName] = useState(goal?.name ?? '');
  const [target, setTarget] = useState(goal ? amountText(goal.target) : '');
  const [saved, setSaved] = useState(goal?.saved ? amountText(goal.saved) : '');
  const [by, setBy] = useState(goal?.by ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async () => {
    const n = parseAmount(target);
    const x: Record<string, string> = {};
    if (!name.trim()) x.name = 'Give your goal a name.';
    if (!n) x.target = 'Enter how much you want to save.';
    setErrors(x);
    if (Object.keys(x).length || !n) return;
    if (await run(() => store.saveGoal({ ...goal, name: name.trim(), target: n, saved: parseAmount(saved) ?? 0, by: by || undefined }), { text: goal ? 'Changes saved' : 'Goal added' })) onClose();
  };
  const remove = async () => { if (goal && await run(() => store.deleteGoal(goal.id))) { onClose(); toast({ text: `${goal.name} deleted`, action: 'Undo', onAction: () => { void run(() => store.saveGoal(goal)); } }); } };
  return (
    <Sheet open={open} onClose={onClose} busy={busy} title={goal ? 'Edit goal' : 'New savings goal'} footer={<Footer busy={busy} save={submit} label="Save goal" remove={goal ? remove : undefined} />}>
      <TextField label="What are you saving for?" placeholder="Goa trip" value={name} error={errors.name} onChange={(e) => { setName(e.target.value); setErrors({ ...errors, name: '' }); }} />
      <MoneyField label="How much do you need?" value={target} error={errors.target} onValue={(v) => { setTarget(v); setErrors({ ...errors, target: '' }); }} />
      <MoreDetails summary="Date and amount saved so far" open={!!goal || undefined}><MoneyField label="Already saved (optional)" value={saved} onValue={setSaved} /><TextField label="Finish by (optional)" type="date" min={today()} value={by} onChange={(e) => setBy(e.target.value)} /></MoreDetails>
    </Sheet>
  );
}
export const GoalSheet = (p: P & { goal?: Goal | null }) => <GoalForm key={useKeyed(p.open)} {...p} />;

export function DepositSheet({ goal, onClose }: { goal: Goal | null; onClose: () => void }) {
  const store = useStore();
  const { busy, run } = useSave();
  const [last, setLast] = useState(goal);
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  if (goal && goal !== last) { setLast(goal); setAmount(''); setError(''); }
  if (!last) return null;
  const submit = async () => {
    const n = parseAmount(amount);
    if (!n) return setError('Enter how much you put aside.');
    if (await run(() => store.saveGoal({ ...last, saved: last.saved + n }), { text: `Added to ${last.name}` })) onClose();
  };
  return <Sheet open={!!goal} onClose={onClose} busy={busy} title={`Add to ${last.name}`} footer={<Button full loading={busy} onClick={submit}>{busy ? 'Saving' : 'Add money'}</Button>}><BigAmount label="How much did you put aside?" value={amount} error={error} onValue={(v) => { setAmount(v); setError(''); }} /></Sheet>;
}

function BillForm({ open, onClose, bill }: P & { bill?: RegularBill | null }) {
  const toast = useToast();
  const store = useStore();
  const data = useData();
  const { busy, run } = useSave();
  const [name, setName] = useState(bill?.name ?? '');
  const [amount, setAmount] = useState(bill ? amountText(bill.amount) : '');
  const [due, setDue] = useState(bill?.nextDue ?? addDays(today(), 30));
  const [repeats, setRepeats] = useState<RegularBill['repeats']>(bill?.repeats ?? 'monthly');
  const [category, setCategory] = useState(bill?.category ?? 'Bills');
  const [method, setMethod] = useState<PaymentMethod>(bill?.method ?? 'UPI');
  const [ends, setEnds] = useState(bill?.ends ?? '');
  const [groupId, setGroupId] = useState(bill?.groupId ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async () => {
    const n = parseAmount(amount);
    const x: Record<string, string> = {};
    if (!name.trim()) x.name = 'Enter the name of the bill.';
    if (!n) x.amount = 'Enter how much the bill is.';
    if (ends && ends < due) x.ends = 'The end date is before the next due date.';
    setErrors(x);
    if (Object.keys(x).length || !n) return;
    if (await run(() => store.saveRegularBill({ id: bill?.id, name: name.trim(), amount: n, nextDue: due, repeats, category, method, ends: ends || undefined, groupId: groupId || undefined, active: bill?.active ?? true }), { text: bill ? 'Changes saved' : "Bill added. We'll record it on the due date" })) onClose();
  };
  const remove = async () => { if (bill && await run(() => store.deleteRegularBill(bill.id))) { onClose(); toast({ text: `${bill.name} deleted`, action: 'Undo', onAction: () => { void run(() => store.saveRegularBill(bill)); } }); } };
  return (
    <Sheet open={open} onClose={onClose} busy={busy} title={bill ? 'Edit bill' : 'New regular bill'} footer={<Footer busy={busy} save={submit} label="Save bill" remove={bill ? remove : undefined} />}>
      <TextField label="Which bill?" placeholder="Rent, Wi-Fi, Netflix" value={name} error={errors.name} onChange={(e) => { setName(e.target.value); setErrors({ ...errors, name: '' }); }} />
      <div className="grid grid-cols-2 gap-3"><MoneyField label="Amount" value={amount} error={errors.amount} onValue={(v) => { setAmount(v); setErrors({ ...errors, amount: '' }); }} /><TextField label="Next due" type="date" value={due} onChange={(e) => setDue(e.target.value || due)} /></div>
      <div><p className="mb-1.5 text-label">Repeats every</p><Segmented label="Repeats every" value={repeats} onChange={setRepeats} options={[{ value: 'daily', label: 'Day' }, { value: 'weekly', label: 'Week' }, { value: 'monthly', label: 'Month' }, { value: 'yearly', label: 'Year' }]} /></div>
      <MoreDetails summary={`${category}, ${method}`} open={!!errors.ends || undefined}>
        <SelectField label="Category" value={category} onValue={setCategory} options={data.categories.filter((c) => c.kind === 'expense').map((c) => ({ value: c.name, label: c.name, lead: <CategoryIcon name={c.name} color={c.color} size={30} /> }))} />
        <SelectField label="Paid with" value={method} onValue={setMethod} options={METHODS.map((m) => ({ value: m, label: m }))} />
        <SelectField label="Who is it for?" value={groupId} onValue={setGroupId} options={[{ value: '', label: 'Just me' }, ...data.groups.map((g) => ({ value: g.id, label: g.name }))]} />
        <TextField label="Stop after (optional)" type="date" error={errors.ends} value={ends} onChange={(e) => setEnds(e.target.value)} />
      </MoreDetails>
    </Sheet>
  );
}
export const BillSheet = (p: P & { bill?: RegularBill | null }) => <BillForm key={useKeyed(p.open)} {...p} />;
