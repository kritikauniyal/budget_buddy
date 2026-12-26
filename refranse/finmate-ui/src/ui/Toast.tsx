import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface ToastInput { text: string; tone?: 'good' | 'bad'; action?: string; onAction?: () => void }
type Item = ToastInput & { id: number };
const Ctx = createContext<(t: ToastInput) => void>(() => undefined);
export const useToast = () => useContext(Ctx);

export function ToastView({ text, tone = 'good', action, onAction, onClose }: ToastInput & { onClose: () => void }) {
  const Icon = tone === 'bad' ? CircleAlert : CircleCheck;
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className="fm-toast pointer-events-auto flex min-h-14 w-full items-center gap-3 rounded-lg bg-ink py-1.5 pl-4 pr-1.5 text-bg md:w-96">
      <Icon size={20} className="shrink-0" aria-hidden />
      <span className="flex-1 text-[0.875rem] font-semibold">{text}</span>
      {action && <button type="button" onClick={() => { onAction?.(); onClose(); }} className="h-11 rounded-md px-3 text-[0.875rem] font-extrabold underline underline-offset-4 hover:no-underline">{action}</button>}
      <button type="button" aria-label="Dismiss" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-md"><X size={18} aria-hidden /></button>
    </div>
  );
}

function Timed({ item, onClose }: { item: Item; onClose: (id: number) => void }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || item.tone === 'bad') return;
    const t = setTimeout(() => onClose(item.id), item.action ? 7000 : 4000);
    return () => clearTimeout(t);
  }, [paused, item, onClose]);
  return <div className="w-full md:w-auto" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}><ToastView {...item} onClose={() => onClose(item.id)} /></div>;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Item[]>([]);
  const close = useCallback((id: number) => setItems((l) => l.filter((x) => x.id !== id)), []);
  const show = useMemo(() => (t: ToastInput) => setItems((l) => [...l.slice(-1), { ...t, id: Date.now() + Math.random() }]), []);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div className={cn('fm-noprint pointer-events-none fixed inset-x-4 bottom-24 z-50 flex flex-col items-center gap-2 md:inset-x-auto md:bottom-6 md:right-6 md:items-end')}>{items.map((t) => <Timed key={t.id} item={t} onClose={close} />)}</div>
    </Ctx.Provider>
  );
}

export function useSave() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<unknown>, done?: ToastInput | null) => {
    setBusy(true);
    try { await work(); if (done) toast(done); return true; }
    catch { toast({ tone: 'bad', text: "That didn't save. Check your internet and try again." }); return false; }
    finally { setBusy(false); }
  };
  return { busy, run };
}
