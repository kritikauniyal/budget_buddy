export type ID = string;
export type Kind = 'expense' | 'income';
export type SplitMethod = 'equal' | 'percent' | 'exact' | 'parts';
export type PaymentMethod = 'UPI' | 'Cash' | 'Bank Transfer' | 'Debit Card' | 'Credit Card' | 'Other';

export interface Transaction {
  id: ID; kind: Kind; title: string; amount: number; category: string; date: string;
  method?: PaymentMethod; note?: string; receiptName?: string;
}
export interface Member { id: ID; name: string; role: 'admin' | 'member' | 'guest'; joined: string }
export interface GroupBill {
  id: ID; title: string; amount: number | null; paidBy: ID; shares: Record<ID, number>; split: SplitMethod;
  category: string; date: string; method: PaymentMethod; note?: string;
}
export interface Payment { id: ID; from: ID; to: ID; amount: number; date: string; method: PaymentMethod; note?: string }
export interface Group { id: ID; name: string; type: string; members: Member[]; bills: GroupBill[]; payments: Payment[] }
export interface Budget { total: number; limits: Record<string, number>; from?: string; to?: string }
export interface Goal { id: ID; name: string; target: number; saved: number; by?: string; note?: string }
export interface RegularBill {
  id: ID; name: string; amount: number; category: string; method: PaymentMethod;
  repeats: 'daily' | 'weekly' | 'monthly' | 'yearly'; nextDue: string; ends?: string; active: boolean; groupId?: ID;
}
export interface Notice { id: ID; title: string; body: string; date: string; read: boolean; needsAction: boolean; route: string }
export interface AlertPrefs { spending: boolean; bills: boolean; groups: boolean }
export interface Profile { id: ID; name: string; email: string; phone: string; currency: string; language: string }
export interface Category { name: string; kind: Kind; color?: string; custom?: boolean }
export interface Data {
  profile: Profile; transactions: Transaction[]; groups: Group[]; budget: Budget; goals: Goal[];
  regularBills: RegularBill[]; notices: Notice[]; alerts: AlertPrefs; categories: Category[];
}
