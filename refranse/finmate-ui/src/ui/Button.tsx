import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger' | 'dangerSoft' | 'link';

const variants: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover active:bg-primary-active',
  secondary: 'bg-surface text-ink hover:bg-surface-hover active:bg-sunk',
  quiet: 'bg-sunk text-ink hover:bg-sunk-hover active:bg-sunk-hover',
  danger: 'bg-danger text-on-danger hover:bg-danger-hover active:bg-danger-hover',
  dangerSoft: 'bg-danger-soft text-danger hover:brightness-95 active:brightness-90',
  link: 'bg-transparent text-accent hover:underline active:opacity-80 px-2',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'lg';
  icon?: LucideIcon;
  loading?: boolean;
  full?: boolean;
}

export function Button({ variant = 'primary', size = 'lg', icon: Icon, loading, full, disabled, className, children, type = 'button', onClick, ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap text-heading transition-[background-color,transform,opacity] duration-(--duration-fast) active:scale-[0.98]',
        size === 'lg' ? 'min-h-13 rounded-lg px-5' : 'min-h-11 rounded-md px-4 text-[0.875rem] font-bold',
        full && 'w-full',
        variants[variant],
        disabled && 'pointer-events-none bg-sunk text-muted',
        className,
      )}
      {...rest}
    >
      {loading ? <LoaderCircle size={20} className="animate-spin" aria-hidden /> : Icon && <Icon size={size === 'lg' ? 20 : 18} aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, badge, className, ...rest }: { icon: LucideIcon; label: string; badge?: number } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={badge ? `${label}, ${badge} new` : label} className={cn('relative grid size-11 shrink-0 place-items-center rounded-full text-ink transition-colors duration-(--duration-fast) hover:bg-surface-hover active:bg-sunk disabled:pointer-events-none disabled:opacity-35', className)} {...rest}>
      <Icon size={22} aria-hidden />
      {!!badge && <span className="absolute right-0.5 top-0.5 min-w-4.5 rounded-full bg-danger px-1 text-center text-caption leading-4.5 text-on-danger">{badge}</span>}
    </button>
  );
}
