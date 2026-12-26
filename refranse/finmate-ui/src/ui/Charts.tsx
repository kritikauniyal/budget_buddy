import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { compact, money, percent } from '../lib/money';

export interface Series { name: string; color: string }
export interface Column { label: string; title: string; values: number[] }

const nice = (max: number) => { const p = 10 ** Math.floor(Math.log10(max || 1)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((v) => v >= max) ?? max; };

export function Legend({ series }: { series: Series[] }) {
  return <div className="flex flex-wrap gap-x-5 gap-y-1">{series.map((s) => <span key={s.name} className="inline-flex items-center gap-2 text-label"><span className="size-3 rounded-[3px]" style={{ background: s.color }} aria-hidden />{s.name}</span>)}</div>;
}

export function ColumnChart({ label, columns, series, start }: { start?: number; label: string; columns: Column[]; series: Series[] }) {
  const [pick, setPick] = useState<number | null>(start ?? null);
  const at = Math.min(pick ?? columns.length - 1, columns.length - 1);
  const top = nice(Math.max(...columns.flatMap((c) => c.values), 1));
  const every = Math.ceil(columns.length / 8);
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    const next = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: columns.length - 1 }[e.key];
    if (next === undefined || next < 0 || next >= columns.length) return;
    e.preventDefault();
    setPick(next);
    (e.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
  };
  const now = columns[at];
  return (
    <div>
      <div aria-live="polite" className="mt-3 flex min-h-11 flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span className="text-label text-muted">{now?.title}</span><span className="flex flex-wrap gap-x-4">{now?.values.map((v, i) => <span key={series[i].name} className="inline-flex items-center gap-1.5 text-body font-bold tabular-nums">{series.length > 1 && <span className="size-2.5 rounded-[3px]" style={{ background: series[i].color }} aria-hidden />}{money(v)}</span>)}</span></div>
      <div className="flex gap-2">
        <div aria-hidden className="flex h-40 w-9 shrink-0 flex-col justify-between text-right text-caption font-medium text-muted">{[top, top / 2, 0].map((v) => <span key={v} className="-my-2">{compact(v)}</span>)}</div>
        <div className="min-w-0 flex-1">
          <div className="relative h-40">
            {[0, 50, 100].map((y) => <span key={y} aria-hidden className="absolute inset-x-0 border-t border-line" style={{ top: `${y}%` }} />)}
            <div role="group" aria-label={label} className="absolute inset-0 flex">
              {columns.map((c, i) => (
                <button key={c.title} type="button" tabIndex={i === at ? 0 : -1} aria-pressed={i === at} aria-label={`${c.title}: ${c.values.map((v, j) => (series.length > 1 ? `${series[j].name} ${money(v)}` : money(v))).join(', ')}`} onClick={() => setPick(i)} onPointerEnter={(e) => e.pointerType === 'mouse' && setPick(i)} onKeyDown={key} className={cn('flex h-full min-w-0 flex-1 items-end justify-center gap-0.5 rounded-sm transition-opacity duration-(--duration-fast)', series.length > 1 && columns.length <= 12 ? 'px-[2%]' : 'px-px', i === at ? 'bg-accent-soft/60' : 'opacity-85')}>
                  {c.values.map((v, j) => <span key={series[j].name} className="block w-full max-w-6 rounded-t-[4px]" style={{ height: v ? `max(2px, ${(v / top) * 100}%)` : 0, background: series[j].color }} />)}
                </button>
              ))}
            </div>
          </div>
          <div aria-hidden className="mt-2 flex">{columns.map((c, i) => <span key={c.title} className={cn('min-w-0 flex-1 overflow-visible whitespace-nowrap text-center text-caption', i === at ? 'text-ink' : 'font-medium text-muted')}>{i % every === 0 ? c.label : ''}</span>)}</div>
        </div>
      </div>
    </div>
  );
}

export function BarList({ rows, color = 'var(--fm-chart-spent)' }: { rows: { name: string; amount: number; share: number }[]; color?: string }) {
  const top = Math.max(...rows.map((r) => r.amount), 1);
  return <ul className="mt-3 flex flex-col gap-3">{rows.map((r) => <li key={r.name}><div className="mb-1.5 flex justify-between gap-3 text-body"><span className="min-w-0 truncate font-semibold">{r.name}</span><span className="flex shrink-0 gap-2 tabular-nums"><b className="font-bold">{money(r.amount)}</b><span className="w-9 text-right text-muted">{percent(r.share)}</span></span></div><div className="h-2 rounded-full bg-sunk"><div className="h-full min-w-1 rounded-full" style={{ width: `${(r.amount / top) * 100}%`, background: color }} /></div></li>)}</ul>;
}

export interface Col<T> { head: string; cell: (row: T) => ReactNode; right?: boolean }
export function DataTable<T>({ caption, cols, rows, foot }: { caption: string; cols: Col<T>[]; rows: T[]; foot?: ReactNode[] }) {
  return (
    <div className="fm-scroll -mx-1 mt-2 overflow-x-auto px-1" tabIndex={0} role="region" aria-label={caption}>
      <table className="w-full border-collapse text-[0.875rem] leading-5">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{cols.map((c) => <th key={c.head} scope="col" className={cn('border-b border-line px-1.5 py-2 text-label text-muted first:pl-0 last:pr-0', c.right ? 'text-right' : 'text-left')}>{c.head}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c, j) => j ? <td key={c.head} className={cn('border-b border-line px-1.5 py-2.5 last:pr-0', c.right && 'text-right tabular-nums')}>{c.cell(r)}</td> : <th key={c.head} scope="row" className="border-b border-line py-2.5 pr-1.5 text-left font-semibold">{c.cell(r)}</th>)}</tr>)}</tbody>
        {foot && <tfoot><tr>{foot.map((f, j) => <td key={cols[j].head} className={cn('px-1.5 pt-2.5 font-bold first:pl-0 last:pr-0', cols[j].right && 'text-right tabular-nums')}>{f}</td>)}</tr></tfoot>}
      </table>
    </div>
  );
}
