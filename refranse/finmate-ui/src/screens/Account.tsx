import { Bell, LifeBuoy, LogOut, Plus, Settings, Shield, Tag, Trash2, User } from 'lucide-react';
import { useState } from 'react';
import { niceDate } from '../lib/dates';
import { go } from '../lib/hooks';
import { useData, useStore } from '../lib/store';
import { Button, Card, CategoryIcon, EmptyState, ErrorText, IconButton, inputClass, PasswordField, Row, SelectField, Sheet, Switch, TextField, useSave, useToast } from '../ui';
import { PageHeader } from './Shell';

export function Account({ onSignOut }: { onSignOut: () => void }) {
  const { profile } = useData();
  return (
    <div className="mx-auto max-w-xl"><PageHeader title={profile.name} back="home" />
      <div className="flex flex-col gap-5">
        <Card className="p-1">
          <Row lead={<User size={22} aria-hidden />} title="Your details" note="Name, phone, currency, language" onClick={() => go('profile')} chevron />
          <Row lead={<Bell size={22} aria-hidden />} title="Alerts" note="Choose what we tell you about" onClick={() => go('alerts/settings')} chevron />
          <Row lead={<Tag size={22} aria-hidden />} title="Categories" note="Add your own kinds of spending" onClick={() => go('categories')} chevron />
          <Row lead={<Shield size={22} aria-hidden />} title="Password and devices" note="Keep your account safe" onClick={() => go('security')} chevron />
          <Row lead={<LifeBuoy size={22} aria-hidden />} title="Help" note="Quick answers, or ask us" onClick={() => go('help')} chevron />
        </Card>
        <Button variant="secondary" icon={LogOut} full onClick={onSignOut}>Sign out</Button>
      </div>
    </div>
  );
}

export function ProfileScreen() {
  const store = useStore();
  const { profile } = useData();
  const { busy, run } = useSave();
  const [p, setP] = useState(profile);
  const [error, setError] = useState('');
  return (
    <form noValidate className="mx-auto flex max-w-xl flex-col gap-4 *:[header]:mb-1" onSubmit={(e) => { e.preventDefault(); if (!p.name.trim()) return setError('Enter your name.'); void run(() => store.saveProfile(p), { text: 'Details saved' }); }}>
      <PageHeader title="Your details" back="account" />
      <TextField label="Name" autoComplete="name" value={p.name} error={error} onChange={(e) => { setP({ ...p, name: e.target.value }); setError(''); }} />
      <TextField label="Email" value={p.email} disabled hint="This can't be changed." />
      <TextField label="Phone (optional)" type="tel" autoComplete="tel" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} />
      <SelectField label="Currency" value={p.currency} onValue={(currency) => setP({ ...p, currency })} options={[{ value: 'INR', label: '₹ Indian rupee' }, { value: 'USD', label: '$ US dollar' }, { value: 'EUR', label: '€ Euro' }, { value: 'GBP', label: '£ British pound' }]} />
      <SelectField label="Language" value={p.language} onValue={(language) => setP({ ...p, language })} options={['English', 'हिंदी', 'Español'].map((l) => ({ value: l, label: l }))} />
      <Button type="submit" full loading={busy}>{busy ? 'Saving' : 'Save'}</Button>
    </form>
  );
}

export function Alerts() {
  const store = useStore();
  const { notices } = useData();
  const { busy, run } = useSave();
  const list = (title: string, items: typeof notices) => !!items.length && <section><h2 className="mb-2 text-heading">{title}</h2><Card className="p-1">{items.map((n) => <Row key={n.id} title={n.title} note={`${n.body}, ${niceDate(n.date)}`} onClick={() => go(n.route)} lead={<span className={n.read ? 'size-2.5' : 'size-2.5 rounded-full bg-accent'}>{!n.read && <span className="sr-only">New</span>}</span>} chevron />)}</Card></section>;
  return (
    <div className="mx-auto max-w-xl"><PageHeader title="Alerts" back="home" action={<>{notices.some((n) => !n.read) && <Button size="md" variant="link" loading={busy} onClick={() => run(() => store.markNoticesRead())}>Mark all read</Button>}<IconButton icon={Settings} label="Alert settings" onClick={() => go('alerts/settings')} /></>} />
      <div className="flex flex-col gap-5">{list('To do', notices.filter((n) => n.needsAction))}{list('Updates', notices.filter((n) => !n.needsAction))}{!notices.length && <Card><EmptyState icon={Bell} title="You're all caught up" body="We'll tell you here when something needs you." /></Card>}</div>
    </div>
  );
}

export function AlertSettings() {
  const store = useStore();
  const { alerts } = useData();
  const { run } = useSave();
  const set = (k: keyof typeof alerts) => (v: boolean) => { void run(() => store.saveAlerts({ ...alerts, [k]: v })); };
  return <div className="mx-auto max-w-xl"><PageHeader title="Alert settings" back="account" /><Card className="py-1.5"><Switch label="My spending" hint="Close to a limit, over budget, or a goal reached" checked={alerts.spending} onChange={set('spending')} /><Switch label="Regular bills" hint="When a bill is due and recorded" checked={alerts.bills} onChange={set('bills')} /><Switch label="Groups" hint="New bills, payments, and amounts still missing" checked={alerts.groups} onChange={set('groups')} /></Card></div>;
}

