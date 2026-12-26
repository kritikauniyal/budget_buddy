import type {
  AlertPrefs,
  Budget,
  Category,
  Data,
  Goal,
  Group,
  GroupBill,
  ID,
  Payment,
  PaymentMethod,
  Profile,
  RegularBill,
  SplitMethod,
  Transaction,
} from '../lib/types';
import type { Range } from '../lib/dates';
import type { Scope } from '../lib/report';

export type Draft<T> = Omit<T, 'id'> & { id?: ID };

export interface AuthActionCallbacks {
  setAuthSession: (token: string | null, user: Record<string, unknown>) => void;
  setGuestSession: (user: Record<string, unknown>, recoveryCode?: string | null) => void;
  logout: () => Promise<void>;
  acceptInvite?: (token: string) => Promise<unknown>;
}

export interface GoogleConfig {
  enabled: boolean;
  client_id: string | null;
}

export interface UploadedReceipt {
  receipt_url: string;
  filename: string;
  original_filename: string;
}

export interface DuplicateMatch {
  id: number;
  title?: string;
  description?: string;
  amount: number;
  date?: string;
  category?: string;
}

export interface DuplicateCheckResult {
  has_duplicate: boolean;
  matches: DuplicateMatch[];
}

export interface EligibleFriend {
  id: number;
  full_name: string;
  email: string;
  phone?: string | null;
}

export interface GroupInvitation {
  id: number;
  token: string;
  invitee_name?: string | null;
  invitee_email?: string | null;
  invitee_phone?: string | null;
  status: string;
  created_at?: string | null;
  expires_at?: string | null;
  is_guest?: boolean;
}

export interface PendingReminder {
  id?: number;
  reminder_stage?: string;
  reminder_type?: string;
  hours_elapsed?: number;
  message?: string;
  recipient_name?: string;
  sent_at?: string;
  is_read?: boolean;
}

export interface GoalTransaction {
  id: number;
  tx_type?: 'deposit' | 'withdraw' | 'withdrawal' | string;
  transaction_type?: 'deposit' | 'withdrawal' | string;
  amount: number;
  note?: string | null;
  created_at?: string;
}

export interface RecurringExecution {
  id: number;
  recurring_id?: number;
  recurring_title?: string;
  title?: string;
  execution_date?: string;
  scheduled_date?: string;
  executed_at?: string;
  notes?: string | null;
  status?: string;
  amount?: number;
  expense_id?: number | null;
  group_expense_id?: number | null;
}

export interface FullAlertPrefs {
  pending_reminders: boolean;
  budget_alerts: boolean;
  savings_alerts: boolean;
  unusual_spending_alerts: boolean;
  recurring_alerts: boolean;
  group_updates: boolean;
  settlement_updates: boolean;
  push_enabled?: boolean;
  whatsapp_enabled?: boolean;
}

export interface NotificationChannelsInfo {
  in_app: { configured: boolean; enabled: boolean };
  firebase_push: { configured: boolean; enabled: boolean; device_count: number };
  whatsapp: { configured: boolean; enabled: boolean; has_phone: boolean };
}

export interface UnusualAlert {
  id: number;
  title?: string;
  category_name?: string;
  reason?: string;
  message?: string;
  comparison_period?: string;
  spending_difference?: number;
  created_at?: string;
}

export interface SessionInfo {
  id: number;
  device_info?: string;
  user_agent?: string;
  ip_address?: string;
  created_at?: string;
  last_active_at?: string;
  is_current?: boolean;
  is_active?: boolean;
}

export interface AccountActivity {
  id: number;
  action: string;
  summary?: string;
  actor_name?: string;
  category?: string;
  description?: string;
  details?: string;
  entity_type?: string;
  entity_id?: number | null;
  created_at?: string;
  ip_address?: string | null;
}

export interface GroupInboxItem {
  id: number;
  group_id: number;
  group_name?: string;
  title: string;
  amount?: number | null;
  category_name?: string;
  payment_method?: string;
  expense_date?: string;
  status: string;
  paid_by?: number;
  paid_by_name?: string;
  submitted_by?: number;
  submitted_by_name?: string;
  receipt_url?: string | null;
  description?: string | null;
  created_at?: string;
}

