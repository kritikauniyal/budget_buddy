import { ChevronRight, WifiOff, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Button } from './Button';

export const Card = ({ className, children, label }: { className?: string; children: ReactNode; label?: string }) => <section aria-label={label} className={cn('rounded-xl bg-surface p-4.5', className)}>{children}</section>;

export function CardHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return <div className="flex items-center justify-between gap-3"><h2 className="text-heading">{title}</h2>{action && <Button variant="link" size="md" className="-my-2.5 -mr-2" onClick={onAction}>{action}</Button>}</div>;
}

export function Progress({ percent, tone = 'ok', label }: { percent: number; tone?: 'ok' | 'close' | 'over'; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(100, percent))} className="h-2.5 overflow-hidden rounded-full bg-sunk">
      <div className={cn('h-full rounded-full transition-[width] duration-(--duration-sheet) ease-out', { ok: 'bg-accent', close: 'bg-warn', over: 'bg-danger' }[tone])} style={{ width: `${Math.max(0, Math.min(100, percent))}%` }} />
    </div>
  );
}

export function Badge({ tone, children }: { tone: 'good' | 'bad' | 'warn'; children: ReactNode }) {
  return <span className={cn('inline-block rounded-md px-3 py-1 text-label font-bold', { good: 'bg-good-soft text-good', bad: 'bg-danger-soft text-danger', warn: 'bg-warn-soft text-warn' }[tone])}>{children}</span>;
}

export function Row({ lead, title, note, end, onClick, chevron }: { lead?: ReactNode; title: string; note?: string; end?: ReactNode; onClick?: () => void; chevron?: boolean }) {
  const body = (
    <>
      {lead}
      <span className="min-w-0 flex-1 text-left"><span className="block break-words text-body font-semibold">{title}</span>{note && <span className="block break-words text-label font-medium text-muted">{note}</span>}</span>
      {end}
      {chevron && <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />}
    </>
  );
  const cls = 'flex min-h-16 w-full items-center gap-3 px-3.5 py-2';
  return onClick ? <button type="button" onClick={onClick} className={cn(cls, 'rounded-lg transition-colors duration-(--duration-fast) hover:bg-surface-hover active:bg-sunk')}>{body}</button> : <div className={cls}>{body}</div>;
}

export function EmptyState({ icon: Icon, title, body, action, onAction }: { icon: LucideIcon; title: string; body: string; action?: string; onAction?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-8 text-center">
      <span className="mb-3 grid size-14 place-items-center rounded-xl bg-accent-soft text-accent"><Icon size={26} aria-hidden /></span>
      <p className="text-heading">{title}</p>
      <p className="max-w-72 text-body text-muted">{body}</p>
      {action && <Button size="md" className="mt-4" onClick={onAction}>{action}</Button>}
    </div>
  );
}

export function ErrorState({ onRetry, loading }: { onRetry: () => void; loading?: boolean }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-1 px-4 py-10 text-center">
      <span className="mb-3 grid size-14 place-items-center rounded-xl bg-danger-soft text-danger"><WifiOff size={26} aria-hidden /></span>
      <p className="text-heading">We couldn't load this</p>
      <p className="max-w-72 text-body text-muted">Check your internet, then try again. Your data is safe.</p>
      <Button size="md" className="mt-4" loading={loading} onClick={onRetry}>Try again</Button>
    </div>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cn('fm-skeleton rounded-md', className)} />;

export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col gap-5">
      <Skeleton className="h-11 w-40" /><Skeleton className="h-44 rounded-2xl" /><Skeleton className="h-13 rounded-lg" /><Skeleton className="h-36 rounded-xl" /><Skeleton className="h-52 rounded-xl" />
    </div>
  );
}
