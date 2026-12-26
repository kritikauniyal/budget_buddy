import type { Category } from './types';

const EXPENSE: Record<string, string> = { Grocery: 'Groceries', Transportation: 'Transport', Entertainment: 'Fun', Medical: 'Health' };
const INCOME: Record<string, string> = { Freelancing: 'Freelance', 'Gift / Allowance': 'Gift', 'Other Income': 'Other' };

export const newCategoryName = (name: string, kind: Category['kind'] = 'expense') => (kind === 'expense' ? EXPENSE : INCOME)[name.trim()] ?? name.trim();

export function mergeCategories(list: Category[]): Category[] {
  const seen = new Map<string, Category>();
  for (const c of list) {
    const name = newCategoryName(c.name, c.kind);
    const key = `${c.kind}:${name.toLowerCase()}`;
    if (!seen.has(key)) seen.set(key, { ...c, name });
  }
  return [...seen.values()];
}

export function mergeLimits(limits: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [name, value] of Object.entries(limits)) {
    const key = newCategoryName(name);
    out[key] = (out[key] ?? 0) + value;
  }
  return out;
}
