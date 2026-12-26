import { describe, expect, it } from 'vitest';
import tokens from '../tokens/tokens.json';
import { daysLeftInMonth, niceDate, rangeFor } from '../src/lib/dates';
import { balances, cleanAmount, limitStatus, money, parseAmount, splitBill, whoPaysWhom } from '../src/lib/money';
import type { Group } from '../src/lib/types';

const m = (id: string) => ({ id, name: id, role: 'member' as const, joined: '2026-01-01' });
const bill = (paidBy: string, amount: number | null, shares: Record<string, number>) => ({ id: paidBy + amount, title: 'x', amount, paidBy, shares, split: 'equal' as const, category: 'Other', date: '2026-01-01', method: 'UPI' as const });
const group = (bills: Group['bills'], payments: Group['payments'] = []): Group => ({ id: 'g', name: 'g', type: 'Friends', members: ['a', 'b', 'c'].map(m), bills, payments });

describe('amounts', () => {
  it('reads and formats rupees', () => {
    expect(parseAmount('₹1,250.50')).toBe(1250.5);
    expect(parseAmount('0')).toBeNull();
    expect(parseAmount('12.345')).toBeNull();
    expect(cleanAmount('1a2.3.456')).toBe('12.34');
    expect(money(150000)).toBe('₹1,50,000');
    expect(money(33.3)).toBe('₹33.30');
  });
});

describe('splitting', () => {
  it('never loses a paisa', () => {
    const r = splitBill(100, 'equal', ['a', 'b', 'c']);
    expect(r).toEqual({ ok: true, shares: { a: 33.34, b: 33.33, c: 33.33 } });
  });
  it('checks percent and exact totals', () => {
    expect(splitBill(100, 'percent', ['a', 'b'], { a: 50, b: 40 })).toMatchObject({ ok: false, message: 'These add up to 90%. They need to reach 100%.' });
    expect(splitBill(100, 'exact', ['a', 'b'], { a: 50, b: 40 }).ok).toBe(false);
    expect(splitBill(90, 'parts', ['a', 'b'], { a: 2, b: 1 })).toEqual({ ok: true, shares: { a: 60, b: 30 } });
    expect(splitBill(90, 'equal', []).ok).toBe(false);
  });
});

describe('group balances', () => {
  it('finds the fewest payments and ignores bills without an amount', () => {
    const g = group([bill('a', 90, { a: 30, b: 30, c: 30 }), bill('b', null, {})]);
    expect(balances(g)).toEqual({ a: 60, b: -30, c: -30 });
    expect(whoPaysWhom(g)).toEqual([{ from: 'b', to: 'a', amount: 30 }, { from: 'c', to: 'a', amount: 30 }]);
  });
  it('clears after payment', () => {
    const g = group([bill('a', 60, { a: 30, b: 30 })], [{ id: 'p', from: 'b', to: 'a', amount: 30, date: '2026-01-02', method: 'UPI' }]);
    expect(whoPaysWhom(g)).toEqual([]);
  });
});

describe('limits and dates', () => {
  it('labels limits', () => {
    expect(limitStatus(80, 100).tone).toBe('close');
    expect(limitStatus(100, 100).text).toBe('Nothing left');
    expect(limitStatus(120, 100)).toMatchObject({ tone: 'over', text: '₹20 over' });
  });
  it('works out periods', () => {
    expect(rangeFor('last', { from: '', to: '' }, '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(rangeFor('week', { from: '', to: '' }, '2026-12-27')).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    expect(niceDate('2026-12-22', '2026-12-23')).toBe('Yesterday');
    expect(daysLeftInMonth('2026-12-23')).toBe(9);
  });
});

const lum = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const c = tokens.color;
type Key = keyof typeof c;
const text: [Key, Key][] = [['ink', 'bg'], ['ink', 'surface'], ['ink', 'surface-hover'], ['ink', 'sunk'], ['ink', 'sunk-hover'], ['ink', 'seg-on'], ['muted', 'bg'], ['muted', 'surface'], ['muted', 'surface-hover'], ['muted', 'seg'], ['muted', 'sunk'], ['muted', 'danger-soft'], ['muted', 'good-soft'], ['on-primary', 'primary'], ['on-primary', 'primary-hover'], ['on-primary', 'primary-active'], ['accent', 'bg'], ['accent', 'surface'], ['accent', 'accent-soft'], ['good', 'surface'], ['good', 'bg'], ['good', 'good-soft'], ['danger', 'bg'], ['danger', 'surface'], ['danger', 'danger-soft'], ['on-danger', 'danger'], ['on-danger', 'danger-hover'], ['warn', 'surface'], ['warn', 'warn-soft'], ['on-hero', 'hero'], ['on-hero-muted', 'hero'], ['bg', 'ink'], ['on-heat-low', 'heat-1'], ['on-heat-low', 'heat-2'], ['on-heat-high', 'heat-3'], ['on-heat-high', 'heat-4']];
describe.each(['light', 'dark'] as const)('contrast, %s', (mode) => {
  it.each(text)('%s on %s is at least 4.5', (a, b) => expect(contrast(c[a][mode], c[b][mode])).toBeGreaterThanOrEqual(4.5));
  it.each([['chart-spent', 'surface'], ['chart-received', 'surface'], ['field', 'bg'], ['field', 'surface'], ['focus', 'bg'], ['focus', 'surface']] as [Key, Key][])('%s on %s is at least 3', (a, b) => expect(contrast(c[a][mode], c[b][mode])).toBeGreaterThanOrEqual(3));
});
