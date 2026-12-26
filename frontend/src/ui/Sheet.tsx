import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Button, IconButton } from './Button';

export interface SheetProps { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; busy?: boolean }

export function Sheet({ open, onClose, title, children, footer, busy }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const start = useRef<number | null>(null);
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) { if (!d.open) d.showModal(); return; }
    if (d.open) d.close();
    const t = setTimeout(() => setShown(false), 300);
    return () => clearTimeout(t);
  }, [open]);

  const close = () => { if (!busy) onClose(); };
  const drag = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => { if (window.innerWidth < 768 && !(e.target as Element).closest('button')) { start.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); } },
    onPointerMove: (e: PointerEvent<HTMLElement>) => { if (start.current === null || !ref.current) return; ref.current.dataset.dragging = ''; ref.current.style.setProperty('--drag', `${Math.max(0, e.clientY - start.current)}px`); },
    onPointerUp: (e: PointerEvent<HTMLElement>) => { if (start.current === null || !ref.current) return; const far = e.clientY - start.current > 96; start.current = null; delete ref.current.dataset.dragging; ref.current.style.removeProperty('--drag'); if (far) close(); },
    onPointerCancel: () => { start.current = null; if (ref.current) { delete ref.current.dataset.dragging; ref.current.style.removeProperty('--drag'); } },
  };

  return (
    <dialog ref={ref} aria-labelledby={id} className="fm-sheet" onCancel={(e) => { if (e.target !== e.currentTarget) return; e.preventDefault(); close(); }} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      {shown && (
        <>
          <header {...drag} className="shrink-0 touch-none pl-5 pr-3 pt-2.5 md:touch-auto md:pt-4">
            <div aria-hidden className="mx-auto mb-1 h-1.25 w-10 rounded-full bg-field md:hidden" />
            <div className="flex items-center justify-between gap-3"><h2 id={id} className="text-title">{title}</h2><IconButton icon={X} label="Close" onClick={close} /></div>
          </header>
          <div className="fm-scroll flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain px-5 pb-5 pt-2">{children}</div>
          {footer && <footer className="shrink-0 border-t border-line px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">{footer}</footer>}
        </>
      )}
    </dialog>
  );
}

export function ConfirmDialog({ open, onClose, title, body, confirm, onConfirm, busy }: { open: boolean; onClose: () => void; title: string; body: string; confirm: string; onConfirm: () => void; busy?: boolean }) {
  return (
    <Sheet open={open} onClose={onClose} title={title} busy={busy} footer={<div className="flex gap-3"><Button variant="secondary" className="flex-1" onClick={onClose} disabled={busy}>Keep it</Button><Button variant="danger" className="flex-1" onClick={onConfirm} loading={busy}>{confirm}</Button></div>}>
      <p className="text-body text-muted">{body}</p>
    </Sheet>
  );
}
