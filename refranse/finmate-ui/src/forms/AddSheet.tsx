import { Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { INCOME_SOURCES, METHODS } from '../lib/categories';
import { niceDate, today } from '../lib/dates';
import { amountText, money, parseAmount, splitBill } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { GroupBill, ID, PaymentMethod, SplitMethod, Transaction } from '../lib/types';
import { BigAmount, Button, CategoryPicker, Checkbox, Chip, ErrorText, MoneyField, MoreDetails, PeoplePicker, Segmented, SelectField, Sheet, TextField, useSave } from '../ui';

export type AddMode = 'expense' | 'income' | 'group';
export interface AddRequest { mode: AddMode; edit?: Transaction; bill?: GroupBill; groupId?: ID }

export function UploadField({ label, onName, name }: { label: string; name?: string; onName: (n: string, tooBig: boolean) => void }) {
  return (
    <label className="flex min-h-13 cursor-pointer items-center gap-3 rounded-md border-[1.5px] border-dashed border-field px-4 text-body font-semibold hover:border-ink has-focus-visible:outline-3 has-focus-visible:outline-focus">
      <Upload size={20} aria-hidden /><span className="min-w-0 truncate">{name || label}</span>
      <input type="file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onName(f.name, f.size > 10 * 1024 * 1024); }} />
    </label>
  );
}

function Form({ request, onClose }: { request: AddRequest; onClose: () => void }) {
  const store = useStore();
  const data = useData();
  const { busy, run } = useSave();
  const e = request.edit;
  const b = request.bill;
  const lastMethod = data.transactions.find((t) => t.method)?.method ?? 'UPI';
  const [mode, setMode] = useState<AddMode>(request.mode);
  const [amount, setAmount] = useState(e ? amountText(e.amount) : b?.amount ? amountText(b.amount) : '');
  const [title, setTitle] = useState(e?.title ?? b?.title ?? '');
  const [category, setCategory] = useState(e?.kind === 'expense' ? e.category : b?.category ?? '');
  const [source, setSource] = useState(e?.kind === 'income' ? e.category : 'Salary');
  const [date, setDate] = useState(e?.date ?? b?.date ?? today());
  const [method, setMethod] = useState<PaymentMethod>(e?.method ?? b?.method ?? lastMethod);
  const [note, setNote] = useState(e?.note ?? b?.note ?? '');
  const [file, setFile] = useState(e?.receiptName ?? '');
  const [showAll, setShowAll] = useState(false);
  const [later, setLater] = useState(false);
  const [groupId, setGroupId] = useState(request.groupId ?? data.groups[0]?.id ?? '');
  const group = data.groups.find((g) => g.id === groupId);
  const [paidBy, setPaidBy] = useState(b?.paidBy ?? 'me');
  const [split, setSplit] = useState<SplitMethod>(b && b.split !== 'equal' ? 'exact' : 'equal');
  const [out, setOut] = useState<ID[]>(b?.amount ? (group?.members ?? []).map((m) => m.id).filter((id) => !b.shares[id]) : []);
  const [values, setValues] = useState<Record<ID, string>>(b && b.split !== 'equal' ? Object.fromEntries(Object.entries(b.shares).map(([id, v]) => [id, amountText(v)])) : {});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const amountRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!e && !b) amountRef.current?.setAttribute('autofocus', ''); }, [e, b]);

  const n = parseAmount(amount);
  const people = (group?.members ?? []).map((m) => m.id).filter((id) => split !== 'equal' || !out.includes(id));
  const nums = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v) || 0]));
  const result = splitBill(n ?? 0, split, people, nums);
  const name = (id: ID) => (id === 'me' ? 'You' : group?.members.find((m) => m.id === id)?.name ?? '');
  const splitText = split === 'equal' ? `Split equally between ${people.length} ${people.length === 1 ? 'person' : 'people'}${n && result.ok ? `, ${money(result.shares[people[0]])} each` : ''}` : 'Split in your own way';

  const check = () => {
    const x: Record<string, string> = {};
    if (!n && !(mode === 'group' && later)) x.amount = mode === 'income' ? 'Enter how much you got.' : 'Enter how much it cost.';
    if (mode !== 'income' && !category) x.category = 'Pick what it was for.';
    if (mode === 'group' && !group) x.group = 'Create a group first, then add a bill to it.';
    if (mode === 'group' && n && !later && !result.ok) x.split = result.message;
    if (errors.file) x.file = errors.file;
    return x;
  };
  const submit = async () => {
    const x = check();
    setErrors(x);
    if (Object.keys(x).length) { if (x.amount) amountRef.current?.focus(); return; }
    const label = title.trim() || (mode === 'income' ? source : category);
    const ok = await run(() => mode === 'group'
      ? store.saveGroupBill(groupId, { id: b?.id, title: label, amount: later ? null : n, paidBy, shares: later || !result.ok ? {} : result.shares, split, category, date, method, note })
      : store.saveTransaction({ id: e?.id, kind: mode, title: label, amount: n!, category: mode === 'income' ? source : category, date, method: mode === 'income' ? undefined : method, note, receiptName: file || undefined }),
    { text: e || b ? 'Changes saved' : mode === 'income' ? 'Income added' : mode === 'group' ? `Added to ${group?.name}` : 'Expense added' });
    if (ok) onClose();
  };
  const clear = (k: string) => setErrors(({ [k]: _, ...rest }) => rest);
  const cats = data.categories.filter((c) => c.kind === 'expense').map((c) => c.name);

  const picker = <div><CategoryPicker names={cats} value={category} onChange={(c) => { setCategory(c); clear('category'); }} showAll={showAll} onShowAll={() => setShowAll(true)} /><ErrorText>{errors.category}</ErrorText></div>;

  return (
    <form className="contents" noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(); }}>
      <div className="fm-scroll -mx-5 -mb-5 -mt-2 flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5 pt-2">
        {!e && !b && mode !== 'income' && <Segmented label="What kind of expense?" value={mode} onChange={(v) => { setMode(v); setErrors({}); }} options={[{ value: 'expense', label: 'Personal' }, { value: 'group', label: 'Group' }]} />}
        {!(mode === 'group' && later) && <BigAmount ref={amountRef} label={mode === 'income' ? 'How much did you get?' : 'How much was it?'} value={amount} error={errors.amount} onValue={(v) => { setAmount(v); clear('amount'); }} />}
        {mode === 'income'
          ? <div><p className="mb-2 text-label">Where is it from?</p><div className="flex flex-wrap gap-2">{INCOME_SOURCES.map((s) => <Chip key={s} selected={s === source} onClick={() => setSource(s)}>{s}</Chip>)}</div></div>
          : mode === 'expense' && picker}
        {mode === 'group' && !group && <ErrorText>{errors.group}</ErrorText>}
        {mode === 'group' && group && (
          <>
            {!b && data.groups.length > 1 && <SelectField label="Which group?" value={groupId} onValue={(v) => { setGroupId(v); setPaidBy('me'); setOut([]); }} options={data.groups.map((g) => ({ value: g.id, label: g.name, note: g.members.map((m) => (m.id === 'me' ? 'You' : m.name)).join(', ') }))} />}
            <PeoplePicker label="Who paid?" value={paidBy} onValue={setPaidBy} people={group.members.map((m) => ({ id: m.id, name: name(m.id) }))} />
            {picker}
            {!b?.amount && <Checkbox checked={later} onChange={(v) => { setLater(v); setErrors({}); }}>I'll add the amount later</Checkbox>}
            {!later && (
              <MoreDetails summary={splitText} open={!!errors.split || undefined}>
                <Segmented label="How to split" value={split} onChange={(v) => { setSplit(v); clear('split'); }} options={[{ value: 'equal', label: 'Equal' }, { value: 'percent', label: '%' }, { value: 'exact', label: '₹' }, { value: 'parts', label: 'Parts' }]} />
                {group.members.map((m) => split === 'equal'
                  ? <Checkbox key={m.id} checked={!out.includes(m.id)} onChange={(v) => { setOut(v ? out.filter((x) => x !== m.id) : [...out, m.id]); clear('split'); }}><span className="flex-1">{name(m.id)}</span><span className="tabular-nums">{result.ok ? money(result.shares[m.id] ?? 0) : ''}</span></Checkbox>
                  : split === 'exact'
                    ? <MoneyField key={m.id} label={name(m.id)} value={values[m.id] ?? ''} onValue={(v) => { setValues({ ...values, [m.id]: v }); clear('split'); }} />
                    : <TextField key={m.id} label={`${name(m.id)}, ${split === 'percent' ? 'percent' : 'number of parts'}`} inputMode="decimal" placeholder="0" value={values[m.id] ?? ''} hint={result.ok && n ? `Pays ${money(result.shares[m.id])}` : undefined} onChange={(ev) => { setValues({ ...values, [m.id]: ev.target.value.replace(/[^\d.]/g, '') }); clear('split'); }} />)}
                <ErrorText>{errors.split}</ErrorText>
              </MoreDetails>
            )}
          </>
        )}
        <MoreDetails summary={mode === 'income' ? niceDate(date) : `${niceDate(date)}, ${method}`} open={!!e || !!b || undefined}>
          <TextField label="Name (optional)" placeholder={mode === 'income' ? 'December salary' : 'Dinner with friends'} value={title} onChange={(ev) => setTitle(ev.target.value)} />
          <TextField label="Date" type="date" max={today()} value={date} onChange={(ev) => setDate(ev.target.value || today())} />
          {mode !== 'income' && <SelectField label="Paid with" value={method} onValue={setMethod} options={METHODS.map((m) => ({ value: m, label: m }))} />}
          <TextField label="Note (optional)" value={note} onChange={(ev) => setNote(ev.target.value)} />
          {mode !== 'income' && <div><UploadField label="Add a photo of the bill" name={file} onName={(f, big) => { setFile(big ? '' : f); setErrors(big ? { ...errors, file: 'That file is over 10 MB. Pick a smaller one.' } : {}); }} /><ErrorText>{errors.file}</ErrorText></div>}
        </MoreDetails>
      </div>
      <div className="-mx-5 -mb-5 shrink-0 border-t border-line px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3"><Button type="submit" full loading={busy}>{busy ? 'Saving' : n && !(mode === 'group' && later) ? `Save ${money(n)}` : 'Save'}</Button></div>
    </form>
  );
}

export function AddSheet({ request, onClose }: { request: AddRequest | null; onClose: () => void }) {
  const [last, setLast] = useState(request);
  if (request && request !== last) setLast(request);
  return <Sheet open={!!request} onClose={onClose} title={last?.bill ? 'Edit bill' : last?.edit ? (last.edit.kind === 'income' ? 'Edit money received' : 'Edit expense') : last?.mode === 'income' ? 'Add money received' : 'Add expense'}>{last && <Form key={JSON.stringify([last.mode, last.edit?.id, last.bill?.id, last.groupId])} request={last} onClose={onClose} />}</Sheet>;
}
