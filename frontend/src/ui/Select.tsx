import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { ErrorText, inputClass } from './Field';

export interface Choice<T extends string = string> { value: T; label: string; note?: string; lead?: ReactNode }

export function SelectField<T extends string>({ label, hideLabel, hint, error, options, value, onValue, disabled }: { label: string; hideLabel?: boolean; hint?: string; error?: string; options: Choice<T>[]; value: T; onValue: (v: T) => void; disabled?: boolean }) {
  const id = useId();
  const box = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const [open, setOpen] = useState(false);
  const picked = Math.max(0, options.findIndex((o) => o.value === value));
  const [at, setAt] = useState(picked);
  const now = options[picked];

  useLayoutEffect(() => {
    const b = box.current;
    const l = list.current;
    if (!open || !b || !l) return;
    l.showPopover();
    const place = () => {
    const r = b.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 16;
    const above = r.top - 16;
    const want = Math.min(l.scrollHeight + 2, 336);
    const up = below < want && above > below;
    const width = Math.min(Math.max(r.width, 224), window.innerWidth - 16);
    Object.assign(l.style, { width: `${width}px`, left: `${Math.max(8, Math.min(r.left, window.innerWidth - width - 8))}px`, maxHeight: `${Math.min(336, Math.max(144, up ? above : below))}px`, top: up ? 'auto' : `${r.bottom + 6}px`, bottom: up ? `${window.innerHeight - r.top + 6}px` : 'auto' });
    };
    place();
    const moved = (e: Event) => { if (l.contains(e.target as Node)) return; const r = b.getBoundingClientRect(); if (r.bottom < 0 || r.top > window.innerHeight) setOpen(false); else place(); };
    const away = (e: Event) => { if (!b.contains(e.target as Node) && !l.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('scroll', moved, true); window.removeEventListener('resize', moved); if (l.matches(':popover-open')) l.hidePopover(); };
  }, [open]);
  useEffect(() => { if (open) list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [open, at]);

  const show = () => { setAt(picked); setOpen(true); };
  const choose = (i: number) => { onValue(options[i].value); setOpen(false); box.current?.focus(); };
  const key = (e: KeyboardEvent) => {
    if (!open) { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); } return; }
    const last = options.length - 1;
    const move = { ArrowDown: Math.min(last, at + 1), ArrowUp: Math.max(0, at - 1), Home: 0, End: last }[e.key];
    if (move !== undefined) { e.preventDefault(); setAt(move); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(at); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1) {
      const t = typed.current;
      t.text = e.timeStamp - t.at < 700 ? t.text + e.key.toLowerCase() : e.key.toLowerCase();
      t.at = e.timeStamp;
      const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(t.text));
      if (hit >= 0) setAt(hit);
    }
  };

  return (
    <div className="min-w-0">
      <span id={`${id}-label`} className={hideLabel ? 'sr-only' : 'mb-1.5 block text-label'}>{label}</span>
      <button ref={box} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open ? `${id}-${at}` : undefined} aria-labelledby={`${id}-label ${id}-value`} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined} disabled={disabled} onClick={() => (open ? setOpen(false) : show())} onKeyDown={key} className={cn(inputClass(error), 'flex items-center gap-3 text-left max-[359px]:gap-1 max-[359px]:px-3', open && 'border-accent')}>
        {now?.lead}<span id={`${id}-value`} className="min-w-0 flex-1 truncate">{now?.label}</span><ChevronDown size={20} aria-hidden className={cn('shrink-0 text-muted transition-transform duration-(--duration-base)', open && 'rotate-180')} />
      </button>
      <ul ref={list} id={`${id}-list`} popover="manual" role="listbox" aria-labelledby={`${id}-label`} className="fm-menu fm-scroll">
        {options.map((o, i) => (
          <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={i === picked} onPointerEnter={(e) => e.pointerType === 'mouse' && setAt(i)} onClick={() => choose(i)} className={cn('flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-3 py-2', i === at && 'bg-surface-hover', i === picked ? 'font-bold text-ink' : 'font-medium text-ink')}>
            {o.lead}<span className="min-w-0 flex-1"><span className="block">{o.label}</span>{o.note && <span className="block text-label font-medium text-muted">{o.note}</span>}</span>{i === picked && <Check size={20} strokeWidth={2.6} className="shrink-0 text-accent" aria-hidden />}
          </li>
        ))}
      </ul>
      {hint && !error && <p id={`${id}-hint`} className="mt-1.5 text-label font-medium text-muted">{hint}</p>}
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  );
}

const TINTS = ['#2352D8', '#8F3B6B', '#0F766E', '#8F6200', '#6547BF', '#B8480F'];
export function Avatar({ name, index = 0, size = 32 }: { name: string; index?: number; size?: number }) {
  return <span aria-hidden className="grid shrink-0 place-items-center rounded-full font-bold text-white" style={{ width: size, height: size, fontSize: size * 0.42, background: TINTS[index % TINTS.length] }}>{name[0]?.toUpperCase()}</span>;
}

export function PeoplePicker({ label, people, value, onValue }: { label: string; people: { id: string; name: string }[]; value: string; onValue: (id: string) => void }) {
  const name = useId();
  if (people.length > 6) return <SelectField label={label} value={value} onValue={onValue} options={people.map((p, i) => ({ value: p.id, label: p.name, lead: <Avatar name={p.name} index={i} size={28} /> }))} />;
  return (
    <fieldset>
      <legend className="mb-2 text-label">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {people.map((p, i) => (
          <label key={p.id} className={cn('relative flex min-h-13 cursor-pointer items-center gap-2.5 rounded-lg border-2 px-3 transition-colors duration-(--duration-fast) has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus', p.id === value ? 'border-accent bg-accent-soft' : 'border-transparent bg-surface hover:bg-surface-hover')}>
            <input type="radio" name={name} className="absolute inset-0 cursor-pointer opacity-0" checked={p.id === value} onChange={() => onValue(p.id)} />
            <Avatar name={p.name} index={i} /><span className="min-w-0 flex-1 truncate text-body font-bold">{p.name}</span>{p.id === value && <Check size={18} strokeWidth={3} className="shrink-0 text-accent" aria-hidden />}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
