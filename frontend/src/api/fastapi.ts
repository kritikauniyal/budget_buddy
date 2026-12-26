import api from '../services/api';
import { getPublicAppUrl } from '../lib/appConfig';
import { mergeCategories, newCategoryName } from '../lib/legacy';
import { METHODS } from '../lib/categories';
import type { Range } from '../lib/dates';
import type { Scope } from '../lib/report';
import type {
  AlertPrefs,
  Budget,
  Category,
  Data,
  Goal,
  Group,
  GroupBill,
  ID,
  Notice,
  Payment,
  PaymentMethod,
  Profile,
  RegularBill,
  SplitMethod,
  Transaction,
} from '../lib/types';
import type { AuthActionCallbacks, Draft, FinmateApi } from './client';

const CURRENCY_CODE_MAP: Record<string, string> = { '₹': 'INR', '$': 'USD', '€': 'EUR', '£': 'GBP' };
const CODE_TO_SYMBOL: Record<string, string> = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };

function toIsoDate(raw?: string | null): string {
  if (!raw) return new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return new Date().toISOString().slice(0, 10);
}

function asPaymentMethod(raw?: string | null): PaymentMethod {
  const clean = (raw || 'UPI').trim();
  return (METHODS as readonly string[]).includes(clean) ? (clean as PaymentMethod) : 'Other';
}

function asSplitMethod(raw?: string | null): SplitMethod {
  const v = (raw || 'equal').toLowerCase();
  if (v === 'custom' || v === 'exact') return 'exact';
  if (v === 'percent') return 'percent';
  if (v === 'parts') return 'parts';
  return 'equal';
}

function mapNoticeRoute(actionUrl?: string | null): string {
  if (!actionUrl) return 'alerts';
  const gMatch = actionUrl.match(/\/groups\/(\d+)/);
  if (gMatch) return `group/${gMatch[1]}`;
  if (actionUrl.startsWith('/budgets')) return 'plan/budget';
  if (actionUrl.startsWith('/savings')) return 'plan/goals';
  if (actionUrl.startsWith('/recurring')) return 'plan/bills';
  if (actionUrl.startsWith('/profile')) {
    return actionUrl.includes('tab=security') ? 'security' : 'profile';
  }
  if (actionUrl.startsWith('/master-report')) return actionUrl.replace(/^\/+/, '');
  if (actionUrl.startsWith('/reports')) return 'reports';
  if (actionUrl.startsWith('/expenses')) return 'money';
  return 'alerts';
}

function mapBudgetResponse(raw: unknown): Budget {
  const limits: Record<string, number> = {};
  const catBudgets = Array.isArray((raw as Record<string, unknown> | null)?.category_budgets)
    ? ((raw as Record<string, unknown>).category_budgets as Record<string, unknown>[])
    : Array.isArray((raw as Record<string, unknown> | null)?.categories)
      ? ((raw as Record<string, unknown>).categories as Record<string, unknown>[])
      : [];
  for (const cb of catBudgets) {
    const amt = Number(cb.budgeted_amount || 0);
    if (amt <= 0) continue;
    const cname = newCategoryName(String(cb.category_name || ''), 'expense');
    if (cname) limits[cname] = (limits[cname] || 0) + amt;
  }

  return {
    total: Number((raw as Record<string, unknown> | null)?.total_budget || 0),
    limits,
    id: (raw as Record<string, unknown> | null)?.budget_id ? Number((raw as Record<string, unknown>).budget_id) : undefined,
    from: ((raw as Record<string, unknown> | null)?.start_date as string | undefined) || undefined,
    to: ((raw as Record<string, unknown> | null)?.end_date as string | undefined) || undefined,
    month: (raw as Record<string, unknown> | null)?.month ? Number((raw as Record<string, unknown>).month) : undefined,
    year: (raw as Record<string, unknown> | null)?.year ? Number((raw as Record<string, unknown>).year) : undefined,
    categoryDetails: catBudgets.map((cb) => ({
      category_id: Number(cb.category_id || 0),
      category_name: newCategoryName(String(cb.category_name || ''), 'expense'),
      budgeted_amount: Number(cb.budgeted_amount || 0),
      spent_amount: Number(cb.spent_amount || 0),
      remaining_amount: Number(cb.remaining_amount || 0),
      percentage_used: Number(cb.percentage_used || 0),
      status: String(cb.status || 'ok'),
    })),
  };
}

function mapNoticeRow(n: Record<string, unknown>): Notice {
  return {
    id: String(n.id),
    title: String(n.title || ''),
    body: String(n.message || ''),
    date: toIsoDate(String(n.created_at || '')),
    read: Boolean(n.is_read),
    needsAction:
      n.type === 'pending_reminder' ||
      n.type === 'pending_overdue' ||
      n.type === 'group_invite' ||
      n.type === 'approval_needed',
    route: mapNoticeRoute(n.action_url as string | undefined),
    type: (n.type as string | undefined) || undefined,
    actionUrl: (n.action_url as string | undefined) || undefined,
  };
}

