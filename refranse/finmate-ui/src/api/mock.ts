import { addDays, today } from '../lib/dates';
import { CATEGORY_STYLE, INCOME_SOURCES } from '../lib/categories';
import type { Data, GroupBill, Transaction } from '../lib/types';
import type { FinmateApi } from './client';

let n = 100;
const id = () => String((n += 1));

function pastMonths(now: string, count: number): Transaction[] {
  let seed = 7;
  const rand = (a: number, b: number) => { seed = (seed * 16807) % 2147483647; return a + (seed % (b - a + 1)); };
  const out: Transaction[] = [];
  const [y, m] = now.split('-').map(Number);
  for (let back = 1; back <= count; back += 1) {
    const first = new Date(y, m - 1 - back, 1);
    const key = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`;
    const add = (day: number, title: string, category: string, amount: number, method: Transaction['method'] = 'UPI') => out.push({ id: id(), kind: 'expense', title, category, amount, method, date: `${key}-${String(day).padStart(2, '0')}` });
    const got = (day: number, title: string, category: string, amount: number) => out.push({ id: id(), kind: 'income', title, category, amount, date: `${key}-${String(day).padStart(2, '0')}` });
    const old = first.getFullYear() < y;
    got(1, 'Monthly salary', 'Salary', old ? 38000 : 42000);
    if (rand(0, 2) === 0) got(rand(10, 20), 'Design project', 'Freelance', rand(30, 90) * 100);
    add(5, 'Room rent', 'Rent', old ? 8500 : 9000, 'Bank Transfer');
    add(7, 'Broadband', 'Internet', 799);
    add(rand(18, 22), 'Electricity bill', 'Electricity', rand(80, 190) * 10);
    add(rand(8, 12), 'Monthly groceries', 'Groceries', rand(170, 260) * 10);
    for (let i = 0; i < 3; i += 1) add(rand(2, 28), ['Vegetables and milk', 'Fruit', 'Snacks'][i], 'Groceries', rand(15, 70) * 10);
    for (let i = 0; i < 4; i += 1) add(rand(1, 28), ['Lunch thali', 'Dinner out', 'Chai and samosa', 'Biryani'][i], 'Food', rand(8, 60) * 10, i % 2 ? 'Credit Card' : 'UPI');
    for (let i = 0; i < 3; i += 1) add(rand(1, 28), ['Auto to office', 'Metro card', 'Cab home'][i], 'Transport', rand(8, 40) * 10, i ? 'UPI' : 'Cash');
    if (rand(0, 3)) add(rand(3, 27), ['Shoes', 'Shirt', 'Headphones'][rand(0, 2)], 'Shopping', rand(6, 32) * 100, 'Credit Card');
    if (rand(0, 2)) add(rand(3, 27), 'Movie tickets', 'Fun', rand(3, 9) * 100, 'Debit Card');
    if (rand(0, 3) === 0) add(rand(3, 27), 'Medicines', 'Health', rand(15, 60) * 10, 'Cash');
    if (first.getMonth() === 4 || first.getMonth() === 9) add(15, 'Train and hotel', 'Travel', rand(50, 80) * 100, 'Credit Card');
  }
  return out;
}

export function sampleData(): Data {
  const now = today();
  const day = Number(now.slice(8));
  const on = (d: number) => `${now.slice(0, 8)}${String(Math.min(d, day)).padStart(2, '0')}`;
  const x = (date: string, title: string, category: string, amount: number, method: Transaction['method'] = 'UPI'): Transaction => ({ id: id(), kind: 'expense', title, category, amount, method, date });
  const i = (date: string, title: string, category: string, amount: number): Transaction => ({ id: id(), kind: 'income', title, category, amount, date });
  const shared = (bid: string, title: string, category: string, amount: number, paidBy: string, ago: number): GroupBill => ({ id: bid, title, category, amount, paidBy, date: addDays(now, ago), method: 'UPI', split: 'equal', shares: { me: amount / 3, asha: amount / 3, ravi: amount / 3 } });
  return {
    profile: { id: 'me', name: 'kittu', email: 'you@example.com', phone: '', currency: 'INR', language: 'English' },
    transactions: [
      x(now, 'Vegetables and milk', 'Groceries', 640), x(now, 'Auto to office', 'Transport', 120, 'Cash'), x(addDays(now, -1), 'Lunch thali', 'Food', 180),
      x(addDays(now, -2), 'Electricity bill', 'Electricity', 1460), x(addDays(now, -3), 'Dinner with team', 'Food', 860, 'Credit Card'), x(addDays(now, -4), 'Bowling', 'Fun', 350, 'Debit Card'),
      x(addDays(now, -5), 'Winter jacket', 'Shopping', 2499, 'Credit Card'), x(addDays(now, -6), 'Chai and samosa', 'Food', 90, 'Cash'), x(on(15), 'Medicines', 'Health', 260, 'Cash'),
      i(on(12), 'Logo project', 'Freelance', 6500), x(on(10), 'Monthly groceries', 'Groceries', 2150), x(on(7), 'Broadband', 'Internet', 799),
      x(on(5), 'Room rent', 'Rent', 9000, 'Bank Transfer'), i(on(1), 'Monthly salary', 'Salary', 42000),
      ...pastMonths(now, 11 + Number(now.slice(5, 7))),
    ],
    groups: [{
      id: 'g1', name: 'yariyaan', type: 'Friends',
      members: [{ id: 'me', name: 'kittu', role: 'admin', joined: '2026-11-16' }, { id: 'chhotu', name: 'chhotu', role: 'guest', joined: '2026-12-21' }],
      bills: [{ id: 'b1', title: 'movies', amount: 1700, paidBy: 'chhotu', shares: { me: 850, chhotu: 850 }, split: 'equal', category: 'Other', date: addDays(now, -5), method: 'UPI' }],
      payments: [],
    }, {
      id: 'g2', name: 'Flat 402', type: 'Roommates',
      members: [{ id: 'me', name: 'kittu', role: 'admin', joined: addDays(now, -200) }, { id: 'asha', name: 'Asha', role: 'member', joined: addDays(now, -200) }, { id: 'ravi', name: 'Ravi', role: 'member', joined: addDays(now, -190) }],
      bills: [
        shared('f1', 'Water cans', 'Water', 360, 'asha', -8), shared('f2', 'Cook salary', 'Food', 4500, 'me', -14), shared('f3', 'Gas cylinder', 'Bills', 1080, 'ravi', -20),
        shared('f4', 'Cook salary', 'Food', 4500, 'asha', -44), shared('f5', 'Cleaning', 'Bills', 1500, 'me', -50), shared('f6', 'Cook salary', 'Food', 4500, 'ravi', -75), shared('f7', 'Kitchen things', 'Shopping', 2100, 'me', -96),
      ],
      payments: [],
    }],
    budget: { total: 24000, limits: { Rent: 9000, Groceries: 3000, Food: 3000, Shopping: 2000, Electricity: 1800 } },
    goals: [{ id: 's1', name: 'Emergency fund', target: 50000, saved: 32000, by: addDays(now, 189) }, { id: 's2', name: 'Goa trip', target: 18000, saved: 4500, by: addDays(now, 53) }],
    regularBills: [
      { id: 'r1', name: 'Room rent', amount: 9000, category: 'Rent', method: 'Bank Transfer', repeats: 'monthly', nextDue: addDays(now, 13), active: true },
      { id: 'r2', name: 'Broadband', amount: 799, category: 'Internet', method: 'UPI', repeats: 'monthly', nextDue: addDays(now, 15), active: true },
    ],
    notices: [
      { id: 'n1', title: 'You owe chhotu ₹850', body: 'For movies, in yariyaan', date: addDays(now, -5), read: false, needsAction: true, route: 'group/g1' },
      { id: 'n2', title: 'Shopping went over its limit', body: '₹499 more than your ₹2,000 limit', date: addDays(now, -5), read: false, needsAction: false, route: 'plan/budget' },
      { id: 'n3', title: 'chhotu joined yariyaan', body: 'They used your invite link', date: addDays(now, -2), read: false, needsAction: false, route: 'group/g1' },
    ],
    alerts: { spending: true, bills: true, groups: true },
    categories: [...Object.keys(CATEGORY_STYLE).map((name) => ({ name, kind: 'expense' as const })), ...INCOME_SOURCES.map((name) => ({ name, kind: 'income' as const }))],
  };
}

export function createMockApi({ delay = 450, failing = false } = {}): FinmateApi {
  const data = sampleData();
  const reply = async <T,>(value: T): Promise<T> => {
    await new Promise((r) => setTimeout(r, delay));
    if (failing) throw new Error('offline');
    return structuredClone(value);
  };
  const withId = <T extends { id?: string }>(v: T) => ({ ...v, id: v.id ?? id() }) as T & { id: string };
  return {
    signIn: () => reply(undefined), signUp: () => reply(undefined), sendResetCode: () => reply(undefined), restoreGuest: () => reply(undefined),
    signInWithGoogle: () => reply(undefined), signOut: () => reply(undefined), load: () => reply(data),
    saveTransaction: (t) => reply(withId(t)), deleteTransaction: () => reply(undefined),
    createGroup: ({ name, type, friends }) => reply({ id: id(), name, type, bills: [], payments: [], members: [data.groups[0].members[0], ...friends.map((f) => ({ id: id(), name: f, role: 'guest' as const, joined: today() }))] }),
    renameGroup: () => reply(undefined), deleteGroup: () => reply(undefined), createInviteLink: () => reply('https://finmate.example/join/A1B2C3'),
    saveGroupBill: (_, b) => reply(withId(b)), deleteGroupBill: () => reply(undefined), savePayment: (_, p) => reply(withId(p)),
    saveBudget: () => reply(undefined), saveGoal: (g) => reply(withId(g)), deleteGoal: () => reply(undefined), saveRegularBill: (b) => reply(withId(b)), deleteRegularBill: () => reply(undefined), saveCategory: () => reply(undefined), deleteCategory: () => reply(undefined),
    saveAlerts: () => reply(undefined), markNoticesRead: () => reply(undefined), saveProfile: () => reply(undefined), changePassword: () => reply(undefined), signOutOtherDevices: () => reply(undefined), sendSupportMessage: () => reply(undefined),
    exportExcel: async () => { throw new Error('Connect your existing Excel export here.'); },
  };
}
