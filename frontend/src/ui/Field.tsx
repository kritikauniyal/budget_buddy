import { CircleAlert, Eye, EyeOff } from 'lucide-react';
import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref, type TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { cleanAmount } from '../lib/money';

export const inputClass = (error?: string) => cn(
  'block h-13 w-full min-w-0 rounded-md border-[1.5px] bg-surface px-4 text-input text-ink transition-colors duration-(--duration-fast)',
  'hover:border-ink disabled:border-line disabled:bg-sunk disabled:text-muted',
  error ? 'border-danger' : 'border-field',
);

export function ErrorText({ id, children }: { id?: string; children?: ReactNode }) {
  if (!children) return null;
  return <p id={id} role="alert" className="fm-enter mt-1.5 flex items-start gap-1.5 text-label text-danger"><CircleAlert size={16} className="mt-px shrink-0" aria-hidden />{children}</p>;
}

function Shell({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-label">{label}</label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="mt-1.5 text-label font-medium text-muted">{hint}</p>}
      <ErrorText id={`${id}-error`}>{error}</ErrorText>
    </div>
  );
}
const describe = (id: string, hint?: string, error?: string) => (error ? `${id}-error` : hint ? `${id}-hint` : undefined);

type FieldBase = { label: string; hint?: string; error?: string };

export function TextField({ label, hint, error, className, ref, ...rest }: FieldBase & InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error}>
      <input ref={ref} id={id} aria-invalid={!!error || undefined} aria-describedby={describe(id, hint, error)} className={cn(inputClass(error), className)} {...rest} />
    </Shell>
  );
}

export function TextAreaField({ label, hint, error, className, rows = 3, ref, ...rest }: FieldBase & TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error}>
      <textarea
        ref={ref}
        id={id}
        rows={rows}
        aria-invalid={!!error || undefined}
        aria-describedby={describe(id, hint, error)}
        className={cn(inputClass(error), 'h-auto min-h-22 py-3 resize-y', className)}
        {...rest}
      />
    </Shell>
  );
}

export function PasswordField({ label, hint, error, ...rest }: FieldBase & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  const [show, setShow] = useState(false);
  const Icon = show ? EyeOff : Eye;
  return (
    <Shell id={id} label={label} hint={hint} error={error}>
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} aria-invalid={!!error || undefined} aria-describedby={describe(id, hint, error)} className={cn(inputClass(error), 'pr-13')} {...rest} />
        <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)} className="absolute right-1 top-1 grid size-11 place-items-center rounded-md text-muted hover:text-ink"><Icon size={20} aria-hidden /></button>
      </div>
    </Shell>
  );
}

export function MoneyField({ label, hint, error, value, onValue, placeholder = '0', ref }: FieldBase & { value: string; onValue: (v: string) => void; placeholder?: string; ref?: Ref<HTMLInputElement> }) {
  const id = useId();
  return (
    <Shell id={id} label={label} hint={hint} error={error}>
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-3.5 text-input text-muted" aria-hidden>₹</span>
        <input ref={ref} id={id} inputMode="decimal" autoComplete="off" placeholder={placeholder} value={value} onChange={(e) => onValue(cleanAmount(e.target.value))} aria-invalid={!!error || undefined} aria-describedby={describe(id, hint, error)} className={cn(inputClass(error), 'pl-9 tabular-nums')} />
      </div>
    </Shell>
  );
}

export function BigAmount({ label, error, value, onValue, hint, ref }: FieldBase & { value: string; onValue: (v: string) => void; ref?: Ref<HTMLInputElement> }) {
  const id = useId();
  const [typing, setTyping] = useState(false);
  const pretty = typing || !/^\d{4,}$/.test(value) ? '' : Number(value).toLocaleString('en-IN');
  const digits = Math.max(1, value.length);
  const commas = pretty ? pretty.length - value.length : 0;
  return (
    <div className="text-center">
      <label htmlFor={id} className="block text-label text-muted">{label}</label>
      <div className={cn('mx-auto mt-1 inline-flex max-w-full items-center justify-center border-b-2 px-2 text-display tabular-nums transition-colors', error ? 'border-danger' : 'border-field focus-within:border-accent')}>
        <span aria-hidden>₹</span>
        <span className="relative">
          <input ref={ref} id={id} inputMode="decimal" autoComplete="off" placeholder="0" value={value} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onChange={(e) => onValue(cleanAmount(e.target.value))} style={{ width: `calc(${digits + commas * 0.45}ch - ${(digits - 1) * 0.03}em + 0.04em)` }} aria-invalid={!!error || undefined} aria-describedby={describe(id, hint, error)} className={cn('block h-15 max-w-64 bg-transparent text-center font-extrabold outline-none', pretty && 'text-transparent')} />
          {pretty && <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center font-extrabold">{pretty}</span>}
        </span>
      </div>
      {hint && !error && <p id={`${id}-hint`} className="mt-2 text-label font-medium text-muted">{hint}</p>}
      <div className="flex justify-center"><ErrorText id={`${id}-error`}>{error}</ErrorText></div>
    </div>
  );
}