export interface BillValidationItem {
  user_id: number;
  user_name: string;
  status: 'validated' | 'flagged';
  reaction: string;
  note: string;
}

export interface GroupBillValidationSummary {
  group_expense_id: number;
  validated_count: number;
  flagged_count: number;
  my_validation: BillValidationItem | null;
  items: BillValidationItem[];
}

export interface RentPoolContribution {
  id: number;
  user_id: number;
  user_name: string;
  amount: number;
  payment_method: string;
  note: string;
  paid_at: string;
}

export interface RentPoolInfo {
  id: number;
  group_id: number;
  title: string;
  target_amount: number;
  total_collected: number;
  remaining_amount: number;
  progress_percent: number;
  due_day: number;
  due_date: string;
  days_until_due: number;
  month: number;
  year: number;
  contributions: RentPoolContribution[];
}

export interface WelfareGuardrail {
  enabled: boolean;
  reserve_amount: number;
  monthly_budget: number;
  spent_this_month: number;
  safe_remaining: number;
  status: 'healthy' | 'watch' | 'protected' | string;
}

export interface ActivationMilestones {
  completed: number;
  total: number;
  milestones: Array<{ id: string; label: string; done: boolean }>;
}

export interface SupportTicketItem {
  id: number;
  category: string;
  subject: string;
  message: string;
  entity_type?: string | null;
  entity_id?: number | null;
  group_id?: number | null;
  status: string;
  created_at: string;
}

export interface AdminIntegrationField {
  key: string;
  label: string;
  secret: boolean;
  placeholder?: string;
  has_value: boolean;
  masked_preview?: string | null;
  source: 'vault' | 'env' | 'unset' | string;
  value?: string | null;
}

export interface AdminIntegrationItem {
  provider_key: string;
  display_name: string;
  category: string;
  description: string;
  is_enabled: boolean;
  configured: boolean;
  updated_at?: string | null;
  fields: AdminIntegrationField[];
}

export interface AdminOverviewData {
  admin: { id: number; full_name: string; email: string };
  metrics: {
    total_users: number;
    registered_users: number;
    guest_users: number;
    active_users: number;
    admin_users: number;
    active_sessions: number;
    total_groups: number;
    personal_expense_count: number;
    group_expense_count: number;
    personal_volume: number;
    confirmed_group_volume: number;
    settlement_count: number;
    open_tickets: number;
    in_review_tickets: number;
    master_reports_sent: number;
  };
  deliveries_summary: Record<string, Record<string, number>>;
  business_insights?: {
    growth: {
      signups_7d: number;
      signups_30d: number;
      active_posters_30d: number;
      registered_share_pct: number;
      referral_signups: number;
      top_sources: Array<{ source: string; users: number }>;
    };
    invitations: {
      total: number;
      accepted: number;
      pending: number;
      declined_or_cancelled: number;
      acceptance_rate: number;
    };
    cashflow: {
      total_income_volume: number;
      personal_expense_volume: number;
      confirmed_group_volume: number;
      total_managed_volume: number;
      net_savings_rate_pct: number;
      avg_personal_tx: number;
      confirmed_group_count: number;
      avg_group_bill: number;
      monthly_series: Array<{
        month: string;
        title: string;
        income: number;
        personal: number;
        group: number;
      }>;
    };
    engagement: {
      active_goals: number;
      completed_goals: number;
      total_goals_saved: number;
      budgets_count: number;
      active_recurring: number;
      pending_approval_bills: number;
      pending_amount_bills: number;
      rent_pools_count: number;
      rent_pool_collected: number;
    };
    top_categories: Array<{ category: string; amount: number; count: number; share: number }>;
    payment_methods: Array<{ method: string; amount: number; count: number; share: number }>;
    delivery_health: {
      total: number;
      sent: number;
      failed: number;
      skipped: number;
      success_rate_pct: number;
    };
  };
  integrations_configured_count: number;
  integrations_total_count: number;
  security_posture: {
    environment: string;
    encryption_at_rest: boolean;
    rate_limiting_enabled: boolean;
    security_headers_enabled: boolean;
    session_revocation_enabled: boolean;
    jwt_secret_custom: boolean;
    public_app_url: string;
    channels: Record<string, { configured: boolean }>;
  };
}

