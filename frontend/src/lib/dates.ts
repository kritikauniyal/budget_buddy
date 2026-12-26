export type Period = 'today' | 'week' | 'month' | 'last' | 'quarter' | 'year' | 'lastyear' | 'all' | 'custom';
export interface Range { from: string; to: string }

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => iso(new Date());
export const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s: string, n: number) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };

const sep = (s: string) => s.replace('Sept', 'Sep');
const short = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const long = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function toYmd(s?: string | null): string | null {
  if (!s) return null;
  const trimmed = String(s).trim();
  const isoMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  if (isoMatch) return isoMatch[1];
  if (!/\b\d{4}\b/.test(trimmed)) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : iso(d);
}

export function niceDate(s: string, now = today()) {
  const ymdVal = toYmd(s);
  if (!ymdVal) return s || '';
  if (ymdVal === now) return 'Today';
  if (ymdVal === addDays(now, -1)) return 'Yesterday';
  if (ymdVal === addDays(now, 1)) return 'Tomorrow';
  const dt = parse(ymdVal);
  if (Number.isNaN(dt.getTime())) return s || '';
  return sep((ymdVal.slice(0, 4) === now.slice(0, 4) ? short : long).format(dt));
}

export function rangeFor(period: Period, custom: Range, now = today()): Range {
  const d = parse(now);
  const y = d.getFullYear();
  const m = d.getMonth();
  if (period === 'today') return { from: now, to: now };
  if (period === 'week') { const from = addDays(now, -((d.getDay() + 6) % 7)); return { from, to: addDays(from, 6) }; }
  if (period === 'last') return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
  if (period === 'year') return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (period === 'quarter') return { from: iso(new Date(y, m - 2, 1)), to: iso(new Date(y, m + 1, 0)) };
  if (period === 'lastyear') return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  if (period === 'all') return { from: '0000-01-01', to: '9999-12-31' };
  if (period === 'custom') return custom;
  return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
}
export const inRange = (s: string, r: Range) => s >= r.from && s <= r.to;
export const daysLeftInMonth = (now = today()) => { const d = parse(now); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1; };
export const monthName = (now = today()) => new Intl.DateTimeFormat('en-IN', { month: 'long' }).format(parse(now));
export const dayCount = (r: Range) => Math.round((Date.UTC(...ymd(r.to)) - Date.UTC(...ymd(r.from))) / 864e5) + 1;
const ymd = (s: string): [number, number, number] => { const [y, m, d] = s.split('-').map(Number); return [y, m - 1, d]; };
export const fullDate = (s: string) => sep(long.format(parse(s)));
export const monthKey = (s: string) => s.slice(0, 7);
export const shiftMonth = (key: string, n: number) => { const [y, m] = key.split('-').map(Number); return monthKey(iso(new Date(y, m - 1 + n, 1))); };
export const monthRange = (key: string): Range => { const [y, m] = key.split('-').map(Number); return { from: `${key}-01`, to: iso(new Date(y, m, 0)) }; };
const monthLong = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' });
const monthShort = new Intl.DateTimeFormat('en-IN', { month: 'short' });
export const monthTitle = (key: string) => monthLong.format(parse(`${key}-01`));
export const monthAbbr = (key: string) => monthShort.format(parse(`${key}-01`)).replace('Sept', 'Sep');
