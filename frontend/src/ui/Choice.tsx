import { Check, ChevronDown } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { styleFor } from '../lib/categories';

export interface Option<T extends string> { value: T; label: string }

export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: Option<T>[]; value: T; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className="flex gap-0.5 rounded-lg bg-seg p-1">
      <legend className="sr-only">{label}</legend>
      {options.map((o) => (
        <label key={o.value} className={cn('relative grid h-11 min-w-0 flex-1 cursor-pointer place-items-center rounded-md px-2 text-center text-[0.875rem] font-bold transition-colors duration-(--duration-base) has-focus-visible:outline-3 has-focus-visible:outline-focus', o.value === value ? 'bg-seg-on text-ink' : 'text-muted hover:text-ink')}>
          <input type="radio" name={name} className="absolute inset-0 cursor-pointer opacity-0" checked={o.value === value} onChange={() => onChange(o.value)} />
          <span className="truncate">{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Chip({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return <button type="button" aria-pressed={selected} onClick={onClick} className={cn('h-11 shrink-0 rounded-full px-4 text-[0.875rem] font-semibold transition-colors duration-(--duration-fast)', selected ? 'bg-ink text-bg' : 'bg-surface text-ink hover:bg-surface-hover active:bg-sunk')}>{children}</button>;
}

export function CategoryIcon({ name, color, size = 42 }: { name: string; color?: string; size?: number }) {
  const s = styleFor(name, color);
  return <span className="grid shrink-0 place-items-center rounded-[0.875rem] text-white" style={{ background: s.color, width: size, height: size }} aria-hidden><s.icon size={size * 0.48} /></span>;
}

export function CategoryPicker({ names, value, onChange, showAll, onShowAll }: { names: string[]; value: string; onChange: (v: string) => void; showAll: boolean; onShowAll: () => void }) {
  const first = names.slice(0, 7);
  const list = showAll ? names : first.includes(value) || !value ? first : [value, ...first.slice(0, 6)];
  return (
    <div>
      <p className="mb-2 text-label">What was it for?</p>
      <div className="grid grid-cols-4 gap-2">
        {list.map((n) => (
          <button key={n} type="button" aria-pressed={n === value} onClick={() => onChange(n)} className={cn('flex min-h-20 min-w-0 flex-col items-center justify-center gap-1.5 rounded-lg px-1 text-caption transition-colors duration-(--duration-fast)', n === value ? 'bg-ink text-bg' : 'bg-surface text-ink hover:bg-surface-hover active:bg-sunk')}>
            <CategoryIcon name={n} size={34} /><span className="max-w-full truncate">{n}</span>
          </button>
        ))}
        {!showAll && names.length > 7 && <button type="button" onClick={onShowAll} className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-lg bg-surface text-caption text-ink hover:bg-surface-hover"><span className="grid size-8.5 place-items-center rounded-[0.875rem] bg-sunk"><ChevronDown size={18} aria-hidden /></span>More</button>}
      </div>
    </div>
  );
}

export function Switch({ label, hideLabel, hint, checked, onChange, disabled }: { label: string; hideLabel?: boolean; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={cn('flex min-h-15 cursor-pointer items-center gap-4 py-2', disabled && 'cursor-not-allowed opacity-60')}>
      <span className={cn('min-w-0 flex-1', hideLabel && 'sr-only')}><span className="block text-body font-semibold">{label}</span>{hint && <span className="block text-label font-medium text-muted">{hint}</span>}</span>
      <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className={cn('h-8 w-13 shrink-0 rounded-full p-0.75 transition-colors duration-(--duration-base) peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus', checked ? 'bg-accent' : 'bg-field')}><span className={cn('block size-6.5 rounded-full bg-white transition-transform duration-(--duration-base) ease-out', checked && 'translate-x-5')} /></span>
    </label>
  );
}

export function Checkbox({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 text-body font-semibold">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden className={cn('grid size-6 shrink-0 place-items-center rounded-sm border-2 transition-colors duration-(--duration-fast) peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus', checked ? 'border-accent bg-accent text-on-primary' : 'border-field text-transparent')}><Check size={16} strokeWidth={3} /></span>
      {children}
    </label>
  );
}

export function MoreDetails({ summary, children, open }: { summary: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="group rounded-lg bg-surface">
      <summary className="flex min-h-13 list-none items-center justify-between gap-3 rounded-lg px-4 py-2 text-body font-semibold hover:bg-surface-hover"><span className="min-w-0">{summary}</span><span className="flex shrink-0 items-center gap-1 text-[0.875rem] font-bold text-accent">Change<ChevronDown size={18} className="transition-transform duration-(--duration-base) group-open:rotate-180" aria-hidden /></span></summary>
      <div className="flex flex-col gap-4 px-4 pb-4 pt-2">{children}</div>
    </details>
  );
}
