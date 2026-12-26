import { expect, it } from 'vitest';
import { mergeCategories, mergeLimits, newCategoryName } from '../src/lib/legacy';

it('renames old categories and leaves the rest alone', () => {
  expect(newCategoryName('Transportation')).toBe('Transport');
  expect(newCategoryName('Food')).toBe('Food');
  expect(newCategoryName('Freelancing', 'income')).toBe('Freelance');
});

it('merges duplicates but keeps income and expense apart', () => {
  const names = mergeCategories([
    { name: 'Food', kind: 'expense' }, { name: 'Food', kind: 'expense' }, { name: 'Grocery', kind: 'expense' },
    { name: 'Groceries', kind: 'expense' }, { name: 'Other', kind: 'expense' }, { name: 'Other', kind: 'income' },
  ]).map((c) => `${c.kind} ${c.name}`);
  expect(names).toEqual(['expense Food', 'expense Groceries', 'expense Other', 'income Other']);
});

it('adds up limits that become one category', () => {
  expect(mergeLimits({ Grocery: 1000, Groceries: 2000, Food: 500 })).toEqual({ Groceries: 3000, Food: 500 });
});
