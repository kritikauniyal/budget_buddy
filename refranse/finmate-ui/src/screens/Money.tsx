import { ArrowDown, ChartColumn, Pencil, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { inRange, niceDate, rangeFor, today, type Period, type Range } from '../lib/dates';
import { money } from '../lib/money';
import { entriesOf } from '../lib/report';
import { useData, useStore } from '../lib/store';
import type { Transaction } from '../lib/types';
import type { AddRequest } from '../forms/AddSheet';
import { Button, Card, CategoryIcon, EmptyState, SelectField, Sheet, TextField, useSave, useToast } from '../ui';
import { EntryRow } from './Home';
import { MoneyNav } from './Reports';
import { PageHeader } from './Shell';

const PERIODS: [Period, string][] = [['month', 'This month'], ['last', 'Last month'], ['quarter', 'Last 3 months'], ['year', 'This year'], ['lastyear', 'Last year'], ['custom', 'Pick dates'], ['all', 'All time']];

function usePeriod() {
  const [period, setPeriod] = useState<Period>('month');
  const [custom, setCustom] = useState<Range>(rangeFor('month', { from: '', to: '' }));
  const range = rangeFor(period, custom);
  const picker = (
    <>
      <SelectField hideLabel label="Dates" value={period} onValue={setPeriod} options={PERIODS.map(([value, label]) => ({ value, label }))} />
      {period === 'custom' && <div className="fm-enter col-span-full grid grid-cols-2 gap-3"><TextField label="From" type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value || custom.from })} /><TextField label="To" type="date" value={custom.to} max={today()} error={custom.to < custom.from ? 'Pick a date after the first one.' : undefined} onChange={(e) => setCustom({ ...custom, to: e.target.value || custom.to })} /></div>}
    </>
  );
  return { range, picker, reset: () => setPeriod('month') };
}

export function Money({ onOpen, onAdd }: { onOpen: (t: Transaction) => void; onAdd: (r: AddRequest) => void }) {
  const d = useData();
  const { range, picker, reset } = usePeriod();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const notes = new Map(d.transactions.map((t) => [t.id, t.note]));
  const list = entriesOf(d, 'all').filter((t) => inRange(t.date, range) && (!cat || (cat === 'income' ? t.kind === 'income' : t.category === cat && t.kind === 'expense')) && `${t.title} ${t.category} ${t.method} ${t.group ?? ''} ${notes.get(t.id) ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const days = [...new Set(list.map((t) => t.date))];
  const filtered = !!(q || cat);
  return (
    <>
      <PageHeader title="Money" action={<Button size="md" variant="secondary" icon={ArrowDown} onClick={() => onAdd({ mode: 'income' })}>Money received</Button>} />
      <MoneyNav value="money" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-[1fr_11rem_11rem]">
        <div className="relative col-span-2 md:col-span-1"><Search size={20} className="pointer-events-none absolute left-4 top-4 text-muted" aria-hidden /><input type="search" aria-label="Search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="h-13 w-full rounded-md border-[1.5px] border-transparent bg-surface pl-12 pr-3 text-input hover:border-field" /></div>
        {picker}
        <SelectField hideLabel label="Category" value={cat} onValue={setCat} options={[{ value: '', label: 'Everything' }, { value: 'income', label: 'Money received', lead: <CategoryIcon name="income" size={30} /> }, ...d.categories.filter((c) => c.kind === 'expense').map((c) => ({ value: c.name, label: c.name, lead: <CategoryIcon name={c.name} color={c.color} size={30} /> }))]} />
      </div>
      <div className="mt-5 flex flex-col gap-4">
        {days.map((day) => { const rows = list.filter((t) => t.date === day); const out = rows.filter((t) => t.kind === 'expense').reduce((n, t) => n + t.amount, 0); return <section key={day}><div className="mb-1.5 flex justify-between text-label"><h2>{niceDate(day)}</h2>{!!out && <span className="tabular-nums text-muted">{money(out)} spent</span>}</div><Card className="p-1">{rows.map((t) => <EntryRow key={t.id} e={t} onOpen={onOpen} />)}</Card></section>; })}
        {!list.length && <Card>{filtered ? <EmptyState icon={Search} title="Nothing found" body="Try a different word or category." action="Clear search" onAction={() => { setQ(''); setCat(''); reset(); }} /> : <EmptyState icon={ChartColumn} title="No spending in these dates" body="Pick other dates, or add an expense." action="Add expense" onAction={() => onAdd({ mode: 'expense' })} />}</Card>}
      </div>
    </>
  );
}

export function TransactionSheet({ t, onClose, onEdit }: { t: Transaction | null; onClose: () => void; onEdit: (t: Transaction) => void }) {
  const store = useStore();
  const { busy, run } = useSave();
  const toast = useToast();
  const [last, setLast] = useState(t);
  if (t && t !== last) setLast(t);
  if (!last) return null;
  const remove = async () => {
    if (await run(() => store.deleteTransaction(last.id))) { onClose(); toast({ text: `${last.title} deleted`, action: 'Undo', onAction: () => { void run(() => store.saveTransaction(last)); } }); }
  };
  const rows: [string, string | undefined][] = [['Category', last.category], ['Date', niceDate(last.date)], ['Paid with', last.method], ['Note', last.note], ['Photo', last.receiptName]];
  return (
    <Sheet open={!!t} onClose={onClose} busy={busy} title={last.title} footer={<div className="flex gap-3"><Button variant="dangerSoft" icon={Trash2} className="flex-1" loading={busy} onClick={remove}>Delete</Button><Button icon={Pencil} className="flex-1" onClick={() => onEdit(last)}>Edit</Button></div>}>
      <p className="text-display tabular-nums">{last.kind === 'income' ? '+' : ''}{money(last.amount)}</p>
      <Card><dl className="flex flex-col gap-3">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} className="flex justify-between gap-4 text-body"><dt className="text-muted">{k}</dt><dd className="text-right font-semibold">{v}</dd></div>)}</dl></Card>
    </Sheet>
  );
}
