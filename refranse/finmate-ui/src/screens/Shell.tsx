import { ChartColumn, FileChartColumn, House, Plus, Target, Users, type LucideIcon } from 'lucide-react';
import { ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { go, useWide } from '../lib/hooks';
import { Button, IconButton } from '../ui';

const TABS: { id: string; label: string; icon: LucideIcon; match: string[] }[] = [
  { id: 'home', label: 'Home', icon: House, match: ['home'] },
  { id: 'money', label: 'Money', icon: ChartColumn, match: ['money', 'calendar', 'reports'] },
  { id: 'reports', label: 'Reports', icon: FileChartColumn, match: ['reports'] },
  { id: 'groups', label: 'Groups', icon: Users, match: ['groups', 'group'] },
  { id: 'plan', label: 'Plan', icon: Target, match: ['plan'] },
];

export function Logo({ size = 40 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 56 56" role="img" aria-label="FinMate" className="shrink-0"><rect width="56" height="56" rx="16" fill="#172554" /><path d="M19 42V15h20M19 28h9" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" /><path d="M29 28h8" stroke="#2BB8A6" strokeWidth="7" strokeLinecap="round" /></svg>;
}

export function Shell({ route, onAdd, children }: { route: string; onAdd: () => void; children: ReactNode }) {
  const wide = useWide();
  const tab = (t: (typeof TABS)[number]) => {
    const on = t.match.includes(route) && !(wide && t.id === 'money' && route === 'reports');
    return (
      <a key={t.id} href={`#/${t.id}`} aria-current={on ? 'page' : undefined} className={cn('flex h-14 flex-col items-center justify-center gap-1 rounded-lg text-caption font-bold no-underline transition-colors duration-(--duration-fast) md:h-16 lg:h-13 lg:flex-row lg:justify-start lg:gap-3 lg:px-4 lg:text-heading', on ? 'text-accent md:bg-accent-soft' : 'text-muted hover:text-ink md:hover:bg-surface-hover')}>
        <t.icon size={23} aria-hidden /><span>{t.label}</span>
      </a>
    );
  };
  return (
    <div className="min-h-dvh md:pl-24 lg:pl-60">
      <a href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }} className="sr-only z-50 rounded-md bg-ink px-4 py-3 text-bg focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t border-line bg-surface px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 md:inset-y-0 md:left-0 md:right-auto md:flex md:w-24 md:flex-col md:items-stretch md:gap-2 md:border-r md:border-t-0 md:p-3 lg:w-60 lg:p-4">
        <div className="mb-3 hidden items-center justify-center gap-3 py-2 md:flex lg:justify-start lg:px-2"><Logo /><span className="hidden text-title lg:block">FinMate</span></div>
        <button type="button" aria-label="Add expense" onClick={onAdd} className="order-3 grid size-14 place-items-center justify-self-center rounded-xl bg-primary text-on-primary transition-[background-color,transform] duration-(--duration-fast) hover:bg-primary-hover active:scale-95 active:bg-primary-active md:order-none md:mx-auto md:mb-3 lg:hidden"><Plus size={26} strokeWidth={2.6} aria-hidden /></button>
        <Button icon={Plus} className="mb-3 hidden lg:flex" onClick={onAdd}>Add expense</Button>
        <div className="order-1 md:order-none">{tab(TABS[0])}</div><div className="order-2 md:order-none">{tab(TABS[1])}</div><div className="hidden md:block">{tab(TABS[2])}</div><div className="order-4 md:order-none">{tab(TABS[3])}</div><div className="order-5 md:order-none">{tab(TABS[4])}</div>
      </nav>
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-5xl px-5 pb-32 pt-5 outline-none md:px-8 md:pb-12 md:pt-8"><div key={route} className="fm-enter">{children}</div></main>
    </div>
  );
}

export function PageHeader({ title, back, action }: { title: string; back?: string; action?: ReactNode }) {
  return <header className="mb-5 flex min-h-11 items-center gap-1">{back && <IconButton icon={ChevronLeft} label="Back" className="-ml-3" onClick={() => go(back)} />}<h1 className={cn('min-w-0 flex-1 truncate', back ? 'text-title md:text-title-lg' : 'text-title-lg')}>{title}</h1>{action}</header>;
}
