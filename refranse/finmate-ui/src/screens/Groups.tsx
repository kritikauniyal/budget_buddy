import { Pencil, Plus, ReceiptIndianRupee as Receipt, Settings, Trash2, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn';
import { niceDate } from '../lib/dates';
import { go } from '../lib/hooks';
import { balances, money, whoPaysWhom, type Debt } from '../lib/money';
import { useData, useStore } from '../lib/store';
import type { Group, GroupBill } from '../lib/types';
import type { AddRequest } from '../forms/AddSheet';
import { InviteSheet, NewGroupSheet } from '../forms/GroupSheets';
import { SettleSheet } from '../forms/SettleSheet';
import { Avatar, Badge, Button, Card, CategoryIcon, ConfirmDialog, EmptyState, IconButton, MoneyField, Row, Segmented, Sheet, TextField, useSave, useToast } from '../ui';
import { parseAmount, splitBill } from '../lib/money';
import { PageHeader } from './Shell';

const word = (n: number) => (n < 0 ? 'You owe' : n > 0 ? 'You get back' : 'All paid up');
const tone = (n: number) => (n < 0 ? 'text-danger' : n > 0 ? 'text-good' : 'text-muted');

export function Groups() {
  const { groups } = useData();
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader title="Groups" action={!!groups.length && <Button size="md" icon={Plus} onClick={() => setOpen(true)}>New group</Button>} />
      {groups.length ? <div className="grid gap-4 md:grid-cols-2">{groups.map((g) => { const n = balances(g).me; const missing = g.bills.filter((b) => b.amount === null).length; return (
        <button key={g.id} type="button" onClick={() => go(`group/${g.id}`)} className="rounded-xl bg-surface p-4.5 text-left transition-colors duration-(--duration-fast) hover:bg-surface-hover active:bg-sunk">
          <span className="flex items-center gap-3"><span className="grid size-12 place-items-center rounded-lg bg-accent-soft text-accent"><Users size={24} aria-hidden /></span><span className="min-w-0"><span className="block truncate text-heading">{g.name}</span><span className="block truncate text-label font-medium text-muted">{g.members.map((m) => (m.id === 'me' ? 'You' : m.name)).join(', ')}</span></span></span>
          <span className="mt-4 flex items-end justify-between gap-3"><span><span className="block text-label text-muted">{word(n)}</span>{!!n && <span className={cn('block text-title-lg tabular-nums', tone(n))}>{money(Math.abs(n))}</span>}</span>{!!missing && <Badge tone="warn">{missing} needs an amount</Badge>}</span>
        </button>); })}</div>
        : <Card><EmptyState icon={Users} title="Split bills with friends" body="Make a group for a trip, your flat or a dinner. We'll work out who owes whom." action="New group" onAction={() => setOpen(true)} /></Card>}
      <NewGroupSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function GroupScreen({ id, onAdd }: { id: string; onAdd: (r: AddRequest) => void }) {
  const store = useStore();
  const { groups } = useData();
  const toast = useToast();
  const { busy, run } = useSave();
  const g = groups.find((x) => x.id === id);
  const [tab, setTab] = useState<'bills' | 'balances' | 'people'>('bills');
  const [debt, setDebt] = useState<Debt | null>(null);
  const [sheet, setSheet] = useState<'invite' | 'settings' | 'delete' | null>(null);
  const [bill, setBill] = useState<GroupBill | null>(null);
  const [name, setName] = useState(g?.name ?? '');
  const [fix, setFix] = useState('');
  const [err, setErr] = useState('');
  if (!g) return <><PageHeader title="Group" back="groups" /><Card><EmptyState icon={Users} title="This group isn't here" body="It may have been deleted." action="See your groups" onAction={() => go('groups')} /></Card></>;
  const net = balances(g);
  const debts = whoPaysWhom(g);
  const mine = debts.find((x) => x.from === 'me' || x.to === 'me');
  const myDebts = debts.filter((x) => x.from === 'me' || x.to === 'me').length;
  const who = (x: string) => (x === 'me' ? 'You' : g.members.find((m) => m.id === x)?.name ?? '');
  const spent = g.bills.reduce((n, b) => n + (b.amount ?? 0), 0);
  const paid = (x: string) => g.bills.filter((b) => b.paidBy === x).reduce((n, b) => n + (b.amount ?? 0), 0);
  const removeBill = async (b: GroupBill) => { if (await run(() => store.deleteGroupBill(g.id, b.id))) { setBill(null); toast({ text: `${b.title} deleted`, action: 'Undo', onAction: () => { void run(() => store.saveGroupBill(g.id, b)); } }); } };
  const addAmount = async (b: GroupBill) => { const n = parseAmount(fix); if (!n) return setErr('Enter how much it cost.'); const r = splitBill(n, 'equal', g.members.map((m) => m.id)); if (r.ok && await run(() => store.saveGroupBill(g.id, { ...b, amount: n, split: 'equal', shares: r.shares }), { text: 'Amount added' })) { setBill(null); setFix(''); } };
  return (
    <>
      <PageHeader title={g.name} back="groups" action={<><IconButton icon={UserPlus} label="Invite a friend" onClick={() => setSheet('invite')} /><IconButton icon={Settings} label="Group settings" onClick={() => { setName(g.name); setSheet('settings'); }} /></>} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section aria-label="Your balance" className="rounded-2xl bg-hero p-5 text-on-hero">
          <p className="text-body text-on-hero-muted">{word(net.me)}</p><p className="text-display tabular-nums">{money(Math.abs(net.me))}</p>
          <p className="text-body text-on-hero-muted">{mine ? (mine.from === 'me' ? `Pay ${who(mine.to)} to clear it` : `${who(mine.from)} owes you ${money(mine.amount)}${myDebts > 1 ? `, and ${myDebts - 1} more` : ''}`) : 'Nobody owes you, and you owe nobody.'}</p>
          <div className="mt-4 grid grid-cols-2 gap-3 *:px-3">{mine && <Button variant="secondary" className="bg-white text-[#172554] hover:bg-[#E3E8F0] active:bg-[#DAE0EA]" onClick={() => setDebt(mine)}>{mine.from === 'me' ? 'Pay back' : 'Got paid'}</Button>}<Button className={cn('bg-white/15 text-white hover:bg-white/25 active:bg-white/30', !mine && 'col-span-2')} icon={Plus} onClick={() => onAdd({ mode: 'group', groupId: g.id })}>Add bill</Button></div>
        </section>
        <div>
          <Segmented label="Group sections" value={tab} onChange={setTab} options={[{ value: 'bills', label: 'Bills' }, { value: 'balances', label: 'Who owes' }, { value: 'people', label: 'People' }]} />
          <div key={tab} className="fm-enter mt-4 flex flex-col gap-4">
            {tab === 'bills' && <Card className="p-1">{g.bills.length ? g.bills.map((b) => { const share = b.shares.me ?? 0; return <Row key={b.id} onClick={() => { setBill(b); setFix(''); setErr(''); }} lead={<CategoryIcon name={b.category} />} title={b.title} note={`${who(b.paidBy)} paid, ${niceDate(b.date)}`} end={<span className="text-right"><span className="block text-body font-bold tabular-nums">{b.amount === null ? 'No amount' : money(b.amount)}</span><span className={cn('block text-label', b.amount === null ? 'text-warn' : 'text-muted')}>{b.amount === null ? 'Tap to add' : `Your part ${money(share)}`}</span></span>} />; }) : <EmptyState icon={Receipt} title="No bills yet" body="Add the first bill and we'll split it for you." action="Add bill" onAction={() => onAdd({ mode: 'group', groupId: g.id })} />}</Card>}
            {tab === 'balances' && <>
              <Card><h2 className="text-heading">{debts.length ? 'To clear everything' : 'Everyone is paid up'}</h2>{debts.map((x) => <div key={x.from + x.to} className="mt-3 flex items-center gap-3"><p className="flex-1 text-body font-semibold">{who(x.from)} {x.from === 'me' ? 'pay' : 'pays'} {x.to === 'me' ? 'you' : who(x.to)} {money(x.amount)}</p><Button size="md" variant="quiet" onClick={() => setDebt(x)}>Mark paid</Button></div>)}</Card>
              <Card><h2 className="mb-1 text-heading">Each person</h2><p className="text-label font-medium text-muted">{money(spent)} spent in total</p>{g.members.map((m) => <div key={m.id} className="mt-3 flex justify-between gap-3"><div><p className="text-body font-semibold">{who(m.id)}</p><p className="text-label font-medium text-muted">Paid {money(paid(m.id))}</p></div><p className={cn('text-body font-bold tabular-nums', tone(net[m.id]))}>{net[m.id] < 0 ? `${m.id === 'me' ? 'Owe' : 'Owes'} ${money(-net[m.id])}` : net[m.id] > 0 ? `${m.id === 'me' ? 'Get' : 'Gets'} ${money(net[m.id])}` : 'Paid up'}</p></div>)}</Card>
              <Card><h2 className="text-heading">Payments made</h2>{g.payments.length ? g.payments.map((p) => <div key={p.id} className="mt-3 flex justify-between gap-3"><div><p className="text-body font-semibold">{who(p.from)} paid {p.to === 'me' ? 'you' : who(p.to)}</p><p className="text-label font-medium text-muted">{niceDate(p.date)}, {p.method}</p></div><p className="text-body font-bold tabular-nums">{money(p.amount)}</p></div>) : <p className="mt-1 text-body text-muted">None yet.</p>}</Card>
            </>}
            {tab === 'people' && <><Card className="p-1">{g.members.map((m, i) => <Row key={m.id} lead={<Avatar name={m.name} index={i} size={42} />} title={m.id === 'me' ? `${m.name} (you)` : m.name} note={m.role === 'admin' ? 'Can change this group' : m.role === 'guest' ? 'Joined by link, no account' : `Joined ${niceDate(m.joined)}`} />)}</Card><Button full icon={UserPlus} variant="secondary" onClick={() => setSheet('invite')}>Invite a friend</Button></>}
          </div>
        </div>
      </div>
      <SettleSheet group={g} debt={debt} onClose={() => setDebt(null)} />
      <InviteSheet group={g} open={sheet === 'invite'} onClose={() => setSheet(null)} />
      <BillSheetView g={g} bill={bill} who={who} busy={busy} onClose={() => setBill(null)} onEdit={(b) => { setBill(null); onAdd({ mode: 'group', groupId: g.id, bill: b }); }} onDelete={removeBill} onAmount={addAmount} value={fix} onValue={(v) => { setFix(v); setErr(''); }} error={err} />
      <Sheet open={sheet === 'settings'} onClose={() => setSheet(null)} title="Group settings" busy={busy} footer={<Button full loading={busy} onClick={async () => { if (!name.trim()) return; if (await run(() => store.renameGroup(g.id, name.trim()), { text: 'Saved' })) setSheet(null); }}>Save</Button>}>
        <TextField label="Group name" value={name} error={name.trim() ? undefined : 'Give the group a name.'} onChange={(e) => setName(e.target.value)} />
        <Button variant="dangerSoft" icon={Trash2} full onClick={() => setSheet('delete')}>Delete group</Button>
      </Sheet>
      <ConfirmDialog open={sheet === 'delete'} onClose={() => setSheet(null)} busy={busy} title={`Delete ${g.name}?`} body="This removes all its bills and payments for everyone. You can't get them back." confirm="Delete group" onConfirm={async () => { if (await run(() => store.deleteGroup(g.id), { text: 'Group deleted' })) go('groups'); }} />
    </>
  );
}

function BillSheetView({ g, bill, who, busy, onClose, onEdit, onDelete, onAmount, value, onValue, error }: { g: Group; bill: GroupBill | null; who: (id: string) => string; busy: boolean; onClose: () => void; onEdit: (b: GroupBill) => void; onDelete: (b: GroupBill) => void; onAmount: (b: GroupBill) => void; value: string; onValue: (v: string) => void; error: string }) {
  const [last, setLast] = useState(bill);
  if (bill && bill !== last) setLast(bill);
  if (!last) return null;
  const missing = last.amount === null;
  return (
    <Sheet open={!!bill} onClose={onClose} title={last.title} busy={busy} footer={<div className="flex gap-3"><Button variant="dangerSoft" icon={Trash2} className="flex-1" disabled={busy} onClick={() => onDelete(last)}>Delete</Button>{missing && <Button icon={Pencil} className="flex-1" loading={busy} onClick={() => onAmount(last)}>Save</Button>}{!missing && <Button icon={Pencil} className="flex-1" onClick={() => onEdit(last)}>Edit</Button>}</div>}>
      {missing ? <MoneyField label="How much was it?" hint="We'll split it equally." value={value} onValue={onValue} error={error} /> : <p className="text-display tabular-nums">{money(last.amount ?? 0)}</p>}
      <p className="text-body text-muted">{who(last.paidBy)} paid with {last.method}, {niceDate(last.date)}</p>
      {!missing && <Card><h3 className="text-heading">Who pays what</h3>{g.members.filter((m) => last.shares[m.id]).map((m) => <div key={m.id} className="mt-3 flex justify-between text-body"><span>{who(m.id)}</span><span className="font-bold tabular-nums">{money(last.shares[m.id])}</span></div>)}</Card>}
    </Sheet>
  );
}
