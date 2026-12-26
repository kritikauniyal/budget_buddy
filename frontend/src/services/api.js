import { getApiBaseUrl } from "../lib/appConfig";

const API_BASE_URL = getApiBaseUrl();

// Standard request helper with JSON parsing, HTTP-only cookie support, and error handling
async function request(endpoint, options = {}) {
  const token = localStorage.getItem("budget_buddy_token");
  const headers = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const url = `${API_BASE_URL}${endpoint}`;
  let response;
  try {
    response = await fetch(url, {
      credentials: "include",
      ...options,
      headers,
    });
  } catch {
    const netErr = new Error(
      import.meta.env.PROD
        ? "Unable to connect to the backend server. Please verify your connection or try refreshing."
        : "Backend server is not running on port 8000. Please start your backend using 'python run.py' in the backend folder."
    );
    netErr.isNetwork = true;
    throw netErr;
  }

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    if (
      response.status === 401 &&
      typeof window !== "undefined" &&
      localStorage.getItem("budget_buddy_token") &&
      !endpoint.includes("/api/auth/login") &&
      !endpoint.includes("/api/auth/register") &&
      !endpoint.includes("/api/auth/google")
    ) {
      window.dispatchEvent(new CustomEvent("finmate-session-revoked", { detail: { detail: errorData.detail || "Session expired or revoked" } }));
    }
    throw new Error(errorData.detail || `Request failed with status ${response.status}`);
  }

  return response.json();
}

