import {
  Bell,
  ChartColumn,
  ChevronLeft,
  FileChartColumn,
  House,
  Inbox,
  Plus,
  ShieldCheck,
  Target,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { go, useWide } from '../lib/hooks';
import { Button, IconButton } from '../ui';

export type ShellUser = {
  id?: number;
  full_name?: string;
  email?: string;
  is_guest?: boolean;
  is_admin?: boolean;
};

interface ShellProps {
  activePage: string;
  onNavigate: (page: string) => void;
  user?: ShellUser | null;
  onLogout?: () => void;
  onRefresh?: () => Promise<void> | void;
  isRefreshing?: boolean;
  onQuickAdd: () => void;
  inGroupDetail?: boolean;
  pendingCount?: number;
  children: ReactNode;
}

interface NavTab {
  id: string;
  page: string;
  label: string;
  icon: LucideIcon;
  matchPages: string[];
  desktopOnly?: boolean;
  badge?: number;
}

export function Logo({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 56 56" role="img" aria-label="FinMate" className="shrink-0">
      <rect width="56" height="56" rx="16" fill="#172554" />
      <path d="M19 42V15h20M19 28h9" fill="none" stroke="#fff" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M29 28h8" stroke="#2BB8A6" strokeWidth="7" strokeLinecap="round" />
    </svg>
  );
}

export function Shell({
  activePage,
  onNavigate,
  user,
  onQuickAdd,
  inGroupDetail = false,
  pendingCount = 0,
  children,
}: ShellProps) {
  const wide = useWide();
  const isGuest = Boolean(user?.is_guest);
  const addLabel = inGroupDetail || isGuest ? 'Add bill' : 'Add expense';

  const tabs: NavTab[] = isGuest
    ? [
        {
          id: 'groups',
          page: 'Groups',
          label: 'Groups',
          icon: Users,
          matchPages: ['Groups'],
          badge: pendingCount > 0 ? pendingCount : undefined,
        },
        { id: 'inbox', page: 'Group Inbox', label: 'Inbox', icon: Inbox, matchPages: ['Group Inbox'] },
        { id: 'alerts', page: 'Notifications', label: 'Alerts', icon: Bell, matchPages: ['Notifications'] },
        {
          id: 'account',
          page: 'Account',
          label: 'Account',
          icon: User,
          matchPages: ['Account', 'Profile', 'Security', 'Help'],
        },
      ]
    : [
        { id: 'home', page: 'Dashboard', label: 'Home', icon: House, matchPages: ['Dashboard'] },
        {
          id: 'money',
          page: 'Transactions',
          label: 'Money',
          icon: ChartColumn,
          matchPages: ['Transactions', 'Calendar', 'Reports'],
        },
        {
          id: 'reports',
          page: 'Reports',
          label: 'Reports',
          icon: FileChartColumn,
          matchPages: ['Reports'],
          desktopOnly: true,
        },
        {
          id: 'groups',
          page: 'Groups',
          label: 'Groups',
          icon: Users,
          matchPages: ['Groups', 'Group Inbox'],
          badge: pendingCount > 0 ? pendingCount : undefined,
        },
        { id: 'plan', page: 'Budgets', label: 'Plan', icon: Target, matchPages: ['Budgets', 'Savings', 'Recurring'] },
        ...(user?.is_admin
          ? [{ id: 'admin', page: 'Admin', label: 'Admin', icon: ShieldCheck, matchPages: ['Admin'], desktopOnly: true }]
          : []),
      ];

  const handleTabClick = (t: NavTab, e: React.MouseEvent) => {
    e.preventDefault();
    onNavigate(t.page);
    go(t.id);
  };

  const renderTab = (t: NavTab) => {
    const on =
      t.matchPages.includes(activePage) && !(wide && t.id === 'money' && activePage === 'Reports');
    const Icon = t.icon;
    return (
      <a
        key={t.id}
        href={`#/${t.id}`}
        onClick={(e) => handleTabClick(t, e)}
        aria-current={on ? 'page' : undefined}
        className={cn(
          'flex h-14 flex-col items-center justify-center gap-1 rounded-lg text-caption font-bold no-underline transition-colors duration-(--duration-fast) md:h-16 lg:h-13 lg:flex-row lg:justify-start lg:gap-3 lg:px-4 lg:text-heading',
          on ? 'text-accent md:bg-accent-soft' : 'text-muted hover:text-ink md:hover:bg-surface-hover'
        )}
      >
        <Icon size={23} aria-hidden />
        <span>{t.label}</span>
        {!!t.badge && (
          <span className="hidden rounded-full bg-warn-soft px-1.5 py-0.5 text-[11px] font-bold text-warn lg:ml-auto lg:inline-block">
            {t.badge}
          </span>
        )}
      </a>
    );
  };

  const slotOrder = isGuest
    ? ['order-1 md:order-none', 'order-2 md:order-none', 'order-4 md:order-none', 'order-5 md:order-none']
    : [
        'order-1 md:order-none',
        'order-2 md:order-none',
        'hidden md:block',
        'order-4 md:order-none',
        'order-5 md:order-none',
        'hidden md:block',
      ];

  return (
    <div className="min-h-dvh md:pl-24 lg:pl-60">
      <a
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
        className="sr-only z-50 rounded-md bg-ink px-4 py-3 text-bg focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-center border-t border-line bg-surface px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 md:inset-y-0 md:left-0 md:right-auto md:flex md:w-24 md:flex-col md:items-stretch md:gap-2 md:border-r md:border-t-0 md:p-3 lg:w-60 lg:p-4"
      >
        <div className="mb-3 hidden items-center justify-center gap-3 py-2 md:flex lg:justify-start lg:px-2">
          <Logo />
          <span className="hidden text-title lg:block">FinMate</span>
        </div>

        <button
          type="button"
          aria-label={addLabel}
          onClick={onQuickAdd}
          className="order-3 grid size-14 place-items-center justify-self-center rounded-xl bg-primary text-on-primary transition-[background-color,transform] duration-(--duration-fast) hover:bg-primary-hover active:scale-95 active:bg-primary-active md:order-none md:mx-auto md:mb-3 lg:hidden"
        >
          <Plus size={26} strokeWidth={2.6} aria-hidden />
        </button>

        <Button icon={Plus} className="mb-3 hidden lg:flex" onClick={onQuickAdd}>
          {addLabel}
        </Button>

        {tabs.map((t, idx) => (
          <div key={t.id} className={slotOrder[idx] || ''}>
            {renderTab(t)}
          </div>
        ))}
      </nav>

      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl px-5 pb-[max(8rem,calc(6.5rem+env(safe-area-inset-bottom)))] pt-[max(1.25rem,env(safe-area-inset-top))] outline-none md:px-8 md:pb-12 md:pt-8"
      >
        <div key={activePage} className="fm-enter">
          {children}
        </div>
      </main>
    </div>
  );
}

export function PageHeader({ title, back, action }: { title: string; back?: string; action?: ReactNode }) {
  return (
    <header className="mb-5 flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
      <div className="flex min-w-[7.5rem] flex-1 items-center gap-1">
        {back && <IconButton icon={ChevronLeft} label="Back" className="-ml-3" onClick={() => go(back)} />}
        <h1 className={cn('min-w-0 truncate', back ? 'text-title md:text-title-lg' : 'text-title-lg')}>
          {title}
        </h1>
      </div>
      {action && <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2 print:hidden">{action}</div>}
    </header>
  );
}
