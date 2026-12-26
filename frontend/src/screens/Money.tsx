import { ArrowDown, ChartColumn, Eye, Flag, Pencil, Search, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import ReceiptPreviewModal from '../components/common/ReceiptPreviewModal';
import { SupportSheet } from '../forms/SupportSheet';
import { METHODS } from '../lib/categories';
import { inRange, niceDate, rangeFor, today, type Period, type Range } from '../lib/dates';
import { money } from '../lib/money';
import { entriesOf } from '../lib/report';
import { useData, useStore } from '../lib/store';
import type { Transaction } from '../lib/types';
import type { AddRequest } from '../forms/AddSheet';
import { Button, Card, CategoryIcon, EmptyState, Segmented, SelectField, Sheet, TextField, useSave, useToast } from '../ui';
import { EntryRow } from './Home';
import { MoneyNav } from './Reports';
import { PageHeader } from './Shell';

const PERIODS: [Period, string][] = [
  ['month', 'This month'],
  ['last', 'Last month'],
  ['quarter', 'Last 3 months'],
  ['year', 'This year'],
  ['lastyear', 'Last year'],
  ['custom', 'Pick dates'],
  ['all', 'All time'],
];

function usePeriod() {
  const [period, setPeriod] = useState<Period>('month');
  const [custom, setCustom] = useState<Range>(rangeFor('month', { from: '', to: '' }));
  const range = rangeFor(period, custom);
  const periodSelect = (
    <div className="col-span-2 sm:col-span-1">
      <SelectField
        label="Date range"
        value={period}
        onValue={setPeriod}
        options={PERIODS.map(([value, label]) => ({ value, label }))}
      />
    </div>
  );
  const customDates =
    period === 'custom' ? (
      <div className="fm-enter grid grid-cols-2 gap-3">
        <TextField label="From" type="date" value={custom.from} max={custom.to} onChange={(e) => setCustom({ ...custom, from: e.target.value || custom.from })} />
        <TextField
          label="To"
          type="date"
          value={custom.to}
          max={today()}
          error={custom.to < custom.from ? 'Pick a date after the first one.' : undefined}
          onChange={(e) => setCustom({ ...custom, to: e.target.value || custom.to })}
        />
      </div>
    ) : null;
  return { period, range, periodSelect, customDates, reset: () => setPeriod('month') };
}

export function Money({ onOpen, onAdd }: { onOpen: (t: Transaction) => void; onAdd: (r: AddRequest) => void }) {
  const d = useData();
  const { period, range, periodSelect, customDates, reset } = usePeriod();
  const [q, setQ] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'expense' | 'income'>('all');
  const [cat, setCat] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const notes = new Map(d.transactions.map((t) => [t.id, t.note]));
  const list = entriesOf(d, 'all').filter(
    (t) =>
      inRange(t.date, range) &&
      (kindFilter === 'all' || t.kind === kindFilter) &&
      (!cat || (cat === 'income' ? t.kind === 'income' : t.category === cat && t.kind === 'expense')) &&
      (!methodFilter || (t.method || '').toLowerCase() === methodFilter.toLowerCase()) &&
      `${t.title} ${t.category} ${t.method} ${t.group ?? ''} ${notes.get(t.id) ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())
  );
  const days = [...new Set(list.map((t) => t.date))];
  const filtered = !!(q || kindFilter !== 'all' || cat || methodFilter || period !== 'month');
  const totalSpent = list.filter((t) => t.kind === 'expense').reduce((s, t) => s + t.amount, 0);
  const totalGot = list.filter((t) => t.kind === 'income').reduce((s, t) => s + t.amount, 0);

  const clearAll = () => {
    setQ('');
    setKindFilter('all');
    setCat('');
    setMethodFilter('');
    reset();
  };

  return (
    <>
      <PageHeader
        title="Money"
        action={
          <div className="flex gap-2">
            <Button size="md" variant="secondary" icon={ArrowDown} onClick={() => onAdd({ mode: 'income' })}>
              Money received
            </Button>
          </div>
        }
      />
      <MoneyNav value="money" />
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search size={19} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input
              type="search"
              aria-label="Search"
              placeholder="Search title, category, method, note..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="h-13 w-full rounded-md border-[1.5px] border-field bg-surface pl-11 pr-10 text-input text-ink transition-colors duration-(--duration-fast) hover:border-ink"
            />
            {!!q && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQ('')}
                className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-surface-hover hover:text-ink"
              >
                <X size={16} aria-hidden />
              </button>
            )}
          </div>
          <div className="sm:w-64 sm:shrink-0">
            <Segmented
              label="Transaction type"
              value={kindFilter}
              onChange={(v) => {
                setKindFilter(v);
                if (v === 'income' && cat && cat !== 'income') setCat('');
                if (v === 'expense' && cat === 'income') setCat('');
              }}
              options={[
                { value: 'all', label: 'All' },
                { value: 'expense', label: 'Spent' },
                { value: 'income', label: 'Received' },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {periodSelect}
          <SelectField
            label="Category"
            value={cat}
            onValue={(v) => {
              setCat(v);
              if (v === 'income') setKindFilter('income');
              else if (v) setKindFilter('expense');
            }}
            options={[
              { value: '', label: 'All categories' },
              { value: 'income', label: 'Money received', lead: <CategoryIcon name="income" size={30} /> },
              ...d.categories
                .filter((c) => c.kind === 'expense')
                .map((c) => ({ value: c.name, label: c.name, lead: <CategoryIcon name={c.name} color={c.color} size={30} /> })),
            ]}
          />
          <SelectField
            label="Payment method"
            value={methodFilter}
            onValue={setMethodFilter}
            options={[{ value: '', label: 'All methods' }, ...METHODS.map((m) => ({ value: m, label: m }))]}
          />
        </div>

        {customDates}

        <div className="flex flex-wrap items-center justify-between gap-2 text-label text-muted">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-ink">
              {list.length} {list.length === 1 ? 'entry' : 'entries'}
            </span>
            {!!totalSpent && <span className="tabular-nums">• {money(totalSpent)} spent</span>}
            {!!totalGot && <span className="tabular-nums text-good">• {money(totalGot)} received</span>}
          </div>
          {filtered && (
            <div className="flex flex-wrap items-center gap-1.5">
              {kindFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setKindFilter('all')}
                  className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-caption font-semibold text-ink ring-1 ring-line hover:bg-surface-hover"
                >
                  {kindFilter === 'expense' ? 'Spent' : 'Received'}
                  <X size={12} aria-hidden />
                </button>
              )}
              {!!cat && (
                <button
                  type="button"
                  onClick={() => setCat('')}
                  className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-caption font-semibold text-ink ring-1 ring-line hover:bg-surface-hover"
                >
                  {cat === 'income' ? 'Money received' : cat}
                  <X size={12} aria-hidden />
                </button>
              )}
              {!!methodFilter && (
                <button
                  type="button"
                  onClick={() => setMethodFilter('')}
                  className="inline-flex items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-caption font-semibold text-ink ring-1 ring-line hover:bg-surface-hover"
                >
                  {methodFilter}
                  <X size={12} aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={clearAll}
                className="rounded-full px-2.5 py-1 text-caption font-bold text-accent hover:bg-accent-soft"
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-col gap-4">
        {days.map((day) => {
          const rows = list.filter((t) => t.date === day);
          const out = rows.filter((t) => t.kind === 'expense').reduce((n, t) => n + t.amount, 0);
          return (
            <section key={day}>
              <div className="mb-1.5 flex justify-between text-label">
                <h2>{niceDate(day)}</h2>
                {!!out && <span className="tabular-nums text-muted">{money(out)} spent</span>}
              </div>
              <Card className="p-1">
                {rows.map((t) => (
                  <EntryRow key={t.id} e={t} onOpen={onOpen} />
                ))}
              </Card>
            </section>
          );
        })}
        {!list.length && (
          <Card>
            {filtered ? (
              <EmptyState
                icon={Search}
                title="Nothing found"
                body="Try a different word, category, or payment method."
                action="Clear search"
                onAction={clearAll}
              />
            ) : (
              <EmptyState
                icon={ChartColumn}
                title="No spending in these dates"
                body="Pick other dates, or add an expense."
                action="Add expense"
                onAction={() => onAdd({ mode: 'expense' })}
              />
            )}
          </Card>
        )}
      </div>
    </>
  );
}

export function TransactionSheet({
  t,
  onClose,
  onEdit,
}: {
  t: Transaction | null;
  onClose: () => void;
  onEdit: (t: Transaction) => void;
}) {
  const store = useStore();
  const { busy, run } = useSave();
  const toast = useToast();
  const [last, setLast] = useState(t);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  if (t && t !== last) setLast(t);
  if (!last) return null;

  const remove = async () => {
    if (await run(() => store.deleteTransaction(last.id))) {
      onClose();
      toast({
        text: `${last.title} deleted`,
        action: 'Undo',
        onAction: () => {
          void run(() => store.saveTransaction(last));
        },
      });
    }
  };

  const rows: [string, string | undefined][] = [
    ['Category', last.category],
    ['Date', niceDate(last.date)],
    ['Paid with', last.method],
    ['Note', last.note],
    ['Receipt', last.receiptName],
  ];

  return (
    <>
      <Sheet
        open={!!t}
        onClose={onClose}
        busy={busy}
        title={last.title}
        footer={
          <div className="flex gap-3">
            <Button variant="dangerSoft" icon={Trash2} className="flex-1" loading={busy} onClick={remove}>
              Delete
            </Button>
            <Button icon={Pencil} className="flex-1" onClick={() => onEdit(last)}>
              Edit
            </Button>
          </div>
        }
      >
        <p className="text-display tabular-nums">
          {last.kind === 'income' ? '+' : ''}
          {money(last.amount)}
        </p>
        <Card>
          <dl className="flex flex-col gap-3">
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 text-body">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right font-semibold">{v}</dd>
                </div>
              ))}
          </dl>
        </Card>
        {last.receiptUrl && (
          <Button variant="secondary" full icon={Eye} onClick={() => setPreviewUrl(last.receiptUrl || null)}>
            View Receipt
          </Button>
        )}
        <Button variant="quiet" full icon={Flag} onClick={() => setSupportOpen(true)}>
          Report an issue with this entry
        </Button>
      </Sheet>
      <ReceiptPreviewModal
        url={previewUrl}
        title={`Receipt • ${last.title}`}
        onClose={() => setPreviewUrl(null)}
      />
      <SupportSheet
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
        defaultCategory="ledger_dispute"
        defaultSubject={`Issue with "${last.title}"`}
        entityType="expense"
        entityId={Number.isFinite(Number(last.id)) ? Number(last.id) : undefined}
      />
    </>
  );
}
