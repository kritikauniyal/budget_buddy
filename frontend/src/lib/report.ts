import { addDays, dayCount, fullDate, inRange, iso, monthKey, monthRange, monthTitle, parse, rangeFor, shiftMonth, today, type Period, type Range } from './dates';
import { balances, limitStatus, money, whoPaysWhom } from './money';
import type { Data, Group } from './types';

export type Scope = 'all' | 'mine' | `group:${string}`;
export interface MemberRow { id: string; name: string; paid: number; part: number; net: number }
export interface GroupRow { id: string; name: string; total: number; count: number; part: number; paid: number; net: number; members: MemberRow[]; debts: { from: string; to: string; amount: number; mine: boolean }[] }
export interface Entry { id: string; date: string; title: string; kind: 'expense' | 'income'; category: string; amount: number; method: string; group?: string; groupId?: string; paidBy?: string }
export interface MonthRow { key: string; spent: number; received: number; left: number }
export interface CategoryRow { name: string; amount: number; count: number; share: number; before: number | null }
export interface DayCell { date: string; spent: number; received: number; count: number; level: 0 | 1 | 2 | 3 | 4; future: boolean }
export interface CalendarMonth { key: string; title: string; offset: number; days: DayCell[]; spent: number; received: number; quietDays: number; busiest: DayCell | null }

export const PERIOD_LABEL: Record<string, string> = { month: 'This month', last: 'Last month', quarter: 'Last 3 months', year: 'This year', lastyear: 'Last year', custom: 'Pick dates', all: 'All time' };
const sum = (l: { amount: number }[]) => Math.round(l.reduce((n, x) => n + x.amount, 0) * 100) / 100;

export function entriesOf(data: Data, scope: Scope): Entry[] {
  const only = scope.startsWith('group:') ? scope.slice(6) : null;
  const own: Entry[] = only ? [] : data.transactions.map((t) => ({ id: t.id, date: t.date, title: t.title, kind: t.kind, category: t.category, amount: t.amount, method: t.method ?? '' }));
  const shared: Entry[] = scope === 'mine' ? [] : data.groups.filter((g) => !only || g.id === only).flatMap((g) => g.bills.filter((b) => (!b.status || b.status === 'confirmed') && b.amount !== null && (only || b.shares.me)).map((b) => ({ id: `g${b.id}`, date: b.date, title: b.title, kind: 'expense' as const, category: b.category, amount: only ? b.amount ?? 0 : b.shares.me, method: b.method, group: g.name, groupId: g.id, paidBy: g.members.find((m) => m.id === b.paidBy)?.name ?? '' })));
  return [...own, ...shared].sort((a, b) => b.date.localeCompare(a.date));
}

function groupRow(g: Group, range: Range): GroupRow {
  const name = (id: string) => (id === 'me' ? 'You' : g.members.find((m) => m.id === id)?.name ?? '');
  const bills = g.bills.filter((b) => (!b.status || b.status === 'confirmed') && b.amount !== null && inRange(b.date, range));
  const net = balances(g);
  const members = g.members.map((m) => ({ id: m.id, name: name(m.id), paid: sum(bills.filter((b) => b.paidBy === m.id).map((b) => ({ amount: b.amount ?? 0 }))), part: sum(bills.map((b) => ({ amount: b.shares[m.id] ?? 0 }))), net: net[m.id] ?? 0 }));
  const me = members.find((m) => m.id === 'me');
  return { id: g.id, name: g.name, total: sum(bills.map((b) => ({ amount: b.amount ?? 0 }))), count: bills.length, part: me?.part ?? 0, paid: me?.paid ?? 0, net: me?.net ?? 0, members, debts: whoPaysWhom(g).map((d) => ({ from: name(d.from), to: name(d.to), amount: d.amount, mine: d.from === 'me' || d.to === 'me' })) };
}