export interface AdminUserItem {
  id: number;
  full_name: string;
  email: string;
  phone?: string | null;
  is_active: boolean;
  is_guest: boolean;
  is_admin: boolean;
  auth_provider: string;
  active_sessions: number;
  created_at: string;
}

export interface AdminGroupItem {
  id: number;
  name: string;
  group_type: string;
  required_approvals: number;
  default_split_type: string;
  default_payment_method: string;
  member_count: number;
  bill_count: number;
  created_at: string;
}

export interface AdminSupportTicketItem {
  id: number;
  user_id: number;
  user_name: string;
  user_email: string;
  category: string;
  subject: string;
  message: string;
  status: string;
  created_at: string;
}

export interface AdminAuditData {
  activities: Array<{
    id: number;
    user_id: number;
    actor_name: string;
    action: string;
    entity_type?: string | null;
    summary: string;
    ip_address?: string | null;
    created_at: string;
  }>;
  deliveries: Array<{
    id: number;
    user_id: number;
    channel: string;
    status: string;
    provider_ref?: string | null;
    error_detail?: string | null;
    created_at: string;
  }>;
}

export interface MasterReportGroupItem {
  id: number;
  name: string;
  group_type: string;
  my_role: string;
  currency: string;
  member_count: number;
  period_total_spend: number;
  period_bill_count: number;
  period_your_paid: number;
  period_your_share: number;
  lifetime_total_spend: number;
  net_balance: number;
  members: Array<{
    user_id: number;
    name: string;
    total_paid: number;
    total_share: number;
    net_balance: number;
  }>;
  debts: Array<{
    from_user_id: number;
    from_name: string;
    to_user_id: number;
    to_name: string;
    amount: number;
  }>;
  bills: Array<{
    id: number;
    date: string;
    title: string;
    category: string;
    paid_by: string;
    payment_method: string;
    amount: number;
    your_share: number;
  }>;
  settlements: Array<{
    id: number;
    date: string;
    payer: string;
    receiver: string;
    payment_method: string;
    status: string;
    amount: number;
  }>;
}

export interface MasterReportData {
  meta: {
    year: number;
    month: number;
    period_label: string;
    start_date: string;
    end_date: string;
    generated_at: string;
    user_id: number;
    user_name: string;
    user_email: string;
    currency: string;
    is_verified_session: boolean;
  };
  overview: {
    total_income: number;
    personal_expenses: number;
    group_expense_share: number;
    combined_expenses: number;
    net_savings: number;
    savings_rate: number;
    total_group_spend: number;
    total_you_owe: number;
    total_you_get_back: number;
    active_groups_count: number;
  };
  personal: {
    total_income: number;
    total_expenses: number;
    net_savings: number;
    category_breakdown: Array<{ category: string; amount: number; percentage: number }>;
    payment_method_breakdown: Array<{ payment_method: string; count: number; amount: number; percentage: number }>;
    budget_performance: {
      has_budget: boolean;
      overall: {
        budgeted: number;
        spent: number;
        remaining: number;
        utilization_pct: number;
        status: string;
      } | null;
      categories: Array<{
        category_name: string;
        budgeted: number;
        spent: number;
        remaining: number;
      }>;
    };
    incomes: Array<{ id: number; date: string; title: string; category: string; amount: number }>;
    expenses: Array<{
      id: number;
      date: string;
      title: string;
      category: string;
      payment_method: string;
      amount: number;
    }>;
  };
  groups_summary: {
    group_count: number;
    total_group_spend: number;
    total_your_paid: number;
    total_your_share: number;
    total_you_owe: number;
    total_you_get_back: number;
  };
  groups: MasterReportGroupItem[];
}