export function createFastApiClient(auth: AuthActionCallbacks): FinmateApi {
  let cachedMeId: number | null = null;
  const resolveMemberId = (id: ID): number => {
    if (id === 'me' && cachedMeId !== null) return cachedMeId;
    return Number(id);
  };

  async function adminReq<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = localStorage.getItem('budget_buddy_token');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((init.headers as Record<string, string>) || {}),
    };
    const resp = await fetch(`${api.baseUrl}${path}`, {
      ...init,
      credentials: 'include',
      cache: 'no-store',
      headers,
    });
    const body = await resp.json().catch(() => ({}));
    if (resp.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('finmate-session-revoked'));
    }
    if (!resp.ok) throw new Error(String((body as { detail?: string }).detail || `Admin request failed (${resp.status})`));
    return body as T;
  }

  async function pillarReq<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = localStorage.getItem('budget_buddy_token');
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((init.headers as Record<string, string>) || {}),
    };
    const resp = await fetch(`${api.baseUrl}${path}`, {
      ...init,
      credentials: 'include',
      headers,
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(String((body as { detail?: string }).detail || 'Request failed'));
    return body as T;
  }

  return {
    async signIn(email, password, inviteToken) {
      const data = await api.login({ email: email.trim(), password });
      auth.setAuthSession(data.access_token, data.user);
      if (inviteToken && auth.acceptInvite) {
        try {
          await auth.acceptInvite(inviteToken);
        } catch (err) {
          console.warn('Invite auto-accept after login skipped:', err);
        }
      }
    },

    async signUp({ name, email, password, phone, inviteToken, utmSource, utmMedium, utmCampaign, referralCode }) {
      const payload: Record<string, unknown> = {
        full_name: name.trim(),
        email: email.trim(),
        password,
        phone: phone?.trim() || null,
        ...(inviteToken ? { invitation_token: inviteToken } : {}),
        ...(utmSource ? { utm_source: utmSource } : {}),
        ...(utmMedium ? { utm_medium: utmMedium } : {}),
        ...(utmCampaign ? { utm_campaign: utmCampaign } : {}),
        ...(referralCode ? { referral_code: referralCode } : {}),
      };
      const data = await api.register(payload);
      auth.setAuthSession(data.access_token, data.user);
    },

    async sendResetCode(email) {
      return await api.forgotPassword(email.trim());
    },

    async resetPassword(email, resetCode, newPassword) {
      return await api.resetPassword(email.trim(), resetCode.trim(), newPassword);
    },

    async restoreGuest(code, phone) {
      const res = await api.restoreGuestAccess({
        recovery_code: code.trim().toUpperCase(),
        phone: phone?.trim() || null,
      });
      auth.setGuestSession(res.user, res.recovery_code || null);
    },

    async getGoogleConfig() {
      return await api.getGoogleConfig();
    },

    async signInWithGoogle(idToken, inviteToken) {
      const googleLoginFn = api.googleLogin as (tok: string, inv?: string | null) => Promise<{
        access_token: string;
        user: Record<string, unknown>;
      }>;
      const data = await googleLoginFn(idToken, inviteToken || null);
      auth.setAuthSession(data.access_token, data.user);
    },

    async signOut() {
      await auth.logout();
    },

    async uploadReceipt(file) {
      return await api.uploadReceipt(file);
    },

    async deleteReceipt(receiptUrl) {
      await api.deleteReceipt(receiptUrl);
    },

    async checkDuplicateExpense({ scope, groupId, title, amount, category, date, excludeId }) {
      if (scope === 'group' && groupId) {
        const cleanExclude = excludeId ? Number(excludeId) : undefined;
        return await api.checkGroupDuplicate(Number(groupId), {
          title,
          amount,
          category_name: category,
          expense_date: date,
          ...(cleanExclude ? { exclude_id: cleanExclude } : {}),
        });
      }
      const cleanExclude = excludeId ? Number(String(excludeId).replace(/^(exp|inc):/, '')) : undefined;
      return await api.checkPersonalDuplicate({
        description: title,
        amount,
        category_name: category,
        transaction_date: date,
        ...(cleanExclude ? { exclude_id: cleanExclude } : {}),
      });
    },

    async load(): Promise<Data> {
      const me = await api.getMe();
      cachedMeId = Number(me.id);
      const isGuest = Boolean(me.is_guest);
      const storedCurr = localStorage.getItem('budget_buddy_currency') || '₹';
      const storedLang = localStorage.getItem('budget_buddy_lang') || 'en';

      const profile: Profile = {
        id: String(me.id),
        name: me.full_name || 'User',
        email: me.email || '',
        phone: me.phone || '',
        currency: CURRENCY_CODE_MAP[storedCurr] || storedCurr || 'INR',
        language: storedLang === 'hi' ? 'हिंदी' : storedLang === 'es' ? 'Español' : 'English',
      };

      const [rawExps, rawIncs, rawGroups, rawBudget, rawSavings, rawRec, rawNotices, rawPrefs, rawCats] =
        await Promise.all([
          isGuest ? Promise.resolve([]) : api.getExpenses().catch(() => []),
          isGuest ? Promise.resolve([]) : api.getIncomes().catch(() => []),
          api.getGroups().catch(() => []),
          isGuest ? Promise.resolve(null) : api.getBudgets().catch(() => null),
          isGuest ? Promise.resolve(null) : api.getSavingsGoals().catch(() => null),
          isGuest ? Promise.resolve([]) : api.getRecurringExpenses().catch(() => []),
          api.getNotifications({ limit: 50 }).catch(() => []),
          isGuest ? Promise.resolve(null) : api.getNotificationPreferences().catch(() => null),
          api.getCategories().catch(() => []),
        ]);

      const transactions: Transaction[] = [
        ...(Array.isArray(rawExps) ? rawExps : []).map((e: Record<string, unknown>): Transaction => ({
          id: `exp:${String(e.id)}`,
          kind: 'expense',
          title: String(e.description || e.category_name || 'Expense'),
          amount: Number(e.amount || 0),
          category: newCategoryName(String(e.category_name || 'Other'), 'expense'),
          date: toIsoDate(String(e.transaction_date_iso || e.transaction_date || '')),
          method: asPaymentMethod(e.payment_method as string | undefined),
          note: (e.description as string | undefined) || undefined,
          receiptUrl: (e.receipt_url as string | undefined) || undefined,
          receiptName: e.receipt_url ? String(e.receipt_url).split('/').pop() : undefined,
        })),
        ...(Array.isArray(rawIncs) ? rawIncs : []).map((i: Record<string, unknown>): Transaction => ({
          id: `inc:${String(i.id)}`,
          kind: 'income',
          title: String(i.description || i.category_name || 'Income'),
          amount: Number(i.amount || 0),
          category: newCategoryName(String(i.category_name || 'Salary'), 'income'),
          date: toIsoDate(String(i.transaction_date || '')),
          note: (i.description as string | undefined) || undefined,
        })),
      ];

      const groups: Group[] = await Promise.all(
        (Array.isArray(rawGroups) ? rawGroups : []).map(async (g: Record<string, unknown>): Promise<Group> => {
          const gid = String(g.id);
          const [membersRaw, expsRaw, settsRaw] = await Promise.all([
            api.getGroupMembers(g.id).catch(() => []),
            api.getGroupExpenses(g.id).catch(() => []),
            api.getGroupSettlements(g.id).catch(() => []),
          ]);

          const members = (Array.isArray(membersRaw) ? membersRaw : []).map((m: Record<string, unknown>) => ({
            id: Number(m.user_id) === cachedMeId ? 'me' : String(m.user_id),
            name: String(m.full_name || 'Member'),
            role: (m.role === 'admin' || m.role === 'guest' ? m.role : 'member') as 'admin' | 'member' | 'guest',
            joined: toIsoDate(String(m.joined_at || '')),
          }));

          const bills: GroupBill[] = (Array.isArray(expsRaw) ? expsRaw : [])
            .filter((be: Record<string, unknown>) => be.status !== 'cancelled' && be.status !== 'rejected')
            .map((be: Record<string, unknown>): GroupBill => {
              const isPending = be.status === 'pending_amount' || be.amount === null;
              const shares: Record<ID, number> = {};
              const splits = Array.isArray(be.splits) ? (be.splits as Record<string, unknown>[]) : [];
              for (const s of splits) {
                const sid = Number(s.user_id) === cachedMeId ? 'me' : String(s.user_id);
                shares[sid] = Number(s.owed_amount || 0);
              }
              const payerId = Number(be.paid_by) === cachedMeId ? 'me' : String(be.paid_by);
              const partIds = Array.isArray(be.participant_ids)
                ? (be.participant_ids as number[]).map((pid) => (Number(pid) === cachedMeId ? 'me' : String(pid)))
                : undefined;
              return {
                id: String(be.id),
                title: String(be.title || 'Group expense'),
                amount: isPending ? null : Number(be.amount || 0),
                paidBy: payerId,
                shares,
                split: asSplitMethod(be.split_type as string | undefined),
                category: newCategoryName(String(be.category_name || 'Other'), 'expense'),
                date: toIsoDate(String(be.expense_date_iso || be.expense_date || '')),
                method: asPaymentMethod(be.payment_method as string | undefined),
                note: (be.description as string | undefined) || undefined,
                receiptUrl: (be.receipt_url as string | undefined) || undefined,
                wasPending: isPending,
                participantIds: partIds,
                status: (be.status as GroupBill['status']) || (isPending ? 'pending_amount' : 'confirmed'),
                reportedAt: (be.created_at as string | undefined) || undefined,
                confirmedBy: be.confirmed_by ? String(be.confirmed_by) : undefined,
                confirmedAt: (be.confirmed_at as string | undefined) || undefined,
                canConfirm: typeof be.can_confirm === 'boolean' ? be.can_confirm : undefined,
                canCancel: typeof be.can_cancel === 'boolean' ? be.can_cancel : undefined,
                approvalsCount: typeof be.approvals_count === 'number' ? be.approvals_count : 0,
                requiredApprovals: typeof be.required_approvals === 'number' ? be.required_approvals : 1,
                myApproval: (be.my_approval as 'approved' | 'rejected' | null | undefined) ?? null,
                canApprove: Boolean(be.can_approve),
                approvers: Array.isArray(be.approvers)
                  ? (be.approvers as Array<{ user_id: number; user_name: string; decision: string; note?: string }>)
                  : [],
              };
            });

          const payments: Payment[] = (Array.isArray(settsRaw) ? settsRaw : []).map(
            (st: Record<string, unknown>): Payment => ({
              id: String(st.id),
              from: Number(st.payer_id) === cachedMeId ? 'me' : String(st.payer_id),
              to: Number(st.receiver_id) === cachedMeId ? 'me' : String(st.receiver_id),
              amount: Number(st.amount || 0),
              date: toIsoDate(String(st.payment_date || st.settled_at || '')),
              method: asPaymentMethod(st.payment_method as string | undefined),
              note: (st.notes as string | undefined) || undefined,
              receiptUrl: (st.receipt_url as string | undefined) || undefined,
              status: (st.status as Payment['status']) || 'recorded',
              settlementType: (st.settlement_type as Payment['settlementType']) || undefined,
              remainingAfter:
                st.remaining_balance_after !== undefined && st.remaining_balance_after !== null
                  ? Number(st.remaining_balance_after)
                  : null,
              canConfirm: Boolean(st.can_confirm),
              canCancel: Boolean(st.can_cancel),
            })
          );

          return {
            id: gid,
            name: String(g.name || 'Group'),
            type: String(g.group_type || 'Friends'),
            description: (g.description as string | undefined) || undefined,
            requiredApprovals: typeof g.required_approvals === 'number' ? g.required_approvals : 1,
            defaultSplit: asSplitMethod(g.default_split_type as string | undefined),
            defaultMethod: asPaymentMethod(g.default_payment_method as string | undefined),
            members,
            bills,
            payments,
          };
        })
      );

      const budget: Budget = mapBudgetResponse(rawBudget);

      const rawGoals = Array.isArray((rawSavings as Record<string, unknown> | null)?.goals)
        ? ((rawSavings as Record<string, unknown>).goals as Record<string, unknown>[])
        : Array.isArray(rawSavings)
          ? (rawSavings as Record<string, unknown>[])
          : [];
      const goals: Goal[] = rawGoals.map((g): Goal => ({
        id: String(g.id),
        name: String(g.name || 'Goal'),
        target: Number(g.target_amount || 0),
        saved: Number(g.saved_amount || 0),
        by: (g.target_date as string | undefined) || undefined,
        note: (g.description as string | undefined) || undefined,
        status: (g.status as Goal['status']) || undefined,
      }));

      const regularBills: RegularBill[] = (Array.isArray(rawRec) ? rawRec : [])
        .map((r: Record<string, unknown>): RegularBill => ({
          id: String(r.id),
          name: String(r.title || 'Recurring bill'),
          amount: Number(r.amount || 0),
          category: newCategoryName(String(r.category_name || 'Bills'), 'expense'),
          method: asPaymentMethod(r.payment_method as string | undefined),
          repeats: (['daily', 'weekly', 'monthly', 'yearly'].includes(String(r.frequency || '').toLowerCase())
            ? String(r.frequency).toLowerCase()
            : 'monthly') as RegularBill['repeats'],
          nextDue: toIsoDate(String(r.next_due_date || '')),
          ends: (r.end_date as string | undefined) || undefined,
          active: r.status !== 'paused' && r.status !== 'cancelled',
          status: (r.status as RegularBill['status']) || 'active',
          groupId: r.group_id ? String(r.group_id) : undefined,
          note: (r.notes as string | undefined) || undefined,
          lastExecutedDate: (r.last_executed_date as string | undefined) || undefined,
        }));

      const notices: Notice[] = (Array.isArray(rawNotices) ? rawNotices : []).map(mapNoticeRow);

      const alerts: AlertPrefs = rawPrefs
        ? {
            spending: Boolean((rawPrefs as Record<string, unknown>).budget_alerts ?? true),
            bills: Boolean((rawPrefs as Record<string, unknown>).recurring_alerts ?? true),
            groups: Boolean((rawPrefs as Record<string, unknown>).group_updates ?? true),
          }
        : { spending: true, bills: true, groups: true };

      const categories: Category[] = mergeCategories(
        (Array.isArray(rawCats) ? rawCats : []).map((c: Record<string, unknown>): Category => ({
          name: newCategoryName(String(c.name || 'Other'), c.type === 'income' ? 'income' : 'expense'),
          kind: c.type === 'income' ? 'income' : 'expense',
          color: (c.color as string | undefined) || undefined,
          custom: true,
        }))
      );

      return { profile, transactions, groups, budget, goals, regularBills, notices, alerts, categories };
    },

    async saveTransaction(t: Draft<Transaction>, idempotencyKey?: string) {
      const numericId = t.id ? Number(String(t.id).replace(/^(exp|inc):/, '')) : null;
      if (t.kind === 'income') {
        const body = {
          category_name: t.category,
          amount: t.amount,
          description: t.title || t.note || t.category,
          transaction_date: t.date,
        };
        const res = numericId ? await api.updateIncome(numericId, body) : await api.addIncome(body);
        return { ...t, id: `inc:${String(res.id)}` };
      }
      const addExpenseFn = api.addExpense as (d: Record<string, unknown>, k?: string | null) => Promise<{ id: number; receipt_url?: string }>;
      const body = {
        category_name: t.category,
        amount: t.amount,
        payment_method: t.method || 'UPI',
        description: t.title || t.note || t.category,
        transaction_date: t.date,
        receipt_url: t.receiptUrl || null,
      };
      const res = numericId
        ? await api.updateExpense(numericId, body)
        : await addExpenseFn(body, idempotencyKey || null);
      return {
        ...t,
        id: `exp:${String(res.id)}`,
        receiptUrl: res.receipt_url || t.receiptUrl,
        receiptName: res.receipt_url ? String(res.receipt_url).split('/').pop() : t.receiptName,
      };
    },

    async deleteTransaction(id, kind) {
      const raw = String(id);
      const numericId = Number(raw.replace(/^(exp|inc):/, ''));
      if (raw.startsWith('inc:') || kind === 'income') {
        await api.deleteIncome(numericId);
      } else {
        await api.deleteExpense(numericId);
      }
    },

    async createGroup({ name, type, description, requiredApprovals, defaultSplit, defaultMethod, friends, contacts }) {
      const contactList =
        contacts && contacts.length > 0
          ? contacts
          : friends
              .map((f) => f.trim())
              .filter(Boolean)
              .map((f) => ({ name: f }));
      const grp = await api.createGroup({
        name,
        description: description?.trim() || null,
        group_type: type,
        required_approvals: requiredApprovals ?? 1,
        default_split_type: defaultSplit || 'equal',
        default_payment_method: defaultMethod || 'UPI',
        currency: localStorage.getItem('budget_buddy_currency') || '₹',
        contacts_to_invite: contactList,
      });
      const membersRaw = await api.getGroupMembers(grp.id).catch(() => []);
      return {
        id: String(grp.id),
        name: grp.name,
        type: grp.group_type || type,
        description: grp.description || undefined,
        requiredApprovals: typeof grp.required_approvals === 'number' ? grp.required_approvals : (requiredApprovals ?? 1),
        defaultSplit: asSplitMethod(grp.default_split_type || defaultSplit),
        defaultMethod: asPaymentMethod(grp.default_payment_method || defaultMethod),
        members: (Array.isArray(membersRaw) ? membersRaw : []).map((m: Record<string, unknown>) => ({
          id: Number(m.user_id) === cachedMeId ? 'me' : String(m.user_id),
          name: String(m.full_name || 'Member'),
          role: (m.role === 'admin' || m.role === 'guest' ? m.role : 'member') as 'admin' | 'member' | 'guest',
          joined: toIsoDate(String(m.joined_at || '')),
        })),
        bills: [],
        payments: [],
      };
    },

    async renameGroup(id, name, requiredApprovals, extras) {
      await api.updateGroup(Number(id), {
        name,
        ...(requiredApprovals !== undefined ? { required_approvals: requiredApprovals } : {}),
        ...(extras?.description !== undefined ? { description: extras.description } : {}),
        ...(extras?.type !== undefined ? { group_type: extras.type } : {}),
        ...(extras?.defaultSplit !== undefined ? { default_split_type: extras.defaultSplit } : {}),
        ...(extras?.defaultMethod !== undefined ? { default_payment_method: extras.defaultMethod } : {}),
      });
    },

    async deleteGroup(id) {
      await api.deleteGroup(Number(id));
    },

    async removeGroupMember(groupId, userId) {
      await api.removeGroupMember(Number(groupId), resolveMemberId(userId));
    },

    async createInviteLink(groupId) {
      const res = await api.getGroupShareLink(Number(groupId));
      return res.invite_url || res.link || `${getPublicAppUrl()}/invite/${res.token}`;
    },

    async createGuestRestoreLink(groupId, userId) {
      const res = await api.createGuestRestoreLink(Number(groupId), resolveMemberId(userId));
      return `${getPublicAppUrl()}/invite/${res.token}`;
    },

    async getEligibleFriends(groupId, search = '') {
      return (await api.getEligibleFriendsToInvite(Number(groupId), search)) || [];
    },

    async getGroupInvitations(groupId) {
      return (await api.getGroupInvitations(Number(groupId))) || [];
    },

    async inviteContacts(groupId, contacts) {
      return (await api.inviteGroupMembers(Number(groupId), { contacts })) || [];
    },

    async revokeInvitation(invitationId) {
      await api.cancelInvitation(invitationId);
    },

    async saveGroupBill(groupId, b, idempotencyKey?: string) {
      const gid = Number(groupId);
      const isPending = b.amount === null;
      const participantIds = (b.participantIds && b.participantIds.length > 0 ? b.participantIds : Object.keys(b.shares)).map(resolveMemberId);
      const backendSplitType = b.split === 'equal' ? 'equal' : 'custom';
      const customSplits =
        backendSplitType === 'custom'
          ? Object.entries(b.shares).map(([uid, owed]) => ({ user_id: resolveMemberId(uid), owed_amount: owed }))
          : undefined;

      if (b.id && b.wasPending && !isPending && b.amount !== null) {
        const res = await api.confirmGroupExpense(gid, Number(b.id), {
          amount: b.amount,
          title: b.title,
          category_name: b.category,
          paid_by: resolveMemberId(b.paidBy),
          payment_method: b.method,
          expense_date: b.date,
          description: b.note || null,
          receipt_url: b.receiptUrl || null,
          split_type: backendSplitType,
          participant_ids: participantIds.length > 0 ? participantIds : undefined,
          splits: customSplits,
        });
        return { ...b, id: String(res.id), wasPending: false };
      }

      const payload: Record<string, unknown> = {
        title: b.title,
        amount: b.amount,
        category_name: b.category,
        paid_by: resolveMemberId(b.paidBy),
        payment_method: b.method,
        expense_date: b.date,
        description: b.note || null,
        receipt_url: b.receiptUrl || null,
        is_pending_amount: isPending,
        split_type: backendSplitType,
        participant_ids: participantIds.length > 0 ? participantIds : undefined,
        splits: customSplits,
      };

      const addGrpExpFn = api.addGroupExpense as (
        g: number,
        d: Record<string, unknown>,
        k?: string | null
      ) => Promise<{
        id: number;
        status?: GroupBill['status'];
        approvals_count?: number;
        required_approvals?: number;
        can_approve?: boolean;
      }>;
      const res = (
        b.id
          ? await api.updateGroupExpense(gid, Number(b.id), payload)
          : await addGrpExpFn(gid, payload, idempotencyKey || null)
      ) as {
        id: number;
        status?: GroupBill['status'];
        approvals_count?: number;
        required_approvals?: number;
        can_approve?: boolean;
      };

      return {
        ...b,
        id: String(res.id),
        wasPending: isPending,
        status: res.status || (isPending ? 'pending_amount' : b.status || 'confirmed'),
        approvalsCount: res.approvals_count ?? b.approvalsCount ?? 0,
        requiredApprovals: res.required_approvals ?? b.requiredApprovals ?? 1,
        canApprove: res.can_approve ?? b.canApprove ?? false,
      };
    },

    async approveGroupBill(groupId, id) {
      const res = await api.approvePendingGroupExpense(Number(groupId), Number(id));
      return {
        id: String(res.id),
        title: String(res.title || 'Group expense'),
        amount: res.amount !== null && res.amount !== undefined ? Number(res.amount) : null,
        paidBy: Number(res.paid_by) === cachedMeId ? 'me' : String(res.paid_by),
        shares: {},
        split: asSplitMethod(res.split_type),
        category: newCategoryName(String(res.category_name || 'Other'), 'expense'),
        date: toIsoDate(String(res.expense_date_iso || res.expense_date || '')),
        method: asPaymentMethod(res.payment_method),
        status: res.status || 'confirmed',
        approvalsCount: res.approvals_count ?? 1,
        requiredApprovals: res.required_approvals ?? 1,
        myApproval: res.my_approval ?? 'approved',
        canApprove: Boolean(res.can_approve),
        approvers: Array.isArray(res.approvers) ? res.approvers : [],
      };
    },

    async rejectGroupBill(groupId, id, note = '') {
      await api.rejectPendingGroupExpense(Number(groupId), Number(id), note);
    },

    async deleteGroupBill(groupId, id) {
      await api.deleteGroupExpense(Number(groupId), Number(id));
    },

    async cancelPendingGroupBill(groupId, id) {
      await api.cancelPendingGroupExpense(Number(groupId), Number(id));
    },

    async getPendingReminders(groupId, id) {
      const res = await api.getPendingExpenseReminders(Number(groupId), Number(id));
      return Array.isArray(res) ? res : res?.reminders || [];
    },

    async savePayment(groupId, p, idempotencyKey?: string) {
      const recordFn = api.recordGroupSettlement as (g: number, d: Record<string, unknown>, k?: string | null) => Promise<{ id: number }>;
      const res = await recordFn(
        Number(groupId),
        {
          payer_id: resolveMemberId(p.from),
          receiver_id: resolveMemberId(p.to),
          amount: p.amount,
          payment_method: p.method,
          settlement_date: p.date,
          notes: p.note || null,
          receipt_url: p.receiptUrl || null,
        },
        idempotencyKey || null
      );
      return { ...p, id: String(res.id) };
    },

    async confirmPayment(groupId, settlementId) {
      await api.confirmGroupSettlement(Number(groupId), Number(settlementId));
    },

    async cancelPayment(groupId, settlementId) {
      await api.cancelGroupSettlement(Number(groupId), Number(settlementId));
    },

    async getGroupInbox(statusFilter = '', groupId) {
      const fn = api.getGroupInbox as (s?: string, g?: number | null) => Promise<import('./client').GroupInboxItem[]>;
      return (await fn(statusFilter, groupId ? Number(groupId) : null)) || [];
    },

    async approveGroupInbox(id) {
      await api.approveGroupExpense(id);
    },

    async rejectGroupInbox(id, reason) {
      await api.rejectGroupExpense(id, reason);
    },

    async saveBudget(b) {
      const now = new Date();
      const catsRaw = await api.getCategories().catch(() => []);
      const nameToId = new Map<string, number>();
      for (const c of Array.isArray(catsRaw) ? catsRaw : []) {
        if (c.type !== 'income') {
          nameToId.set(String(c.name).toLowerCase(), Number(c.id));
          nameToId.set(newCategoryName(String(c.name), 'expense').toLowerCase(), Number(c.id));
        }
      }
      const category_budgets = Object.entries(b.limits)
        .map(([cname, amt]) => ({
          category_id: nameToId.get(cname.toLowerCase()),
          budgeted_amount: amt,
        }))
        .filter((x): x is { category_id: number; budgeted_amount: number } => typeof x.category_id === 'number');

      await api.saveBudget({
        month: b.month || now.getMonth() + 1,
        year: b.year || now.getFullYear(),
        total_budget: b.total,
        start_date: b.from || null,
        end_date: b.to || null,
        category_budgets,
      });
    },

    async getBudgetMonth(month, year) {
      const raw = await api.getBudgets(month, year);
      return mapBudgetResponse(raw);
    },

    async deleteBudget(budgetId) {
      await api.deleteBudget(budgetId);
    },

    async deleteCategoryBudget(categoryId, month, year) {
      await api.deleteCategoryBudget(categoryId, month, year);
    },

    async saveGoal(g) {
      const payload = {
        name: g.name,
        target_amount: g.target,
        saved_amount: g.saved,
        target_date: g.by || null,
        description: g.note || null,
      };
      const res = g.id ? await api.updateSavingsGoal(Number(g.id), payload) : await api.createSavingsGoal(payload);
      return { ...g, id: String(res.id) };
    },

    async deleteGoal(id) {
      await api.deleteSavingsGoal(Number(id));
    },

    async depositGoal(id, amount, note = '') {
      await api.depositSavingsGoal(Number(id), amount, note);
    },

    async withdrawGoal(id, amount, note = '') {
      await api.withdrawSavingsGoal(Number(id), amount, note);
    },

    async getGoalHistory(id) {
      return (await api.getSavingsGoalHistory(Number(id))) || [];
    },

    async saveRegularBill(b) {
      const payload = {
        title: b.name,
        amount: b.amount,
        category_name: b.category,
        payment_method: b.method,
        scope: b.groupId ? 'group' : 'personal',
        group_id: b.groupId ? Number(b.groupId) : null,
        frequency: b.repeats,
        start_date: b.nextDue,
        next_due_date: b.nextDue,
        end_date: b.ends || null,
        notes: b.note || null,
      };
      const res = b.id ? await api.updateRecurringExpense(Number(b.id), payload) : await api.createRecurringExpense(payload);
      return { ...b, id: String(res.id) };
    },

    async deleteRegularBill(id) {
      await api.deleteRecurringExpense(Number(id));
    },

    async pauseRegularBill(id) {
      await api.pauseRecurringExpense(Number(id));
    },

    async resumeRegularBill(id) {
      await api.resumeRecurringExpense(Number(id));
    },

    async cancelRegularBill(id) {
      await api.cancelRecurringExpense(Number(id));
    },

    async logRegularBillNow(id) {
      await api.logRecurringExpenseNow(Number(id));
    },

    async getRegularBillHistory(id) {
      return (await api.getRecurringHistory(Number(id))) || [];
    },

    async getAllRecurringExecutions() {
      return (await api.getAllRecurringExecutions()) || [];
    },

    async saveCategory(c) {
      await api.addCategory({ name: c.name, type: c.kind, color: c.color || '#2352D8' });
    },

    async deleteCategory(name, kind = 'expense') {
      const catsRaw = await api.getCategories().catch(() => []);
      const target = (Array.isArray(catsRaw) ? catsRaw : []).find(
        (c: Record<string, unknown>) =>
          String(c.type || 'expense') === kind &&
          newCategoryName(String(c.name || ''), kind).toLowerCase() === name.toLowerCase()
      );
      if (target) {
        await api.deleteCategory(Number(target.id), kind);
      }
    },

    async saveAlerts(a) {
      await api.updateNotificationPreferences({
        budget_alerts: a.spending,
        savings_alerts: a.spending,
        unusual_spending_alerts: a.spending,
        recurring_alerts: a.bills,
        group_updates: a.groups,
        pending_reminders: a.groups,
        settlement_updates: a.groups,
      });
    },

    async getFullAlerts() {
      const p = await api.getNotificationPreferences();
      return {
        pending_reminders: Boolean(p?.pending_reminders ?? true),
        budget_alerts: Boolean(p?.budget_alerts ?? true),
        savings_alerts: Boolean(p?.savings_alerts ?? true),
        unusual_spending_alerts: Boolean(p?.unusual_spending_alerts ?? true),
        recurring_alerts: Boolean(p?.recurring_alerts ?? true),
        group_updates: Boolean(p?.group_updates ?? true),
        settlement_updates: Boolean(p?.settlement_updates ?? true),
      };
    },

    async saveFullAlerts(prefs) {
      await api.updateNotificationPreferences(prefs);
    },

    async getNotificationsFiltered(params = {}) {
      const raw = await api.getNotifications(params);
      return (Array.isArray(raw) ? raw : []).map(mapNoticeRow);
    },

    async markNoticeRead(id) {
      await api.markNotificationRead(Number(id));
    },

    async markNoticesRead() {
      await api.markAllNotificationsRead();
    },

    async deleteNotice(id) {
      await api.deleteNotification(Number(id));
    },

    async clearReadNotices() {
      await api.clearReadNotifications();
    },

    async getUnusualAlerts() {
      return (await api.getUnusualSpendingAlerts()) || [];
    },

    async dismissUnusualAlert(id) {
      await api.dismissUnusualSpendingAlert(id);
    },

    async saveProfile(p) {
      const symbol = CODE_TO_SYMBOL[p.currency] || '₹';
      const langCode = p.language === 'हिंदी' ? 'hi' : p.language === 'Español' ? 'es' : 'en';
      await api.updateProfile({
        full_name: p.name.trim(),
        phone: p.phone?.trim() || null,
        currency: symbol,
        language: langCode,
      });
      localStorage.setItem('budget_buddy_currency', symbol);
      localStorage.setItem('budget_buddy_lang', langCode);
    },

    async changePassword(current, next) {
      await api.changePassword({ current_password: current, new_password: next });
    },

    async getSessions() {
      return (await api.getSessions()) || [];
    },

    async revokeSession(sessionId) {
      await api.revokeSession(sessionId);
    },

    async signOutOtherDevices() {
      await api.revokeOtherSessions();
    },

    async getAccountActivity(page = 1, limit = 30, category = '') {
      const res = await api.getAccountActivity(page, limit, category);
      return Array.isArray(res) ? res : res?.items || res?.activities || [];
    },

    async exportExcel(range: Range) {
      return await this.exportReport('excel', 'all', range);
    },

    async exportReport(format: 'pdf' | 'excel' | 'csv', scope: Scope, range: Range) {
      const token = localStorage.getItem('budget_buddy_token');
      const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
      const mode = scope === 'mine' ? 'personal' : scope.startsWith('group:') ? 'groups' : 'combined';
      const qs = new URLSearchParams({
        period: 'custom',
        mode,
        start_date: range.from,
        end_date: range.to,
      });
      if (scope.startsWith('group:')) {
        qs.set('group_id', scope.slice(6));
      }
      const cur = localStorage.getItem('budget_buddy_currency') || '';
      if (cur) qs.set('currency', cur);
      const url = `${api.baseUrl}/api/reports/export/${format}?${qs.toString()}`;
      const resp = await fetch(url, { method: 'GET', credentials: 'include', headers });
      if (!resp.ok) throw new Error(`Failed to export ${format.toUpperCase()} report`);
      return await resp.blob();
    },

    async getGroupValidations(groupId) {
      const res = await pillarReq<{ validations?: import('./client').GroupBillValidationSummary[] }>(
        `/api/pillars/groups/${Number(groupId)}/validations`
      );
      return res.validations || [];
    },

    async validateGroupBill(groupId, expenseId, input) {
      await pillarReq(`/api/pillars/groups/${Number(groupId)}/expenses/${Number(expenseId)}/validate`, {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async getRentPool(groupId) {
      const res = await pillarReq<{ pool: import('./client').RentPoolInfo | null }>(
        `/api/pillars/groups/${Number(groupId)}/rent-pool`
      );
      return res.pool ?? null;
    },

    async saveRentPool(groupId, input) {
      const res = await pillarReq<{ pool: import('./client').RentPoolInfo }>(
        `/api/pillars/groups/${Number(groupId)}/rent-pool`,
        { method: 'POST', body: JSON.stringify(input) }
      );
      return res.pool;
    },

    async contributeRentPool(groupId, poolId, input) {
      const res = await pillarReq<{ pool: import('./client').RentPoolInfo }>(
        `/api/pillars/groups/${Number(groupId)}/rent-pool/${poolId}/contribute`,
        { method: 'POST', body: JSON.stringify(input) }
      );
      return res.pool;
    },

    async getWelfareGuardrail() {
      return await pillarReq<import('./client').WelfareGuardrail>('/api/pillars/welfare');
    },

    async updateWelfareGuardrail(input) {
      return await pillarReq<import('./client').WelfareGuardrail>('/api/pillars/welfare', {
        method: 'PUT',
        body: JSON.stringify(input),
      });
    },

    async getActivationMilestones() {
      return await pillarReq<import('./client').ActivationMilestones>('/api/pillars/activation');
    },

    async getSupportTickets() {
      const res = await pillarReq<{ tickets?: import('./client').SupportTicketItem[] }>('/api/pillars/support');
      return res.tickets || [];
    },

    async createSupportTicket(input) {
      return await pillarReq<import('./client').SupportTicketItem>('/api/pillars/support', {
        method: 'POST',
        body: JSON.stringify(input),
      });
    },

    async getNotificationChannels() {
      return await pillarReq<import('./client').NotificationChannelsInfo>('/api/notifications/channels');
    },

    async registerDeviceToken(fcmToken, platform = 'web', deviceName) {
      await pillarReq('/api/notifications/devices', {
        method: 'POST',
        body: JSON.stringify({ fcm_token: fcmToken, platform, device_name: deviceName }),
      });
    },

    async getMasterReport(month, year) {
      // Strictly validate active user session from server before returning private financial statement
      await api.getMe();
      const qs = new URLSearchParams();
      if (month !== undefined) qs.set('month', String(month));
      if (year !== undefined) qs.set('year', String(year));
      const token = localStorage.getItem('budget_buddy_token');
      const headers: Record<string, string> = {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const resp = await fetch(`${api.baseUrl}/api/reports/master${suffix}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers,
      });
      const body = await resp.json().catch(() => ({}));
      if (resp.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('finmate-session-revoked'));
      }
      if (!resp.ok) {
        const defaultMsg =
          resp.status === 401 || resp.status === 403
            ? `Session verification failed (${resp.status})`
            : `Monthly report generation failed (${resp.status})`;
        throw new Error(String((body as { detail?: string }).detail || defaultMsg));
      }
      return body as import('./client').MasterReportData;
    },

    async downloadMasterReportPdf(month, year) {
      await api.getMe();
      const qs = new URLSearchParams();
      if (month !== undefined) qs.set('month', String(month));
      if (year !== undefined) qs.set('year', String(year));
      const token = localStorage.getItem('budget_buddy_token');
      const headers: Record<string, string> = {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const resp = await fetch(`${api.baseUrl}/api/reports/master/export/pdf${suffix}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers,
      });
      if (resp.status === 401 && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('finmate-session-revoked'));
      }
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(String((body as { detail?: string }).detail || 'Unable to download Master Report PDF'));
      }
      return await resp.blob();
    },

    async getAdminOverview() {
      await api.getMe();
      return await adminReq<import('./client').AdminOverviewData>('/api/admin/overview');
    },

    async getAdminIntegrations() {
      return await adminReq<import('./client').AdminIntegrationItem[]>('/api/admin/integrations');
    },

    async updateAdminIntegration(providerKey, input) {
      return await adminReq<import('./client').AdminIntegrationItem>(
        `/api/admin/integrations/${encodeURIComponent(providerKey)}`,
        { method: 'PUT', body: JSON.stringify(input) }
      );
    },

    async testAdminIntegration(providerKey) {
      return await adminReq<{ provider_key: string; ok: boolean; status: string; detail: string }>(
        `/api/admin/integrations/${encodeURIComponent(providerKey)}/test`,
        { method: 'POST' }
      );
    },

    async getAdminUsers(search = '', role = 'all') {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (role && role !== 'all') qs.set('role', role);
      const s = qs.toString() ? `?${qs.toString()}` : '';
      return await adminReq<import('./client').AdminUserItem[]>(`/api/admin/users${s}`);
    },

    async setAdminUserStatus(userId, isActive) {
      return await adminReq<{ id: number; is_active: boolean }>(`/api/admin/users/${userId}/status`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: isActive }),
      });
    },

    async setAdminUserRole(userId, isAdmin) {
      return await adminReq<{ id: number; is_admin: boolean }>(`/api/admin/users/${userId}/role`, {
        method: 'PUT',
        body: JSON.stringify({ is_admin: isAdmin }),
      });
    },

    async revokeAdminUserSessions(userId) {
      return await adminReq<{ revoked_count: number }>(`/api/admin/users/${userId}/revoke-sessions`, {
        method: 'POST',
      });
    },

    async getAdminGroups() {
      return await adminReq<import('./client').AdminGroupItem[]>('/api/admin/groups');
    },

    async getAdminSupportTickets() {
      return await adminReq<import('./client').AdminSupportTicketItem[]>('/api/admin/support-tickets');
    },

    async updateAdminSupportTicket(ticketId, status) {
      return await adminReq<{ id: number; status: string }>(`/api/admin/support-tickets/${ticketId}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
    },

    async getAdminAuditLogs() {
      return await adminReq<import('./client').AdminAuditData>('/api/admin/audit-logs');
    },

    async triggerAdminMasterReport(force = false) {
      return await adminReq<{ ran: boolean; date: string; sent: number; report_month?: string }>(
        `/api/admin/master-report/dispatch?force=${force ? 'true' : 'false'}`,
        { method: 'POST' }
      );
    },
  };
}