export function beforeRange(period: Period, r: Range): Range | null {
  const back = (s: string, months: number) => { const d = parse(s); const last = new Date(d.getFullYear(), d.getMonth() - months + 1, 0).getDate(); return iso(new Date(d.getFullYear(), d.getMonth() - months, Math.min(d.getDate(), last))); };
  if (period === 'all') return null;
  const months = { month: 1, last: 1, quarter: 3, year: 12, lastyear: 12 }[period as string];
  if (months) { const full = r.to === monthRange(monthKey(r.to)).to; const to = back(r.to, months); return { from: back(r.from, months), to: full ? monthRange(monthKey(to)).to : to }; }
  return { from: addDays(r.from, -dayCount(r)), to: addDays(r.from, -1) };
}

const group = <T extends { amount: number }>(list: T[], key: (x: T) => string) => { const o = new Map<string, { amount: number; count: number }>(); list.forEach((x) => { const k = key(x); const v = o.get(k) ?? { amount: 0, count: 0 }; o.set(k, { amount: v.amount + x.amount, count: v.count + 1 }); }); return o; };

export function monthRows(entries: Entry[], from: string, to: string): MonthRow[] {
  const out: MonthRow[] = [];
  const spent = group(entries.filter((e) => e.kind === 'expense'), (e) => monthKey(e.date));
  const got = group(entries.filter((e) => e.kind === 'income'), (e) => monthKey(e.date));
  for (let k = monthKey(from); k <= monthKey(to); k = shiftMonth(k, 1)) { const s = spent.get(k)?.amount ?? 0; const g = got.get(k)?.amount ?? 0; out.push({ key: k, spent: s, received: g, left: g - s }); }
  return out;
}

