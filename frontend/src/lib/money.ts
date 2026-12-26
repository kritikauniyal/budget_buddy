import type { Group, ID, SplitMethod } from './types';

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });

export const money = (n: number) => inr.format(Math.round(n * 100) / 100).replace(/\.(\d)$/, '.$10');

export function parseAmount(text: string): number | null {
  const clean = text.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  const n = Number(clean);
  return n > 0 && n < 1e9 ? n : null;
}

export const cleanAmount = (text: string) => text.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').replace(/(\.\d{2}).+/, '$1');

export const amountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

export type SplitResult = { ok: true; shares: Record<ID, number> } | { ok: false; message: string };

export function splitBill(amount: number, method: SplitMethod, people: ID[], values: Record<ID, number> = {}): SplitResult {
  if (!people.length) return { ok: false, message: 'Pick at least one person to split with.' };
  const total = Math.round(amount * 100);
  const weights = people.map((id) => (method === 'equal' ? 1 : values[id] || 0));
  const sum = weights.reduce((a, b) => a + b, 0);
  if (method === 'percent' && Math.abs(sum - 100) > 0.01) return { ok: false, message: `These add up to ${+sum.toFixed(2)}%. They need to reach 100%.` };
  if (method === 'exact' && Math.round(sum * 100) !== total) return { ok: false, message: `These add up to ${money(sum)}. The bill is ${money(amount)}.` };
  if (sum <= 0) return { ok: false, message: 'Give at least one person a share.' };
  const raw = weights.map((w) => (total * w) / sum);
  const paise = raw.map(Math.floor);
  let rest = total - paise.reduce((a, b) => a + b, 0);
  raw.map((r, i) => ({ i, f: r - paise[i] })).sort((a, b) => b.f - a.f).forEach(({ i }) => { if (rest > 0) { paise[i] += 1; rest -= 1; } });
  return { ok: true, shares: Object.fromEntries(people.map((id, i) => [id, paise[i] / 100])) };
}

export function balances(group: Group): Record<ID, number> {
  const net: Record<ID, number> = Object.fromEntries(group.members.map((m) => [m.id, 0]));
  for (const b of group.bills) {
    if (b.amount === null || (b.status && b.status !== 'confirmed')) continue;
    net[b.paidBy] = (net[b.paidBy] ?? 0) + b.amount;
    for (const [id, v] of Object.entries(b.shares)) net[id] = (net[id] ?? 0) - v;
  }
  for (const p of group.payments) {
    if (p.status && p.status !== 'confirmed') continue;
    net[p.from] += p.amount;
    net[p.to] -= p.amount;
  }
  return Object.fromEntries(Object.entries(net).map(([id, v]) => [id, Math.round(v * 100) / 100]));
}

export interface Debt { from: ID; to: ID; amount: number }

export function whoPaysWhom(group: Group): Debt[] {
  const list = Object.entries(balances(group)).map(([id, v]) => ({ id, v: Math.round(v * 100) }));
  const owe = list.filter((x) => x.v < 0).sort((a, b) => a.v - b.v);
  const get = list.filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const out: Debt[] = [];
  let i = 0;
  let j = 0;
  while (i < owe.length && j < get.length) {
    const pay = Math.min(-owe[i].v, get[j].v);
    out.push({ from: owe[i].id, to: get[j].id, amount: pay / 100 });
    owe[i].v += pay;
    get[j].v -= pay;
    if (owe[i].v === 0) i += 1;
    if (get[j].v === 0) j += 1;
  }
  return out;
}

export type LimitTone = 'ok' | 'close' | 'over';
export function limitStatus(used: number, limit: number): { tone: LimitTone; percent: number; text: string } {
  const percent = limit > 0 ? (used / limit) * 100 : 0;
  if (used > limit) return { tone: 'over', percent, text: `${money(used - limit)} over` };
  if (used === limit) return { tone: 'close', percent, text: 'Nothing left' };
  return { tone: percent >= 80 ? 'close' : 'ok', percent, text: `${money(limit - used)} left` };
}

export function compact(n: number): string {
  const v = Math.abs(n);
  const f = (x: number, unit: string) => `${Number(x.toFixed(x < 10 ? 1 : 0))}${unit}`;
  if (v >= 999.5e4) return f(v / 1e7, 'Cr');
  if (v >= 99950) return f(v / 1e5, 'L');
  if (v >= 1000) return f(v / 1000, 'k');
  return String(Math.round(v));
}

export const percent = (share: number) => (share > 0 && share < 0.005 ? '<1%' : `${Math.round(share * 100)}%`);