export interface FinmateApi {
  signIn(email: string, password: string, inviteToken?: string): Promise<void>;
  signUp(input: {
    name: string;
    email: string;
    password: string;
    phone?: string;
    inviteToken?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    referralCode?: string;
  }): Promise<void>;
  sendResetCode(email: string): Promise<{ message: string; reset_code?: string }>;
  resetPassword(email: string, resetCode: string, newPassword: string): Promise<{ message: string }>;
  restoreGuest(code: string, phone?: string): Promise<void>;
  getGoogleConfig(): Promise<GoogleConfig>;
  signInWithGoogle(idToken: string, inviteToken?: string): Promise<void>;
  signOut(): Promise<void>;
  load(): Promise<Data>;
  uploadReceipt(file: File): Promise<UploadedReceipt>;
  deleteReceipt(receiptUrl: string): Promise<void>;
  checkDuplicateExpense(input: {
    scope: 'personal' | 'group';
    groupId?: ID;
    title: string;
    amount: number;
    category: string;
    date: string;
    excludeId?: ID;
  }): Promise<DuplicateCheckResult>;
  saveTransaction(t: Draft<Transaction>, idempotencyKey?: string): Promise<Transaction>;
  deleteTransaction(id: ID, kind?: 'expense' | 'income'): Promise<void>;
  createGroup(input: {
    name: string;
    type: string;
    description?: string;
    requiredApprovals?: number;
    defaultSplit?: SplitMethod;
    defaultMethod?: PaymentMethod;
    friends: string[];
    contacts?: Array<{ name: string; email?: string | null; phone?: string | null }>;
  }): Promise<Group>;
  renameGroup(
    id: ID,
    name: string,
    requiredApprovals?: number,
    extras?: {
      description?: string;
      type?: string;
      defaultSplit?: SplitMethod;
      defaultMethod?: PaymentMethod;
    }
  ): Promise<void>;
  deleteGroup(id: ID): Promise<void>;
  removeGroupMember(groupId: ID, userId: ID): Promise<void>;
  createInviteLink(groupId: ID): Promise<string>;
  createGuestRestoreLink(groupId: ID, userId: ID): Promise<string>;
  getEligibleFriends(groupId: ID, search?: string): Promise<EligibleFriend[]>;
  getGroupInvitations(groupId: ID): Promise<GroupInvitation[]>;
  inviteContacts(
    groupId: ID,
    contacts: Array<{ name: string; email?: string | null; phone?: string | null }>
  ): Promise<GroupInvitation[]>;
  revokeInvitation(invitationId: number): Promise<void>;
  saveGroupBill(groupId: ID, b: Draft<GroupBill>, idempotencyKey?: string): Promise<GroupBill>;
  approveGroupBill(groupId: ID, id: ID): Promise<GroupBill>;
  rejectGroupBill(groupId: ID, id: ID, note?: string): Promise<void>;
  deleteGroupBill(groupId: ID, id: ID): Promise<void>;
  cancelPendingGroupBill(groupId: ID, id: ID): Promise<void>;
  getPendingReminders(groupId: ID, id: ID): Promise<PendingReminder[]>;
  savePayment(groupId: ID, p: Draft<Payment>, idempotencyKey?: string): Promise<Payment>;
  confirmPayment(groupId: ID, settlementId: ID): Promise<void>;
  cancelPayment(groupId: ID, settlementId: ID): Promise<void>;
  getGroupInbox(statusFilter?: string, groupId?: ID): Promise<GroupInboxItem[]>;
  approveGroupInbox(id: number): Promise<void>;
  rejectGroupInbox(id: number, reason: string): Promise<void>;
  saveBudget(b: Budget): Promise<void>;
  getBudgetMonth(month: number, year: number): Promise<Budget>;
  deleteBudget(budgetId: number): Promise<void>;
  deleteCategoryBudget(categoryId: number, month: number, year: number): Promise<void>;
  saveGoal(g: Draft<Goal>): Promise<Goal>;
  deleteGoal(id: ID): Promise<void>;
  depositGoal(id: ID, amount: number, note?: string): Promise<void>;
  withdrawGoal(id: ID, amount: number, note?: string): Promise<void>;
  getGoalHistory(id: ID): Promise<GoalTransaction[]>;
  saveRegularBill(b: Draft<RegularBill>): Promise<RegularBill>;
  deleteRegularBill(id: ID): Promise<void>;
  pauseRegularBill(id: ID): Promise<void>;
  resumeRegularBill(id: ID): Promise<void>;
  cancelRegularBill(id: ID): Promise<void>;
  logRegularBillNow(id: ID): Promise<void>;
  getRegularBillHistory(id: ID): Promise<RecurringExecution[]>;
  getAllRecurringExecutions(): Promise<RecurringExecution[]>;
  saveCategory(c: Category): Promise<void>;
  deleteCategory(name: string, kind?: 'expense' | 'income'): Promise<void>;
  saveAlerts(a: AlertPrefs): Promise<void>;
  getFullAlerts(): Promise<FullAlertPrefs>;
  saveFullAlerts(prefs: FullAlertPrefs): Promise<void>;
  getNotificationChannels(): Promise<NotificationChannelsInfo>;
  registerDeviceToken(fcmToken: string, platform?: string, deviceName?: string): Promise<void>;
  getNotificationsFiltered(params?: { unreadOnly?: boolean; typeFilter?: string; limit?: number }): Promise<import('../lib/types').Notice[]>;
  markNoticeRead(id: ID): Promise<void>;
  markNoticesRead(): Promise<void>;
  deleteNotice(id: ID): Promise<void>;
  clearReadNotices(): Promise<void>;
  getUnusualAlerts(): Promise<UnusualAlert[]>;
  dismissUnusualAlert(id: number): Promise<void>;
  saveProfile(p: Profile): Promise<void>;
  changePassword(current: string, next: string): Promise<void>;
  getSessions(): Promise<SessionInfo[]>;
  revokeSession(sessionId: number): Promise<void>;
  signOutOtherDevices(): Promise<void>;
  getAccountActivity(page?: number, limit?: number, category?: string): Promise<AccountActivity[]>;
  exportExcel(range: Range): Promise<Blob>;
  exportReport(format: 'pdf' | 'excel' | 'csv', scope: Scope, range: Range): Promise<Blob>;
  getGroupValidations(groupId: ID): Promise<GroupBillValidationSummary[]>;
  validateGroupBill(
    groupId: ID,
    expenseId: ID,
    input: { status: 'validated' | 'flagged'; reaction?: string; note?: string }
  ): Promise<void>;
  getRentPool(groupId: ID): Promise<RentPoolInfo | null>;
  saveRentPool(groupId: ID, input: { title: string; target_amount: number; due_day: number }): Promise<RentPoolInfo>;
  contributeRentPool(
    groupId: ID,
    poolId: number,
    input: { amount: number; payment_method: string; note?: string }
  ): Promise<RentPoolInfo>;
  getWelfareGuardrail(): Promise<WelfareGuardrail>;
  updateWelfareGuardrail(input: { enabled: boolean; reserve_amount: number }): Promise<WelfareGuardrail>;
  getActivationMilestones(): Promise<ActivationMilestones>;
  getSupportTickets(): Promise<SupportTicketItem[]>;
  createSupportTicket(input: {
    category: string;
    subject: string;
    message: string;
    entity_type?: string;
    entity_id?: number;
    group_id?: number;
  }): Promise<SupportTicketItem>;
  getMasterReport(month?: number, year?: number): Promise<MasterReportData>;
  downloadMasterReportPdf(month?: number, year?: number): Promise<Blob>;
  getAdminOverview(): Promise<AdminOverviewData>;
  getAdminIntegrations(): Promise<AdminIntegrationItem[]>;
  updateAdminIntegration(
    providerKey: string,
    input: { is_enabled?: boolean; values?: Record<string, string>; clear_secrets?: string[] }
  ): Promise<AdminIntegrationItem>;
  testAdminIntegration(providerKey: string): Promise<{ provider_key: string; ok: boolean; status: string; detail: string }>;
  getAdminUsers(search?: string, role?: string): Promise<AdminUserItem[]>;
  setAdminUserStatus(userId: number, isActive: boolean): Promise<{ id: number; is_active: boolean }>;
  setAdminUserRole(userId: number, isAdmin: boolean): Promise<{ id: number; is_admin: boolean }>;
  revokeAdminUserSessions(userId: number): Promise<{ revoked_count: number }>;
  getAdminGroups(): Promise<AdminGroupItem[]>;
  getAdminSupportTickets(): Promise<AdminSupportTicketItem[]>;
  updateAdminSupportTicket(ticketId: number, status: 'open' | 'in_review' | 'resolved'): Promise<{ id: number; status: string }>;
  getAdminAuditLogs(): Promise<AdminAuditData>;
  triggerAdminMasterReport(force?: boolean): Promise<{ ran: boolean; date: string; sent: number; report_month?: string }>;
}