export const api = {
  baseUrl: API_BASE_URL,

  // System Health
  checkHealth: async () => {
    try {
      return await request("/api/health");
    } catch (error) {
      return {
        status: "error",
        api: "disconnected",
        database: "unknown",
        app_name: "FinMate",
        environment: "offline"
      };
    }
  },

  // Authentication API
  login: async (credentials) => {
    return await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(credentials),
    });
  },

  register: async (userData) => {
    return await request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(userData),
    });
  },

  getGoogleConfig: async () => {
    return await request("/api/auth/google/config");
  },

  googleLogin: async (idToken, invitationToken = null) => {
    return await request("/api/auth/google", {
      method: "POST",
      body: JSON.stringify({
        id_token: idToken,
        ...(invitationToken ? { invitation_token: invitationToken } : {}),
      }),
    });
  },

  getMe: async () => {
    return await request("/api/auth/me");
  },

  logout: async () => {
    return await request("/api/auth/logout", {
      method: "POST",
    });
  },

  updateProfile: async (data) => {
    return await request("/api/auth/profile", {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  changePassword: async (data) => {
    return await request("/api/auth/change-password", {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  forgotPassword: async (email) => {
    return await request("/api/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  resetPassword: async (email, resetToken, newPassword) => {
    return await request("/api/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({
        email,
        reset_token: resetToken,
        new_password: newPassword,
      }),
    });
  },

  // Dashboard API
  getDashboard: async (period = "this_month", startDate = "", endDate = "") => {
    const parts = [`period=${encodeURIComponent(period)}`];
    if (startDate) parts.push(`start_date=${encodeURIComponent(startDate)}`);
    if (endDate) parts.push(`end_date=${encodeURIComponent(endDate)}`);
    return await request(`/api/dashboard?${parts.join("&")}`);
  },

  getDashboardSummary: async (period = "this_month", startDate = "", endDate = "") => {
    const parts = [`period=${encodeURIComponent(period)}`];
    if (startDate) parts.push(`start_date=${encodeURIComponent(startDate)}`);
    if (endDate) parts.push(`end_date=${encodeURIComponent(endDate)}`);
    return await request(`/api/dashboard/summary?${parts.join("&")}`);
  },

  getRecentTransactions: async (limit = 10) => {
    return await request(`/api/dashboard/recent-transactions?limit=${limit}`);
  },

  getMonthlyAnalytics: async () => {
    return await request("/api/dashboard/monthly-analytics");
  },

  getCategoryAnalytics: async (period = "this_month") => {
    return await request(`/api/dashboard/category-analytics?period=${encodeURIComponent(period)}`);
  },

  getUnusualSpendingAlerts: async () => {
    return await request("/api/dashboard/unusual-spending-alerts");
  },

  dismissUnusualSpendingAlert: async (alertId) => {
    return await request(`/api/dashboard/unusual-spending-alerts/${alertId}/dismiss`, {
      method: "POST",
    });
  },

  // Unified Transactions Ledger API
  getTransactions: async (params = {}) => {
    const q = [];
    if (params.type_filter) q.push(`type_filter=${encodeURIComponent(params.type_filter)}`);
    if (params.payment_method) q.push(`payment_method=${encodeURIComponent(params.payment_method)}`);
    if (params.search) q.push(`search=${encodeURIComponent(params.search)}`);
    if (params.page) q.push(`page=${params.page}`);
    if (params.limit) q.push(`limit=${params.limit}`);
    const qs = q.length > 0 ? `?${q.join("&")}` : "";
    return await request(`/api/transactions${qs}`);
  },

  // Incomes API
  getIncomes: async (search = "") => {
    const q = search ? `?search=${encodeURIComponent(search)}` : "";
    return await request(`/api/incomes${q}`);
  },

  addIncome: async (incomeData) => {
    return await request("/api/incomes", {
      method: "POST",
      body: JSON.stringify(incomeData),
    });
  },

  updateIncome: async (id, incomeData) => {
    return await request(`/api/incomes/${id}`, {
      method: "PUT",
      body: JSON.stringify(incomeData),
    });
  },

  deleteIncome: async (id) => {
    return await request(`/api/incomes/${id}`, {
      method: "DELETE",
    });
  },

  // Expenses API
  uploadReceipt: async (file) => {
    const token = localStorage.getItem("budget_buddy_token");
    const formData = new FormData();
    formData.append("file", file);

    const headers = {};
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    const url = `${API_BASE_URL}/api/upload/receipt`;
    const response = await fetch(url, {
      method: "POST",
      credentials: "include",
      headers,
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.detail || "Failed to upload receipt proof");
    }

    return response.json();
  },

  getExpenses: async (params = {}) => {
    const queryParts = [];
    if (params.category) queryParts.push(`category=${encodeURIComponent(params.category)}`);
    if (params.payment_method) queryParts.push(`payment_method=${encodeURIComponent(params.payment_method)}`);
    if (params.search) queryParts.push(`search=${encodeURIComponent(params.search)}`);
    const qs = queryParts.length > 0 ? `?${queryParts.join("&")}` : "";
    return await request(`/api/expenses${qs}`);
  },

  addExpense: async (expenseData, idempotencyKey = null) => {
    const key = idempotencyKey || expenseData?.client_request_id;
    return await request("/api/expenses", {
      method: "POST",
      headers: key ? { "Idempotency-Key": key } : {},
      body: JSON.stringify(expenseData),
    });
  },

  updateExpense: async (id, expenseData) => {
    return await request(`/api/expenses/${id}`, {
      method: "PUT",
      body: JSON.stringify(expenseData),
    });
  },

  deleteExpense: async (id) => {
    return await request(`/api/expenses/${id}`, {
      method: "DELETE",
    });
  },

  // Categories API
  getCategories: async () => {
    return await request("/api/categories");
  },

  addCategory: async (categoryData) => {
    return await request("/api/categories", {
      method: "POST",
      body: JSON.stringify(categoryData),
    });
  },

  deleteCategory: async (id, type = "expense") => {
    return await request(`/api/categories/${id}?type=${type}`, {
      method: "DELETE",
    });
  },

  // Budgets API
  getBudgets: async (month, year) => {
    const parts = [];
    if (month) parts.push(`month=${month}`);
    if (year) parts.push(`year=${year}`);
    const qs = parts.length > 0 ? `?${parts.join("&")}` : "";
    return await request(`/api/budgets${qs}`);
  },

  saveBudget: async (budgetData) => {
    return await request("/api/budgets", {
      method: "POST",
      body: JSON.stringify(budgetData),
    });
  },

  deleteBudget: async (budgetId) => {
    return await request(`/api/budgets/${budgetId}`, {
      method: "DELETE",
    });
  },

  deleteCategoryBudget: async (categoryId, month, year) => {
    const parts = [];
    if (month) parts.push(`month=${month}`);
    if (year) parts.push(`year=${year}`);
    const qs = parts.length > 0 ? `?${parts.join("&")}` : "";
    return await request(`/api/budgets/category/${categoryId}${qs}`, {
      method: "DELETE",
    });
  },

  // Savings Goals API
  getSavingsGoals: async () => {
    return await request("/api/savings");
  },

  createSavingsGoal: async (data) => {
    return await request("/api/savings", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  updateSavingsGoal: async (id, data) => {
    return await request(`/api/savings/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  deleteSavingsGoal: async (id) => {
    return await request(`/api/savings/${id}`, {
      method: "DELETE",
    });
  },

  depositSavingsGoal: async (id, amount, note = "") => {
    return await request(`/api/savings/${id}/deposit`, {
      method: "POST",
      body: JSON.stringify({ amount, note }),
    });
  },

  withdrawSavingsGoal: async (id, amount, note = "") => {
    return await request(`/api/savings/${id}/withdraw`, {
      method: "POST",
      body: JSON.stringify({ amount, note }),
    });
  },

  getSavingsGoalHistory: async (id) => {
    return await request(`/api/savings/${id}/history`);
  },

  // Duplicate Expense Checks
  checkPersonalDuplicate: async (data) => {
    return await request("/api/expenses/check-duplicate", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  checkGroupDuplicate: async (groupId, data) => {
    return await request(`/api/groups/${groupId}/expenses/check-duplicate`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  // Account Security Sessions & Activity Logs
  getSessions: async () => {
    return await request("/api/auth/sessions");
  },

  revokeSession: async (sessionId) => {
    return await request(`/api/auth/sessions/${sessionId}/revoke`, {
      method: "POST",
    });
  },

  revokeOtherSessions: async () => {
    return await request("/api/auth/sessions/revoke-others", {
      method: "POST",
    });
  },

  getAccountActivity: async (page = 1, limit = 30, categoryFilter = "") => {
    const qs = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (categoryFilter) qs.set("category_filter", categoryFilter);
    return await request(`/api/auth/activity?${qs.toString()}`);
  },

  deleteReceipt: async (receiptUrl) => {
    const filename = String(receiptUrl || "").split("?")[0].split("/").pop();
    if (!filename) return;
    return await request(`/api/upload/receipts/${encodeURIComponent(filename)}`, {
      method: "DELETE",
    });
  },

  getAuthorizedReceiptUrl: (receiptUrl, download = false) => {
    if (!receiptUrl) return "";
    const token = localStorage.getItem("budget_buddy_token") || "";
    const sep = receiptUrl.includes("?") ? "&" : "?";
    const parts = [];
    if (token) parts.push(`token=${encodeURIComponent(token)}`);
    if (download) parts.push("download=1");
    return parts.length > 0 ? `${API_BASE_URL}${receiptUrl}${sep}${parts.join("&")}` : `${API_BASE_URL}${receiptUrl}`;
  },

  // Group Inbox API
  getGroupInbox: async (statusFilter = "", groupId = null) => {
    const parts = [];
    if (statusFilter) parts.push(`status_filter=${encodeURIComponent(statusFilter)}`);
    if (groupId) parts.push(`group_id=${encodeURIComponent(groupId)}`);
    const qs = parts.length > 0 ? `?${parts.join("&")}` : "";
    return await request(`/api/group-inbox${qs}`);
  },

  submitGroupExpense: async (data) => {
    return await request("/api/group-inbox", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  approveGroupExpense: async (id) => {
    return await request(`/api/group-inbox/${id}/approve`, {
      method: "POST",
    });
  },

  rejectGroupExpense: async (id, reason) => {
    return await request(`/api/group-inbox/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    });
  },

  // Reports API (supports Personal, Groups, Combined + Daily/Monthly/Yearly/Custom + Filters)
  _buildReportQs: (optsOrPeriod = "this_month", startDate = "", endDate = "", includeToken = false) => {
    const opts =
      typeof optsOrPeriod === "object" && optsOrPeriod !== null
        ? optsOrPeriod
        : { period: optsOrPeriod, startDate, endDate };
    const parts = [`period=${encodeURIComponent(opts.period || "this_month")}`];
    if (opts.mode) parts.push(`mode=${encodeURIComponent(opts.mode)}`);
    if (opts.month) parts.push(`month=${encodeURIComponent(opts.month)}`);
    if (opts.year) parts.push(`year=${encodeURIComponent(opts.year)}`);
    if (opts.startDate) parts.push(`start_date=${encodeURIComponent(opts.startDate)}`);
    if (opts.endDate) parts.push(`end_date=${encodeURIComponent(opts.endDate)}`);
    if (opts.groupId) parts.push(`group_id=${encodeURIComponent(opts.groupId)}`);
    if (opts.category) parts.push(`category=${encodeURIComponent(opts.category)}`);
    if (opts.paymentMethod) parts.push(`payment_method=${encodeURIComponent(opts.paymentMethod)}`);
    const cur = opts.currency || localStorage.getItem("budget_buddy_currency") || "";
    if (cur) parts.push(`currency=${encodeURIComponent(cur)}`);
    if (includeToken) {
      const token = localStorage.getItem("budget_buddy_token") || "";
      if (token) parts.push(`token=${encodeURIComponent(token)}`);
    }
    return parts.join("&");
  },

  getReportData: async (optsOrPeriod = "this_month", startDate = "", endDate = "") => {
    const qs = api._buildReportQs(optsOrPeriod, startDate, endDate, false);
    return await request(`/api/reports/data?${qs}`);
  },

  getReportCsvUrl: (optsOrPeriod = "this_month", startDate = "", endDate = "") => {
    const qs = api._buildReportQs(optsOrPeriod, startDate, endDate, true);
    return `${API_BASE_URL}/api/reports/export/csv?${qs}`;
  },

  getReportExcelUrl: (optsOrPeriod = "this_month", startDate = "", endDate = "") => {
    const qs = api._buildReportQs(optsOrPeriod, startDate, endDate, true);
    return `${API_BASE_URL}/api/reports/export/excel?${qs}`;
  },

  getReportPdfUrl: (optsOrPeriod = "this_month", startDate = "", endDate = "") => {
    const qs = api._buildReportQs(optsOrPeriod, startDate, endDate, true);
    return `${API_BASE_URL}/api/reports/export/pdf?${qs}`;
  },

  downloadReportFile: async (format = "pdf", opts = {}) => {
    const cleanFmt = String(format || "pdf").toLowerCase();
    const qs = api._buildReportQs(opts, "", "", false);
    const token = localStorage.getItem("budget_buddy_token");
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    const url = `${API_BASE_URL}/api/reports/export/${cleanFmt}?${qs}`;

    const response = await fetch(url, {
      method: "GET",
      credentials: "include",
      headers,
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      throw new Error(errJson.detail || `Failed to export ${cleanFmt.toUpperCase()} report`);
    }

    const blob = await response.blob();
    const cd = response.headers.get("Content-Disposition") || "";
    const match = cd.match(/filename=([^;]+)/i);
    const ext = cleanFmt === "excel" ? "xlsx" : cleanFmt;
    const filename = (match && match[1].replace(/["']/g, "").trim()) || `finmate_${opts.mode || "personal"}_report.${ext}`;

    const blobUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
    return filename;
  },

  // Notifications API
  getNotifications: async (params = {}) => {
    const parts = [];
    if (params.unreadOnly) parts.push("unread_only=true");
    if (params.typeFilter) parts.push(`type_filter=${encodeURIComponent(params.typeFilter)}`);
    if (params.page) parts.push(`page=${params.page}`);
    if (params.limit) parts.push(`limit=${params.limit}`);
    const qs = parts.length > 0 ? `?${parts.join("&")}` : "";
    return await request(`/api/notifications${qs}`);
  },

  getUnreadNotificationCount: async () => {
    return await request("/api/notifications/unread-count");
  },

  getNotificationPreferences: async () => {
    return await request("/api/notifications/preferences");
  },

  updateNotificationPreferences: async (prefs) => {
    return await request("/api/notifications/preferences", {
      method: "PUT",
      body: JSON.stringify(prefs),
    });
  },

  markNotificationRead: async (id) => {
    return await request(`/api/notifications/${id}/read`, {
      method: "PUT",
    });
  },

  markAllNotificationsRead: async () => {
    return await request("/api/notifications/read-all", {
      method: "PUT",
    });
  },

  deleteNotification: async (id) => {
    return await request(`/api/notifications/${id}`, {
      method: "DELETE",
    });
  },

  clearReadNotifications: async () => {
    return await request("/api/notifications/clear-read", {
      method: "DELETE",
    });
  },

  // =====================================================================
  // GROUP EXPENSE SHARING & INVITATIONS API
  // =====================================================================

  getGroups: async () => {
    return await request("/api/groups");
  },

  getGroup: async (id) => {
    return await request(`/api/groups/${id}`);
  },

  createGroup: async (data) => {
    return await request("/api/groups", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  updateGroup: async (id, data) => {
    return await request(`/api/groups/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  deleteGroup: async (id) => {
    return await request(`/api/groups/${id}`, {
      method: "DELETE",
    });
  },

  getGroupMembers: async (groupId) => {
    return await request(`/api/groups/${groupId}/members`);
  },

  removeGroupMember: async (groupId, userId) => {
    return await request(`/api/groups/${groupId}/members/${userId}`, {
      method: "DELETE",
    });
  },

  getGroupDashboard: async (groupId) => {
    return await request(`/api/groups/${groupId}/dashboard`);
  },

  getGroupExpenses: async (groupId) => {
    return await request(`/api/groups/${groupId}/expenses`);
  },

  addGroupExpense: async (groupId, data, idempotencyKey = null) => {
    const key = idempotencyKey || data?.client_request_id;
    return await request(`/api/groups/${groupId}/expenses`, {
      method: "POST",
      headers: key ? { "Idempotency-Key": key } : {},
      body: JSON.stringify(data),
    });
  },

  deleteGroupExpense: async (groupId, expenseId) => {
    return await request(`/api/groups/${groupId}/expenses/${expenseId}`, {
      method: "DELETE",
    });
  },

  confirmGroupExpense: async (groupId, expenseId, data) => {
    return await request(`/api/groups/${groupId}/expenses/${expenseId}/confirm`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  updateGroupExpense: async (groupId, expenseId, data) => {
    return await request(`/api/groups/${groupId}/expenses/${expenseId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  cancelPendingGroupExpense: async (groupId, expenseId) => {
    return await request(`/api/groups/${groupId}/expenses/${expenseId}/cancel`, {
      method: "POST",
    });
  },

  approvePendingGroupExpense: async (groupId, expenseId) => {
    return await request(`/api/groups/${groupId}/expenses/${expenseId}/approve`, {
      method: "POST",
    });
  },

  rejectPendingGroupExpense: async (groupId, expenseId, note = "") => {
    return await request(`/api/groups/${groupId}/expenses/${expenseId}/reject`, {
      method: "POST",
      body: JSON.stringify(note ? { note } : {}),
    });
  },

  getPendingExpensesSummary: async () => {
    return await request("/api/groups/pending/summary");
  },

  getPendingExpenseReminders: async (groupId, expenseId) => {
    return await request(`/api/groups/${groupId}/expenses/${expenseId}/reminders`);
  },

  getGroupBalances: async (groupId) => {
    return await request(`/api/groups/${groupId}/balances`);
  },

  recordGroupSettlement: async (groupId, data, idempotencyKey = null) => {
    const key = idempotencyKey || data?.client_request_id;
    return await request(`/api/groups/${groupId}/settle`, {
      method: "POST",
      headers: key ? { "Idempotency-Key": key } : {},
      body: JSON.stringify(data),
    });
  },

  confirmGroupSettlement: async (groupId, settlementId) => {
    return await request(`/api/groups/${groupId}/settlements/${settlementId}/confirm`, {
      method: "POST",
    });
  },

  cancelGroupSettlement: async (groupId, settlementId) => {
    return await request(`/api/groups/${groupId}/settlements/${settlementId}/cancel`, {
      method: "POST",
    });
  },

  getGroupSettlements: async (groupId) => {
    return await request(`/api/groups/${groupId}/settlements`);
  },

  inviteGroupMembers: async (groupId, data) => {
    return await request(`/api/invitations/group/${groupId}/invite`, {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  getGroupInvitations: async (groupId) => {
    return await request(`/api/invitations/group/${groupId}`);
  },

  getEligibleFriendsToInvite: async (groupId, search = "") => {
    return await request(
      `/api/invitations/group/${groupId}/eligible-friends${
        search ? `?search=${encodeURIComponent(search)}` : ""
      }`
    );
  },

  joinAsGuest: async (token, guestData) => {
    return await request(`/api/invitations/${token}/guest-join`, {
      method: "POST",
      body: JSON.stringify(guestData),
    });
  },

  restoreGuestAccess: async (data) => {
    return await request("/api/invitations/guest/restore", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  createGuestRestoreLink: async (groupId, userId) => {
    return await request(`/api/invitations/group/${groupId}/members/${userId}/restore-link`, {
      method: "POST",
    });
  },

  getGroupShareLink: async (groupId) => {
    return await request(`/api/invitations/group/${groupId}/link`, {
      method: "POST",
    });
  },

  getMyPendingInvitations: async () => {
    return await request("/api/invitations/pending");
  },

  inspectInvitation: async (token) => {
    return await request(`/api/invitations/${token}`);
  },

  acceptInvitation: async (token) => {
    return await request(`/api/invitations/${token}/accept`, {
      method: "POST",
    });
  },

  declineInvitation: async (token) => {
    return await request(`/api/invitations/${token}/decline`, {
      method: "POST",
    });
  },

  rejectInvitation: async (token) => {
    return await request(`/api/invitations/${token}/reject`, {
      method: "POST",
    });
  },

  cancelInvitation: async (invitationId) => {
    return await request(`/api/invitations/${invitationId}`, {
      method: "DELETE",
    });
  },

  cancelInvitationByToken: async (token) => {
    return await request(`/api/invitations/${token}/cancel`, {
      method: "POST",
    });
  },

  // Recurring Expenses
  getRecurringExpenses: async () => {
    return await request("/api/recurring");
  },

  createRecurringExpense: async (data) => {
    return await request("/api/recurring", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  deleteRecurringExpense: async (id) => {
    return await request(`/api/recurring/${id}`, {
      method: "DELETE",
    });
  },

  logRecurringExpenseNow: async (id) => {
    return await request(`/api/recurring/${id}/log-now`, {
      method: "POST",
    });
  },

  updateRecurringExpense: async (id, data) => {
    return await request(`/api/recurring/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  pauseRecurringExpense: async (id) => {
    return await request(`/api/recurring/${id}/pause`, { method: "POST" });
  },

  resumeRecurringExpense: async (id) => {
    return await request(`/api/recurring/${id}/resume`, { method: "POST" });
  },

  cancelRecurringExpense: async (id) => {
    return await request(`/api/recurring/${id}/cancel`, { method: "POST" });
  },

  getRecurringHistory: async (id) => {
    return await request(`/api/recurring/${id}/history`);
  },

  getAllRecurringExecutions: async () => {
    return await request("/api/recurring/executions");
  },
};


export default api;
