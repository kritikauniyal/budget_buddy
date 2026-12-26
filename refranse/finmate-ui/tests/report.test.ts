import { reportHtml } from '../src/pdf/reportHtml';
import { describe, expect, it } from 'vitest';
import { rangeFor, type Period } from '../src/lib/dates';
import { compact } from '../src/lib/money';
import { beforeRange, buildReport, calendarMonth, entriesOf, reportCsv } from '../src/lib/report';
import type { Data } from '../src/lib/types';

const none = { from: '', to: '' };
const now = '2026-12-23';
const t = (date: string, amount: number, category = 'Food', kind: 'expense' | 'income' = 'expense', title = 'x') => ({ id: date + amount + title, date, amount, category, kind, title, method: 'UPI' as const });
const data = {
  transactions: [t('2026-12-05', 300), t('2026-12-20', 100, 'Rent'), t('2026-12-01', 1000, 'Salary', 'income'), t('2026-11-05', 200), t('2026-11-30', 900), t('2025-12-10', 50), t('2025-03-01', 70)],
  groups: [{ id: 'g', name: 'trip', type: 'Trip', members: [{ id: 'me', name: 'me', role: 'admin', joined: now }, { id: 'b', name: 'b', role: 'guest', joined: now }], payments: [], bills: [{ id: 'b1', title: 'cab', amount: 80, paidBy: 'b', shares: { me: 40, b: 40 }, split: 'equal', category: 'Transport', date: '2026-12-10', method: 'Cash' }] }],
  budget: { total: 1000, limits: { Food: 250 } }, categories: [], goals: [], regularBills: [], notices: [], alerts: { spending: true, bills: true, groups: true }, profile: { id: 'me', name: 'me', email: '', phone: '', currency: 'INR', language: 'English' },
} as unknown as Data;

describe('date choices', () => {
  it.each<[Period, string, string]>([['month', '2026-12-01', '2026-12-31'], ['last', '2026-11-01', '2026-11-30'], ['quarter', '2026-10-01', '2026-12-31'], ['year', '2026-01-01', '2026-12-31'], ['lastyear', '2025-01-01', '2025-12-31']])('%s', (p, from, to) => expect(rangeFor(p, none, now)).toEqual({ from, to }));
  it('crosses the new year', () => expect(rangeFor('quarter', none, '2026-01-15').from).toBe('2025-11-01'));
  it('compares fairly', () => {
    expect(beforeRange('month', { from: '2026-12-01', to: now })).toEqual({ from: '2026-11-01', to: '2026-11-23' });
    expect(beforeRange('last', { from: '2026-02-01', to: '2026-02-28' })).toEqual({ from: '2026-01-01', to: '2026-01-31' });
    expect(beforeRange('month', { from: '2026-03-01', to: '2026-03-30' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(beforeRange('custom', { from: '2026-12-11', to: '2026-12-20' })).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });
});

describe('report', () => {
  it('adds up this month with your group part', () => {
    const r = buildReport(data, 'month', none, 'all', now);
    expect([r.spent, r.received, r.left, r.days, r.count]).toEqual([440, 1000, 560, 23, 3]);
    expect(r.before).toMatchObject({ spent: 200, diff: 240 });
    expect(r.categories.reduce((n, c) => n + c.amount, 0)).toBe(r.spent);
    expect(r.trend.reduce((n, c) => n + c.amount, 0)).toBe(r.spent);
    expect(r.budget).toMatchObject({ spent: 400 });
    expect(r.budget?.limits[0]).toMatchObject({ name: 'Food', tone: 'over' });
  });
  it('covers all time, months without spending included', () => {
    const r = buildReport(data, 'all', none, 'all', now);
    expect([r.range.from, r.months.length, r.before]).toEqual(['2025-03-01', 22, null]);
    expect(r.months.reduce((n, m) => n + m.spent, 0)).toBe(r.spent);
    expect(r.calendar.length).toBe(22);
  });
  it('keeps weekly totals complete', () => { const r = buildReport(data, 'quarter', none, 'mine', now); expect(r.step).toBe('week'); expect(r.trend.reduce((n, c) => n + c.amount, 0)).toBe(r.spent); });
  it('separates mine and groups', () => { const g = buildReport(data, 'month', none, 'group:g', now); expect([g.who, g.spent, g.groups[0].part, g.liability.owe, g.liability.get]).toEqual(['trip report', 80, 40, 40, 0]); expect(g.groups[0].members).toMatchObject([{ name: 'You', paid: 0, part: 40, net: -40 }, { name: 'b', paid: 80, part: 40, net: 40 }]); expect(buildReport(data, 'month', none, 'mine', now).spent).toBe(400); });
  it('explains itself', () => { const r = buildReport(data, 'month', none, 'all', now); expect(r.who).toBe('Master report'); expect(r.short).toEqual(['You spent ₹440, ₹240 more than the same days last month.', 'The biggest part was Food: ₹300, or 68% of it.', 'You received ₹1,000, so ₹560 was left over.', 'You owe ₹40.', 'You have ₹600 left from your ₹1,000 budget.']); expect(r.parts.map((p) => [p.name, p.amount])).toEqual([['Personal', 400], ['trip', 40]]); });
  it('builds a calendar', () => {
    const c = calendarMonth(entriesOf(data, 'mine'), '2026-12', now);
    expect([c.offset, c.days.length, c.spent, c.busiest?.date, c.quietDays, c.days[25].future]).toEqual([1, 31, 400, '2026-12-05', 21, true]);
  });
  it('makes a safe web page', () => {
    const d = { ...data, transactions: [t('2026-12-05', 5, 'Food', 'expense', '<img src=x onerror=alert(1)>')] };
    const page = reportHtml(buildReport(d, 'month', none, 'mine', now), '"><script>x');
    expect(page).not.toContain('<img');
    expect(page.match(/<script>/g)).toHaveLength(1);
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(page).toContain("default-src 'none'");
    expect(page).not.toMatch(/undefined|NaN|\u2014|https?:/);
  });
  it('makes a web page for every kind of report', () => { for (const p of ['month', 'quarter', 'all', 'lastyear'] as const) for (const s of ['all', 'mine', 'group:g'] as const) expect(reportHtml(buildReport(data, p, none, s, now), 'a')).not.toMatch(/undefined|NaN|Infinity/); });
  it('makes safe CSV', () => { const d = { ...data, transactions: [t('2026-12-05', 5, 'Food', 'expense', '=1+1"')] }; expect(reportCsv(buildReport(d, 'month', none, 'mine', now))).toContain(`"'=1+1"""`); });
  it('shortens amounts', () => expect([640, 1460, 9000, 48500, 120000, 99960].map(compact)).toEqual(['640', '1.5k', '9k', '49k', '1.2L', '1L']));
});