export function Categories() {
  const store = useStore();
  const { categories } = useData();
  const toast = useToast();
  const { busy, run } = useSave();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#1D55D0');
  const [error, setError] = useState('');
  const colors: [string, string][] = [['#1D55D0', 'Blue'], ['#0F766E', 'Teal'], ['#6547BF', 'Purple'], ['#B3195F', 'Pink'], ['#B8480F', 'Orange'], ['#8F6200', 'Gold']];
  const submit = async () => {
    const n = name.trim();
    if (!n) return setError('Give it a name.');
    if (categories.some((c) => c.kind === 'expense' && c.name.toLowerCase() === n.toLowerCase())) return setError(`You already have ${n}.`);
    if (await run(() => store.saveCategory({ name: n, kind: 'expense', color, custom: true }), { text: `${n} added` })) { setOpen(false); setName(''); }
  };
  return (
    <div className="mx-auto max-w-xl"><PageHeader title="Categories" back="account" action={<Button size="md" icon={Plus} onClick={() => setOpen(true)}>Add</Button>} />
      <Card className="p-1">{categories.filter((c) => c.kind === 'expense').map((c) => <Row key={c.name} lead={<CategoryIcon name={c.name} color={c.color} size={38} />} title={c.name} end={c.custom && <IconButton icon={Trash2} label={`Delete ${c.name}`} onClick={async () => { if (await run(() => store.deleteCategory(c.name))) toast({ text: `${c.name} deleted`, action: 'Undo', onAction: () => { void run(() => store.saveCategory(c)); } }); }} />} />)}</Card>
      <Sheet open={open} onClose={() => setOpen(false)} busy={busy} title="New category" footer={<Button full loading={busy} onClick={submit}>{busy ? 'Saving' : 'Save'}</Button>}>
        <TextField label="Name" placeholder="Pets" value={name} error={error} onChange={(e) => { setName(e.target.value); setError(''); }} />
        <div><p className="mb-2 text-label">Colour</p><div className="flex justify-between">{colors.map(([c, l]) => <button key={c} type="button" aria-label={l} aria-pressed={c === color} onClick={() => setColor(c)} className={`grid size-12 place-items-center rounded-full border-3 ${c === color ? 'border-ink' : 'border-transparent'}`}><span className="size-8.5 rounded-full" style={{ background: c }} /></button>)}</div></div>
      </Sheet>
    </div>
  );
}

export function Security() {
  const { api } = useStore();
  const { busy, run } = useSave();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 *:[header]:mb-0"><PageHeader title="Password and devices" back="account" />
      <Card><form noValidate className="flex flex-col gap-4" onSubmit={async (e) => { e.preventDefault(); const x: Record<string, string> = {}; if (!cur) x.cur = 'Enter the password you use now.'; if (next.length < 8) x.next = 'Use at least 8 characters.'; setErrors(x); if (!Object.keys(x).length && await run(() => api.changePassword(cur, next), { text: 'Password changed' })) { setCur(''); setNext(''); } }}>
        <h2 className="text-heading">Change password</h2>
        <PasswordField label="Password now" autoComplete="current-password" value={cur} error={errors.cur} onChange={(e) => { setCur(e.target.value); setErrors({}); }} />
        <PasswordField label="New password" autoComplete="new-password" value={next} hint="At least 8 characters" error={errors.next} onChange={(e) => { setNext(e.target.value); setErrors({}); }} />
        <Button type="submit" full loading={busy}>{busy ? 'Saving' : 'Change password'}</Button>
      </form></Card>
      <Card><h2 className="text-heading">Lost a phone?</h2><p className="mb-4 mt-1 text-body text-muted">Sign out everywhere except this device.</p><Button variant="quiet" full onClick={() => run(() => api.signOutOtherDevices(), { text: 'Other devices signed out' })}>Sign out other devices</Button></Card>
    </div>
  );
}

export function Help() {
  const { api } = useStore();
  const { busy, run } = useSave();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const faqs = [['How do I split a bill?', 'Tap the plus button, choose Group, enter the amount and save. We split it equally unless you change it.'], ['How do I pay a friend back?', 'Send the money in your usual app. Then tap Pay back here so both of you see it is done.'], ['Can friends join without an account?', 'Yes. Open the group, tap Invite and send them the link.'], ['Can my groups see my own spending?', 'No. They only see bills in the group.']];
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 *:[header]:mb-0"><PageHeader title="Help" back="account" />
      <Card className="py-1.5">{faqs.map(([q, a]) => <details key={q} className="group"><summary className="flex min-h-14 list-none items-center justify-between gap-3 text-body font-semibold">{q}<Plus size={18} className="shrink-0 text-muted transition-transform duration-(--duration-base) group-open:rotate-45" aria-hidden /></summary><p className="pb-4 text-body text-muted">{a}</p></details>)}</Card>
      <form noValidate onSubmit={async (e) => { e.preventDefault(); if (!text.trim()) return setError('Write your question first.'); if (await run(() => api.sendSupportMessage(text), { text: 'Message sent' })) setText(''); }}>
        <label htmlFor="ask" className="mb-2 block text-heading">Still stuck? Ask us</label>
        <textarea id="ask" rows={4} value={text} aria-invalid={!!error || undefined} aria-describedby={error ? 'ask-error' : undefined} onChange={(e) => { setText(e.target.value); setError(''); }} className={`${inputClass(error)} h-auto resize-none py-3`} />
        <ErrorText id="ask-error">{error}</ErrorText>
        <Button type="submit" full className="mt-4" loading={busy}>{busy ? 'Sending' : 'Send'}</Button>
      </form>
    </div>
  );
}
