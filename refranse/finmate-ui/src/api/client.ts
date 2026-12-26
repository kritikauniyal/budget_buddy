import type { AlertPrefs, Budget, Category, Data, Goal, Group, GroupBill, ID, Payment, Profile, RegularBill, Transaction } from '../lib/types';
import type { Range } from '../lib/dates';

export type Draft<T> = Omit<T, 'id'> & { id?: ID };

export interface FinmateApi {
  signIn(email: string, password: string): Promise<void>;
  signUp(input: { name: string; email: string; password: string; phone?: string }): Promise<void>;
  sendResetCode(email: string): Promise<void>;
  restoreGuest(code: string, phone?: string): Promise<void>;
  signInWithGoogle(): Promise<void>;
  signOut(): Promise<void>;
  load(): Promise<Data>;
  saveTransaction(t: Draft<Transaction>): Promise<Transaction>;
  deleteTransaction(id: ID): Promise<void>;
  createGroup(input: { name: string; type: string; friends: string[] }): Promise<Group>;
  renameGroup(id: ID, name: string): Promise<void>;
  deleteGroup(id: ID): Promise<void>;
  createInviteLink(groupId: ID): Promise<string>;
  saveGroupBill(groupId: ID, b: Draft<GroupBill>): Promise<GroupBill>;
  deleteGroupBill(groupId: ID, id: ID): Promise<void>;
  savePayment(groupId: ID, p: Draft<Payment>): Promise<Payment>;
  saveBudget(b: Budget): Promise<void>;
  saveGoal(g: Draft<Goal>): Promise<Goal>;
  deleteGoal(id: ID): Promise<void>;
  saveRegularBill(b: Draft<RegularBill>): Promise<RegularBill>;
  deleteRegularBill(id: ID): Promise<void>;
  saveCategory(c: Category): Promise<void>;
  deleteCategory(name: string): Promise<void>;
  saveAlerts(a: AlertPrefs): Promise<void>;
  markNoticesRead(): Promise<void>;
  saveProfile(p: Profile): Promise<void>;
  changePassword(current: string, next: string): Promise<void>;
  signOutOtherDevices(): Promise<void>;
  sendSupportMessage(text: string): Promise<void>;
  exportExcel(range: Range): Promise<Blob>;
}