export function calendarMonth(entries: Entry[], key: string, now = today()): CalendarMonth {
  const r = monthRange(key);
  const list = entries.filter((e) => inRange(e.date, r));
  const n = dayCount(r);
  const totals = Array.from({ length: n }, (_, i) => { const date = addDays(r.from, i); const day = list.filter((e) => e.date === date); return { date, spent: sum(day.filter((e) => e.kind === 'expense')), received: sum(day.filter((e) => e.kind === 'income')), count: day.length }; });
  const some = totals.map((d) => d.spent).filter(Boolean).sort((a, b) => a - b);
  const cut = (q: number) => some[Math.min(some.length - 1, Math.floor(some.length * q))] ?? 0;
  const level = (v: number) => (!v ? 0 : v >= cut(0.85) && some.length > 3 ? 4 : v >= cut(0.6) ? 3 : v >= cut(0.3) ? 2 : 1) as DayCell['level'];
  const days = totals.map((d) => ({ ...d, level: level(d.spent), future: d.date > now }));
  const first = entries.at(-1)?.date ?? now;
  return { key, title: monthTitle(key), offset: (parse(r.from).getDay() + 6) % 7, days, spent: sum(list.filter((e) => e.kind === 'expense')), received: sum(list.filter((e) => e.kind === 'income')), quietDays: days.filter((d) => !d.spent && !d.future && d.date >= first).length, busiest: days.reduce<DayCell | null>((a, d) => (d.spent > (a?.spent ?? 0) ? d : a), null) };
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function buildReport(data: Data, period: Period, custom: Range, scope: Scope, now = today()) {
  const entries = entriesOf(data, scope);
  const oldest = entries.at(-1)?.date ?? now;
  const asked = rangeFor(period, custom, now);
  const range: Range = { from: period === 'all' ? oldest : asked.from, to: asked.to > now ? now : asked.to };
  if (range.to < range.from) range.to = range.from;
  const list = entries.filter((e) => inRange(e.date, range));
  const out = list.filter((e) => e.kind === 'expense');
  const spent = sum(out);
  const received = sum(list.filter((e) => e.kind === 'income'));
  const days = dayCount(range);
  const prior = beforeRange(period, range);
  const before = prior && prior.to >= oldest ? entries.filter((e) => e.kind === 'expense' && inRange(e.date, prior)) : null;
  const hasBefore = !!before?.length;
  const beforeCats = group(before ?? [], (e) => e.category);
  const categories: CategoryRow[] = [...group(out, (e) => e.category)].map(([name, v]) => ({ name, amount: v.amount, count: v.count, share: v.amount / spent, before: hasBefore ? beforeCats.get(name)?.amount ?? 0 : null })).sort((a, b) => b.amount - a.amount);
  const methods = [...group(out, (e) => e.method || 'Other')].map(([name, v]) => ({ name, amount: v.amount, count: v.count, share: v.amount / spent })).sort((a, b) => b.amount - a.amount);
  const months = monthRows(list, range.from, range.to);
  const singleMonth = months.length === 1;
  const flow = singleMonth ? monthRows(entries, shiftMonth(monthKey(range.to), -5) + '-01', range.to).filter((m) => m.key >= monthKey(oldest)) : months;
  const byDay = group(out, (e) => e.date);
  const trend: { label: string; title: string; amount: number }[] = [];
  let step: 'day' | 'week' | 'month' = 'month';
  if (days <= 31) { step = 'day'; for (let i = 0; i < days; i += 1) { const d = addDays(range.from, i); trend.push({ label: String(Number(d.slice(8))), title: fullDate(d), amount: byDay.get(d)?.amount ?? 0 }); } }
  else if (days <= 120) { step = 'week'; for (let d = range.from; d <= range.to; d = addDays(d, 7)) { const end = addDays(d, 6) > range.to ? range.to : addDays(d, 6); trend.push({ label: `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`, title: `${fullDate(d)} to ${fullDate(end)}`, amount: sum(out.filter((e) => e.date >= d && e.date <= end)) }); } }
  else months.forEach((m) => trend.push({ label: monthTitle(m.key).slice(0, 3), title: monthTitle(m.key), amount: m.spent }));
  const dayTotals = WEEKDAYS.map(() => ({ amount: 0, days: 0 }));
  for (let i = 0; i < days; i += 1) { const d = addDays(range.from, i); const w = (parse(d).getDay() + 6) % 7; dayTotals[w].days += 1; dayTotals[w].amount += byDay.get(d)?.amount ?? 0; }
  const weekdays = WEEKDAYS.map((name, i) => ({ name, amount: dayTotals[i].days ? Math.round(dayTotals[i].amount / dayTotals[i].days) : 0 }));
  const own = out.filter((e) => !e.group);
  const only = scope.startsWith('group:');
  const budget = singleMonth && !only && data.budget.total ? { total: data.budget.total, spent: sum(own), ...limitStatus(sum(own), data.budget.total), limits: Object.entries(data.budget.limits).map(([name, limit]) => { const used = sum(own.filter((e) => e.category === name)); return { name, limit, used, ...limitStatus(used, limit) }; }).sort((a, b) => b.percent - a.percent) } : null;
  const groups = scope === 'mine' ? [] : data.groups.filter((g) => !only || `group:${g.id}` === scope).map((g) => groupRow(g, range));
  const people = groups.flatMap((g) => g.debts.filter((d) => d.mine).map((d) => ({ name: d.from === 'You' ? d.to : d.from, group: g.name, amount: d.from === 'You' ? -d.amount : d.amount })));
  const soon = addDays(now, 30);
  const bills = only ? [] : data.regularBills.filter((b) => b.active && b.nextDue <= soon).sort((a, b) => a.nextDue.localeCompare(b.nextDue)).map((b) => ({ name: b.name, amount: b.amount, due: b.nextDue }));
  const owe = -sum(people.filter((p) => p.amount < 0));
  const get = sum(people.filter((p) => p.amount > 0));
  const liability = { owe: owe || 0, get, people, bills, billsTotal: sum(bills), total: Math.round((owe + sum(bills)) * 100) / 100 };
  const parts = scope === 'all' ? [{ name: 'Personal', amount: sum(own) }, ...groups.map((g) => ({ name: g.name, amount: g.part }))].filter((p) => p.amount > 0).map((p) => ({ ...p, share: p.amount / spent })) : [];
  const who = scope === 'mine' ? 'Personal report' : only ? `${groups[0]?.name ?? 'Group'} report` : 'Master report';
  const about = scope === 'mine' ? 'Only your own spending. Group bills are not included.' : only ? 'Every bill in this group, and who still owes whom.' : 'Your personal spending plus your part of every group bill.';
  const title = singleMonth && (period === 'month' || period === 'last') ? monthTitle(monthKey(range.to)) : period === 'year' || period === 'lastyear' ? range.to.slice(0, 4) : PERIOD_LABEL[period] && period !== 'custom' ? PERIOD_LABEL[period] : range.from === monthRange(monthKey(range.from)).from && singleMonth && (range.to === monthRange(monthKey(range.to)).to || range.to === now) ? monthTitle(monthKey(range.to)) : 'Your dates';
  const beforeSum = hasBefore && before ? sum(before) : null;
  const beforeText = { month: 'the same days last month', last: 'the month before', quarter: 'the 3 months before', year: 'the same time last year', lastyear: 'the year before' }[period as string] ?? `the ${days} days before`;
  const diff = beforeSum === null ? 0 : Math.round((spent - beforeSum) * 100) / 100;
  const subject = only ? 'The group' : 'You';
  const short: string[] = [];
  if (!spent) short.push(`${subject} spent nothing in these dates.`);
  else {
    short.push(`${subject} spent ${money(spent)}${beforeSum === null ? '' : diff === 0 ? `, the same as ${beforeText}` : `, ${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${beforeText}`}.`);
    short.push(`The biggest part was ${categories[0].name}: ${money(categories[0].amount)}, or ${Math.round(categories[0].share * 100)}% of it.`);
  }
  if (received) short.push(received >= spent ? `You received ${money(received)}, so ${money(received - spent)} was left over.` : `You received ${money(received)}, which is ${money(spent - received)} less than you spent.`);
  if (scope !== 'mine' && groups.length) short.push(!owe && !get ? 'Nobody owes you anything, and you owe nobody.' : [owe ? `you owe ${money(owe)}` : '', get ? `${only ? 'the group owes' : 'friends owe'} you ${money(get)}` : ''].filter(Boolean).join(', and ').replace(/^./, (c) => c.toUpperCase()) + '.');
  if (budget) short.push(budget.spent > budget.total ? `You went ${money(budget.spent - budget.total)} over your ${money(budget.total)} budget.` : `You have ${money(budget.total - budget.spent)} left from your ${money(budget.total)} budget.`);
  return {
    who, about, short, liability, parts, subject, isGroup: only,
    period, scope, title, range, rangeText: range.from === range.to ? fullDate(range.from) : `${fullDate(range.from)} to ${fullDate(range.to)}`, days, spent, received, left: Math.round((received - spent) * 100) / 100, perDay: Math.round(spent / days), count: out.length,
    before: beforeSum === null ? null : { spent: beforeSum, diff, text: beforeText },
    categories, methods, months, flow, singleMonth, trend, step, weekdays, budget, groups, top: [...out].sort((a, b) => b.amount - a.amount).filter((e, i, l) => l.findIndex((x) => x.title === e.title) === i).slice(0, 8), entries: list,
    calendar: months.slice(-24).map((m) => calendarMonth(entries.filter((e) => inRange(e.date, range)), m.key, now)),
  };
}
export type Report = ReturnType<typeof buildReport>;

const cell = (v: string | number) => { const s = String(v); return `"${(/^[=+\-@\t\r]/.test(s) && typeof v === 'string' ? `'${s}` : s).replaceAll('"', '""')}"`; };
export const reportCsv = (r: Report) => `\ufeff${[['Date', 'Name', 'Type', 'Category', 'Amount', 'Paid with', 'Group'], ...r.entries.map((e) => [e.date, e.title, e.kind === 'income' ? 'Received' : 'Spent', e.category, e.amount, e.method, e.group ?? ''])].map((row) => row.map(cell).join(',')).join('\r\n')}`;
