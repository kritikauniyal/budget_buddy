export type ID = string;
export type Kind = 'expense' | 'income';
export type SplitMethod = 'equal' | 'percent' | 'exact' | 'parts';
export type PaymentMethod = 'UPI' | 'Cash' | 'Bank Transfer' | 'Debit Card' | 'Credit Card' | 'Other';

export interface Transaction {
  id: ID;
  kind: Kind;
  title: string;
  amount: number;
  category: string;
  date: string;
  method?: PaymentMethod;
  note?: string;
  receiptName?: string;
  receiptUrl?: string;
}

export interface Member {
  id: ID;
  name: string;
  role: 'admin' | 'member' | 'guest';
  joined: string;
}

export interface GroupBill {
  id: ID;
  title: string;
  amount: number | null;
  paidBy: ID;
  shares: Record<ID, number>;
  split: SplitMethod;
  category: string;
  date: string;
  method: PaymentMethod;
  note?: string;
  receiptUrl?: string;
  wasPending?: boolean;
  participantIds?: ID[];
  status?: 'confirmed' | 'pending_amount' | 'pending_approval' | 'rejected' | 'cancelled';
  reportedAt?: string;
  confirmedBy?: ID;
  confirmedAt?: string;
  canConfirm?: boolean;
  canCancel?: boolean;
  approvalsCount?: number;
  requiredApprovals?: number;
  myApproval?: 'approved' | 'rejected' | null;
  canApprove?: boolean;
  approvers?: Array<{ user_id: number; user_name: string; decision: string; note?: string }>;
}

export interface Payment {
  id: ID;
  from: ID;
  to: ID;
  amount: number;
  date: string;
  method: PaymentMethod;
  note?: string;
  receiptUrl?: string;
  status?: 'confirmed' | 'recorded' | 'cancelled';
  settlementType?: 'full' | 'partial';
  remainingAfter?: number | null;
  canConfirm?: boolean;
  canCancel?: boolean;
}

export interface Group {
  id: ID;
  name: string;
  type: string;
  description?: string;
  requiredApprovals?: number;
  defaultSplit?: SplitMethod;
  defaultMethod?: PaymentMethod;
  members: Member[];
  bills: GroupBill[];
  payments: Payment[];
}

export interface CategoryBudgetDetail {
  category_id: number;
  category_name: string;
  budgeted_amount: number;
  spent_amount: number;
  remaining_amount: number;
  percentage_used: number;
  status: string;
}

export interface Budget {
  id?: number;
  total: number;
  limits: Record<string, number>;
  from?: string;
  to?: string;
  month?: number;
  year?: number;
  categoryDetails?: CategoryBudgetDetail[];
}

export interface Goal {
  id: ID;
  name: string;
  target: number;
  saved: number;
  by?: string;
  note?: string;
  status?: 'active' | 'overdue' | 'completed';
}

export interface RegularBill {
  id: ID;
  name: string;
  amount: number;
  category: string;
  method: PaymentMethod;
  repeats: 'daily' | 'weekly' | 'monthly' | 'yearly';
  nextDue: string;
  ends?: string;
  active: boolean;
  status?: 'active' | 'paused' | 'cancelled';
  groupId?: ID;
  note?: string;
  lastExecutedDate?: string;
}

export interface Notice {
  id: ID;
  title: string;
  body: string;
  date: string;
  read: boolean;
  needsAction: boolean;
  route: string;
  type?: string;
  actionUrl?: string;
}

export interface AlertPrefs {
  spending: boolean;
  bills: boolean;
  groups: boolean;
}

export interface Profile {
  id: ID;
  name: string;
  email: string;
  phone: string;
  currency: string;
  language: string;
}

export interface Category {
  name: string;
  kind: Kind;
  color?: string;
  custom?: boolean;
}

export interface Data {
  profile: Profile;
  transactions: Transaction[];
  groups: Group[];
  budget: Budget;
  goals: Goal[];
  regularBills: RegularBill[];
  notices: Notice[];
  alerts: AlertPrefs;
  categories: Category[];
}
