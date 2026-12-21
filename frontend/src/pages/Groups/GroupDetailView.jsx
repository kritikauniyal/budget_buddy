import React, { useState, useEffect } from "react";
import {
  ArrowLeft,
  Users,
  Plus,
  RefreshCw,
  Wallet,
  Receipt,
  UserPlus,
  CheckCircle2,
  Trash2,
  Settings,
  Calendar,
  AlertCircle,
  Share2,
  Copy,
  Check,
  TrendingDown,
  TrendingUp,
  Tag,
  KeyRound,
  MessageSquare,
  FileText,
  X,
  Clock,
  AlertTriangle,
  Ban
} from "lucide-react";
import { CategoryIcon } from "../../utils/icons";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid
} from "recharts";
import api from "../../services/api";
import AddGroupExpenseModal from "./AddGroupExpenseModal";
import InviteMembersModal from "./InviteMembersModal";
import RecordSettlementModal from "./RecordSettlementModal";
import { confirmDelete, showError, showSuccess } from "../../utils/swal";

const TABS = [
  { id: "expenses", label: "Expenses Inbox" },
  { id: "balances", label: "Balances" },
  { id: "overview", label: "Overview" },
  { id: "members", label: "Members" },
  { id: "activity", label: "Activity" },
  { id: "reports", label: "Reports" },
  { id: "settings", label: "Settings" },
];

export default function GroupDetailView({
  groupId,
  currentUser,
  onBack,
  externalAddTrigger,
  initialTab = "expenses",
  initialPendingExpenseId = null,
  onPendingHandled = null
}) {
  const [activeTab, setActiveTab] = useState(initialTab || "expenses");
  const [group, setGroup] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [members, setMembers] = useState([]);
  const [balancesData, setBalancesData] = useState(null);
  const [settlements, setSettlements] = useState([]);
  const [invitations, setInvitations] = useState([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  // Modals
  const [showAddExpense, setShowAddExpense] = useState(false);
  const [confirmingExpense, setConfirmingExpense] = useState(null);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showSettleModal, setShowSettleModal] = useState(false);
  const [settlePreload, setSettlePreload] = useState({ payerId: null, receiverId: null, amount: "" });
  const [viewingReceiptUrl, setViewingReceiptUrl] = useState(null);

  const getUserInitials = (name = "") => {
    const parts = name.trim().split(" ");
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return name.slice(0, 2).toUpperCase() || "MB";
  };

  useEffect(() => {
    if (externalAddTrigger) {
      setShowAddExpense(true);
    }
  }, [externalAddTrigger]);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  const loadAllGroupData = async () => {
    setRefreshing(true);
    setError("");
    try {
      const [grp, dash, expList, memList, balData, setlList, invList] = await Promise.all([
        api.getGroup(groupId),
        api.getGroupDashboard(groupId),
        api.getGroupExpenses(groupId),
        api.getGroupMembers(groupId),
        api.getGroupBalances(groupId),
        api.getGroupSettlements(groupId),
        api.getGroupInvitations(groupId).catch(() => []),
      ]);

      setGroup(grp);
      setDashboard(dash);
      setExpenses(expList || []);
      setMembers(memList || []);
      setBalancesData(balData);
      setSettlements(setlList || []);
      setInvitations(invList || []);
    } catch (err) {
      setError(err.message || "Failed to load group details.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (groupId) {
      loadAllGroupData();
    }
  }, [groupId]);

  useEffect(() => {
    if (initialPendingExpenseId && expenses.length > 0) {
      const target = expenses.find(
        (ex) => ex.id === Number(initialPendingExpenseId) && ex.status === "pending_amount"
      );
      if (target) {
        setActiveTab("expenses");
        setConfirmingExpense(target);
        setShowAddExpense(true);
        if (onPendingHandled) onPendingHandled();
      }
    }
  }, [initialPendingExpenseId, expenses]);

  // Dynamic sync: refresh on window focus and periodically so admin sees guest acceptance immediately
  useEffect(() => {
    if (!groupId) return;
    const onFocus = () => loadAllGroupData();
    window.addEventListener("focus", onFocus);

    const interval = setInterval(() => {
      if (document.visibilityState === "visible" && (activeTab === "members" || activeTab === "expenses" || activeTab === "overview")) {
        loadAllGroupData();
      }
    }, 10000);

    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(interval);
    };
  }, [groupId, activeTab]);

  const handleGenerateRestoreLink = async (userId, memberName) => {
    try {
      const res = await api.createGuestRestoreLink(groupId, userId);
      const link = `${window.location.origin}/invite/${res.token}`;
      await navigator.clipboard.writeText(link).catch(() => {});
      await loadAllGroupData();
      showSuccess(
        `Restore link copied for ${memberName}`,
        "Share this fresh WhatsApp link with them to restore guest access."
      );
    } catch (err) {
      showError("Could not generate restore link", err.message);
    }
  };

  const handleDeleteExpense = async (expenseId) => {
    const isConfirmed = await confirmDelete({
      title: "Delete Group Expense?",
      text: "This group expense and all member split calculations will be permanently deleted.",
      confirmButtonText: "Yes, delete"
    });
    if (!isConfirmed) return;

    try {
      await api.deleteGroupExpense(groupId, expenseId);
      await loadAllGroupData();
      showSuccess("Group expense deleted!");
    } catch (err) {
      showError("Failed to delete expense", err.message);
    }
  };

  const handleCancelPendingExpense = async (expense) => {
    const ok = await confirmDelete({
      title: `Cancel "${expense.title}"?`,
      text: "This pending expense will be cancelled and automatic reminders will stop.",
      confirmButtonText: "Yes, cancel expense"
    });
    if (!ok) return;
    try {
      await api.cancelPendingGroupExpense(groupId, expense.id);
      await loadAllGroupData();
      showSuccess("Pending expense cancelled", "Scheduled reminders have been stopped.");
    } catch (err) {
      showError("Could not cancel pending expense", err.message);
    }
  };

  const handleOpenSettleDebt = (debt) => {
    setSettlePreload({
      payerId: debt.from_user_id,
      receiverId: debt.to_user_id,
      amount: debt.amount,
    });
    setShowSettleModal(true);
  };

  const handleRemoveMember = async (userId, memberName) => {
    const isConfirmed = await confirmDelete({
      title: `Remove ${memberName}?`,
      text: `Are you sure you want to remove ${memberName} from this group?`,
      confirmButtonText: "Yes, remove"
    });
    if (!isConfirmed) return;

    try {
      await api.removeGroupMember(groupId, userId);
      await loadAllGroupData();
      showSuccess("Member removed successfully!");
    } catch (err) {
      showError("Failed to remove member", err.message);
    }
  };

  const handleDeleteGroup = async () => {
    const isConfirmed = await confirmDelete({
      title: `Permanently Delete '${group.name}'?`,
      text: "All shared group expenses, settlements, and member balances will be erased. This action cannot be undone.",
      confirmButtonText: "Yes, delete group"
    });
    if (!isConfirmed) return;

    try {
      await api.deleteGroup(groupId);
      showSuccess("Group deleted!");
      onBack();
    } catch (err) {
      showError("Failed to delete group", err.message);
    }
  };

  if (loading) {
    return (
      <div className="module-page">
        <div style={{ display: "grid", gap: "16px" }}>
          <div className="skeleton-panel">
            <div className="skeleton-line title" />
            <div className="skeleton-line subtitle" />
          </div>
          <div className="skeleton-cards-grid">
            <div className="skeleton-card"><div className="skeleton-line short" /><div className="skeleton-line amount" /></div>
            <div className="skeleton-card"><div className="skeleton-line short" /><div className="skeleton-line amount" /></div>
            <div className="skeleton-card"><div className="skeleton-line short" /><div className="skeleton-line amount" /></div>
          </div>
        </div>
      </div>
    );
  }

  if (error && !group) {
    return (
      <div style={{ padding: "30px", textAlign: "center" }}>
        <div className="auth-alert error" style={{ maxWidth: "500px", margin: "0 auto 20px" }}>
          <span>{error}</span>
        </div>
        <button className="secondary-button" onClick={onBack}>
          <ArrowLeft size={16} />
          <span>Back to Groups</span>
        </button>
      </div>
    );
  }

  const myNetBalance = dashboard ? dashboard.my_net_balance : 0;
  const isAdmin = group && group.my_role === "admin";
  const pendingExpenses = expenses.filter((ex) => ex.status === "pending_amount");
  const confirmedExpenses = expenses.filter((ex) => ex.status !== "pending_amount");

  return (
    <div className="group-detail-page">
      {/* Top Banner & Header */}
      <div className="group-header-card">
        <div className="group-header-top">
          <div className="group-header-left">
            <button
              onClick={onBack}
              className="group-back-btn"
              title="Back to all groups"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontSize: "1.35rem", fontWeight: 800, color: "#1e293b" }}>{group.name}</h2>
                <span style={{
                  padding: "3px 10px",
                  borderRadius: "20px",
                  fontSize: "0.74rem",
                  fontWeight: 700,
                  background: "#EEF2FF",
                  color: "#4F46E5",
                  textTransform: "uppercase"
                }}>
                  {group.group_type}
                </span>
                {isAdmin && (
                  <span style={{
                    padding: "3px 10px",
                    borderRadius: "20px",
                    fontSize: "0.72rem",
                    fontWeight: 700,
                    background: "rgba(34, 184, 160, 0.15)",
                    color: "#0f766e"
                  }}>
                    Admin
                  </span>
                )}
              </div>
              <div style={{ fontSize: "0.82rem", color: "#64748b", marginTop: "3px" }}>
                <span>{members.length} {members.length === 1 ? "member" : "members"}</span>
                {group.description && <span> • {group.description}</span>}
              </div>
            </div>
          </div>

          {/* Quick Actions Header */}
          <div className="group-header-actions">
            <button
              onClick={loadAllGroupData}
              className="secondary-button icon-only"
              style={{ padding: "8px 12px", minWidth: "auto", borderRadius: "12px" }}
              title="Refresh group data"
              disabled={refreshing}
            >
              <RefreshCw size={16} className={refreshing ? "spin-icon" : ""} />
            </button>

            {!currentUser?.is_guest && (
              <button
                onClick={() => setShowInviteModal(true)}
                className="secondary-button"
                style={{ padding: "8px 14px", borderRadius: "12px", display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <UserPlus size={16} />
                <span>Invite</span>
              </button>
            )}
          </div>
        </div>

        {/* Dynamic Balance Hero Banner */}
        {dashboard && (
          <div className={`group-hero-balance-banner ${myNetBalance < -0.01 ? "owe" : myNetBalance > 0.01 ? "receive" : "settled"}`}>
            <div className="balance-banner-meta">
              <span className="balance-banner-label">Your Group Balance</span>
              <h3 className="balance-banner-amount">
                {myNetBalance < -0.01
                  ? `-₹${Math.abs(myNetBalance).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                  : myNetBalance > 0.01
                  ? `+₹${myNetBalance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                  : "₹0.00"}
              </h3>
              <p className="balance-banner-hint">
                {myNetBalance < -0.01 ? (
                  (() => {
                    const debt = balancesData?.suggested_settlements?.find((s) => s.from_user_id === currentUser?.id);
                    return debt ? `You owe ${debt.to_user_name} ₹${debt.amount.toLocaleString("en-IN")}` : "You owe money to the group";
                  })()
                ) : myNetBalance > 0.01 ? (
                  (() => {
                    const credit = balancesData?.suggested_settlements?.find((s) => s.to_user_id === currentUser?.id);
                    return credit ? `${credit.from_user_name} owes you ₹${credit.amount.toLocaleString("en-IN")}` : "You are owed money by the group";
                  })()
                ) : (
                  "All settled up in this group."
                )}
              </p>
            </div>

            {myNetBalance < -0.01 && (
              <button
                type="button"
                className="banner-settle-action-btn"
                onClick={() => {
                  const debt = balancesData?.suggested_settlements?.find((s) => s.from_user_id === currentUser?.id);
                  if (debt) {
                    setSettlePreload({ payerId: currentUser?.id, receiverId: debt.to_user_id, amount: String(debt.amount) });
                  } else {
                    setSettlePreload({ payerId: null, receiverId: null, amount: "" });
                  }
                  setShowSettleModal(true);
                }}
              >
                <CheckCircle2 size={16} />
                <span>Settle Up</span>
              </button>
            )}
          </div>
        )}

        {/* Quick Action Button Bar */}
        <div className="group-mobile-action-bar">
          <button
            type="button"
            className="group-action-btn primary"
            onClick={() => setShowAddExpense(true)}
          >
            <Plus size={18} strokeWidth={2.6} />
            <span>+ Add Expense</span>
          </button>

          <button
            type="button"
            className="group-action-btn secondary"
            onClick={() => {
              const debt = balancesData?.suggested_settlements?.find((s) => s.from_user_id === currentUser?.id);
              if (debt) {
                setSettlePreload({ payerId: currentUser?.id, receiverId: debt.to_user_id, amount: String(debt.amount) });
              } else {
                setSettlePreload({ payerId: null, receiverId: null, amount: "" });
              }
              setShowSettleModal(true);
            }}
          >
            <CheckCircle2 size={16} />
            <span>Settle Up</span>
          </button>
        </div>

        {/* Navigation Tabs Bar */}
        <div className="group-tabs-scroll">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`group-tab-btn ${activeTab === t.id ? "active" : ""}`}
            >
              {t.label}
              {t.id === "expenses" && ` (${confirmedExpenses.length})`}
              {t.id === "expenses" && pendingExpenses.length > 0 && (
                <span className="group-tab-pending-pill">
                  {pendingExpenses.length} pending
                </span>
              )}
              {t.id === "members" && ` (${members.length})`}
            </button>
          ))}
        </div>
      </div>


      {/* TAB 1: OVERVIEW / DASHBOARD */}
      {activeTab === "overview" && dashboard && (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* 4 Dynamic Metric Cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "16px" }}>
            {/* Total Expenses */}
            <div className="stat-card">
              <div className="stat-header">
                <span className="stat-title">Total Group Expenses</span>
                <div className="stat-icon-wrapper purple">
                  <Receipt size={20} />
                </div>
              </div>
              <div className="stat-amount">₹{dashboard.total_expenses.toLocaleString()}</div>
              <div className="stat-note">All-time group spending</div>
            </div>

            {/* This Month's Expenses */}
            <div className="stat-card">
              <div className="stat-header">
                <span className="stat-title">This Month's Spending</span>
                <div className="stat-icon-wrapper teal">
                  <Calendar size={20} />
                </div>
              </div>
              <div className="stat-amount">₹{dashboard.this_month_expenses.toLocaleString()}</div>
              <div className="stat-note">Current calendar month</div>
            </div>

            {/* My Net Balance */}
            <div className="stat-card">
              <div className="stat-header">
                <span className="stat-title">My Net Balance</span>
                <div className={`stat-icon-wrapper ${myNetBalance > 0 ? "green" : myNetBalance < 0 ? "red" : "purple"}`}>
                  <Wallet size={20} />
                </div>
              </div>
              <div
                className="stat-amount"
                style={{
                  color: myNetBalance > 0 ? "#10b981" : myNetBalance < 0 ? "#ef4444" : "#64748b",
                  fontSize: "1.45rem"
                }}
              >
                {myNetBalance > 0 ? `+₹${myNetBalance.toLocaleString()}` : myNetBalance < 0 ? `-₹${Math.abs(myNetBalance).toLocaleString()}` : "₹0.00"}
              </div>
              <div className="stat-note" style={{ fontWeight: 600 }}>
                {myNetBalance > 0 ? "You are owed money" : myNetBalance < 0 ? "You owe money" : "You are settled up"}
              </div>
            </div>

            {/* Members Count */}
            <div className="stat-card">
              <div className="stat-header">
                <span className="stat-title">Active Members</span>
                <div className="stat-icon-wrapper orange">
                  <Users size={20} />
                </div>
              </div>
              <div className="stat-amount">{dashboard.member_count}</div>
              <div className="stat-note">
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  style={{ background: "none", border: "none", color: "#4F46E5", cursor: "pointer", padding: 0, fontWeight: 600 }}
                >
                  + Add more friends
                </button>
              </div>
            </div>
          </div>

          {/* Charts Row */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))", gap: "20px" }}>
            {/* Category Breakdown Donut */}
            <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
              <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "0 0 14px" }}>Expense by Category</h3>
              <div style={{ height: "260px" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={dashboard.category_breakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={95}
                      paddingAngle={4}
                    >
                      {dashboard.category_breakdown.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color || "#4F46E5"} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value) => `₹${value.toLocaleString()}`} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", justifyContent: "center", marginTop: "10px" }}>
                {dashboard.category_breakdown.map((c, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "0.8rem" }}>
                    <span style={{ width: "10px", height: "10px", borderRadius: "50%", background: c.color || "#4F46E5" }} />
                    <span>{c.name}: <strong>₹{c.value.toLocaleString()}</strong></span>
                  </div>
                ))}
              </div>
            </div>

            {/* Member Spending Distribution */}
            <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
              <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: "0 0 14px" }}>Member Spending & Balances</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {dashboard.member_summaries.map((m, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: "10px 14px",
                      borderRadius: "10px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between"
                    }}
                  >
                    <div>
                      <strong>{m.name}</strong>
                      <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                        Paid: ₹{m.paid.toLocaleString()} • Share: ₹{m.share.toLocaleString()}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <span style={{
                        fontWeight: 700,
                        fontSize: "0.95rem",
                        color: m.net > 0 ? "#10b981" : m.net < 0 ? "#ef4444" : "#64748b"
                      }}>
                        {m.net > 0 ? `+₹${m.net.toLocaleString()}` : m.net < 0 ? `-₹${Math.abs(m.net).toLocaleString()}` : "Settled"}
                      </span>
                      <div style={{ fontSize: "0.74rem", color: "#64748b" }}>
                        {m.net > 0 ? "gets back" : m.net < 0 ? "owes" : "all good"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Recent Group Expenses */}
          <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <h3 style={{ fontSize: "1.05rem", fontWeight: 700, margin: 0 }}>Recent Group Expenses</h3>
              <button
                type="button"
                onClick={() => setActiveTab("expenses")}
                style={{ background: "none", border: "none", color: "#4F46E5", fontWeight: 600, fontSize: "0.85rem", cursor: "pointer" }}
              >
                View all ({expenses.length}) →
              </button>
            </div>

            {dashboard.recent_expenses.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {dashboard.recent_expenses.map((r) => (
                  <div
                    key={r.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      borderRadius: "10px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                      <span style={{ fontSize: "1.4rem" }}>{r.icon}</span>
                      <div>
                        <strong style={{ fontSize: "0.92rem" }}>{r.title}</strong>
                        <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                          Paid by {r.payer_name} • {r.date} • {r.payment_method}
                        </div>
                      </div>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: "1.05rem", color: "#1e293b" }}>
                      ₹{r.amount.toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  textAlign: "center",
                  padding: "36px 20px",
                  background: "#f8fafc",
                  borderRadius: "14px",
                  border: "1.5px dashed #cbd5e1"
                }}
              >
                <Receipt size={36} style={{ margin: "0 auto 10px", color: "#6366f1", opacity: 0.8 }} />
                <h4 style={{ margin: "0 0 6px", fontSize: "0.95rem", color: "#1e293b", fontWeight: 700 }}>
                  No expenses yet. Add your first group expense.
                </h4>
                <p style={{ margin: "0 0 16px", fontSize: "0.82rem", color: "#64748b" }}>
                  Record shared rent, groceries, dinner, or travel expenses easily.
                </p>
                <button
                  type="button"
                  onClick={() => setShowAddExpense(true)}
                  className="primary-button"
                  style={{
                    padding: "8px 18px",
                    fontSize: "0.84rem",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px"
                  }}
                >
                  <Plus size={15} />
                  <span>Add First Expense</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: EXPENSES LIST (GROUP INBOX) */}
      {activeTab === "expenses" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          {pendingExpenses.length > 0 && (
            <div className="panel pending-inbox-section">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <div className="pending-section-icon">
                    <Clock size={18} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 800 }}>
                      Pending Expenses ({pendingExpenses.length})
                    </h3>
                    <p style={{ margin: "2px 0 0", fontSize: "0.8rem", color: "#64748b" }}>
                      Excluded from group balances &amp; reports until amount is confirmed.
                    </p>
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {pendingExpenses.map((pe) => {
                  const reporterId = pe.reported_by || pe.paid_by;
                  const canAct = currentUser?.id === reporterId || isAdmin;
                  return (
                    <div key={`g-pend-${pe.id}`} className={`pending-expense-card ${pe.is_overdue ? "overdue" : ""}`}>
                      <div className="pending-expense-main">
                        <div className="pending-expense-left">
                          <div className="pending-cat-badge">
                            <CategoryIcon name={pe.category_name || pe.title} size={18} />
                          </div>
                          <div>
                            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                              <strong className="pending-exp-title">{pe.title}</strong>
                              <span className={`pending-status-chip ${pe.is_overdue ? "overdue" : ""}`}>
                                {pe.is_overdue ? "Overdue (72h+)" : "Pending Amount"}
                              </span>
                              {pe.reminder_stage_sent > 0 && (
                                <span className="pending-reminder-tag">
                                  Reminder {Math.min(pe.reminder_stage_sent, 3)}/3 Sent
                                </span>
                              )}
                            </div>
                            <div className="pending-exp-meta">
                              <span>Reported by <strong>{pe.reporter_name || pe.payer_name}</strong></span>
                              <span>•</span>
                              <span>{pe.payment_method}</span>
                              <span>•</span>
                              <span>Expense Date: {pe.expense_date}</span>
                              {pe.reported_at && (
                                <>
                                  <span>•</span>
                                  <span>Reported: {pe.reported_at}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="pending-expense-right">
                          <div className="pending-amount-placeholder">Amount Pending</div>
                          {canAct && (
                            <div className="pending-actions-row">
                              <button
                                type="button"
                                className="primary-button pending-confirm-btn"
                                onClick={() => {
                                  setConfirmingExpense(pe);
                                  setShowAddExpense(true);
                                }}
                              >
                                <Check size={14} />
                                <span>Confirm Amount</span>
                              </button>
                              <button
                                type="button"
                                className="outline-button pending-cancel-btn"
                                onClick={() => handleCancelPendingExpense(pe)}
                              >
                                <Ban size={14} />
                                <span>Cancel</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ background: "#ffffff", padding: "18px 20px", borderRadius: "20px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px", flexWrap: "wrap", gap: "10px" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800 }}>Group Expenses Inbox ({confirmedExpenses.length})</h3>
                <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
                  Confirmed shared bills, grocery, rent, and outings in real time
                </p>
              </div>
              <button
                onClick={() => {
                  setConfirmingExpense(null);
                  setShowAddExpense(true);
                }}
                className="primary-button"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "8px 16px", borderRadius: "12px" }}
              >
                <Plus size={16} />
                <span>Add Expense</span>
              </button>
            </div>

            {confirmedExpenses.length > 0 ? (
              <div className="group-inbox-feed">
                {confirmedExpenses.map((e) => {
                  const isPayer = e.paid_by === currentUser?.id;
                  const mySplit = e.splits?.find((s) => s.user_id === currentUser?.id);

                  return (
                    <div key={e.id} className="group-inbox-item">
                      <div
                        className="group-inbox-cat-icon"
                        style={{ background: "#EEF2FF", color: "#4F46E5" }}
                      >
                        <CategoryIcon name={e.category_name || e.title} size={18} />
                      </div>

                      <div className="group-inbox-content">
                        <div className="group-inbox-top-row">
                          <span className="group-inbox-title">{e.title}</span>
                          <span className="group-inbox-total">
                            ₹{Number(e.amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </span>
                        </div>

                        <div className="group-inbox-sub-row">
                          <span>
                            Paid by <strong style={{ color: isPayer ? "#4F46E5" : "inherit" }}>{isPayer ? "You" : e.payer_name}</strong> • {e.expense_date} • {e.category_name} • {e.payment_method}
                          </span>

                          <div style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
                            <span
                              className={`status-pill ${e.splits?.every((s) => s.is_settled) ? "pill-normal" : "pill-warning"}`}
                              style={{ fontSize: "0.7rem", padding: "2px 8px" }}
                            >
                              {e.splits?.every((s) => s.is_settled) ? "Settled" : "Unsettled"}
                            </span>

                            <span
                              className="group-inbox-share-pill"
                              style={{
                                background: isPayer ? "#f0fdf4" : mySplit ? "#fef2f2" : "#f8fafc",
                                color: isPayer ? "#16a34a" : mySplit ? "#dc2626" : "#64748b"
                              }}
                            >
                              {isPayer
                                ? `You lent ₹${(Number(e.amount || 0) - (mySplit?.owed_amount || 0)).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                                : mySplit
                                ? `You owe ₹${mySplit.owed_amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`
                                : "Not involved"}
                            </span>
                          </div>
                        </div>

                        {e.confirmed_at && e.confirmer_name && (
                          <div style={{ fontSize: "0.72rem", color: "#0D9488", marginTop: "3px" }}>
                            Confirmed by {e.confirmer_name} on {e.confirmed_at}
                          </div>
                        )}

                        {/* Split Tags */}
                        {e.splits && e.splits.length > 0 && (
                          <div style={{
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "6px",
                            marginTop: "8px",
                            paddingTop: "6px",
                            borderTop: "1px dashed #f1f5f9",
                            fontSize: "0.75rem",
                            color: "#64748b"
                          }}>
                            <span style={{ fontWeight: 600 }}>Splits:</span>
                            {e.splits.map((s) => (
                              <span key={s.id} style={{ background: "#f8fafc", padding: "1px 6px", borderRadius: "6px" }}>
                                {s.user_name}: ₹{s.owed_amount.toLocaleString("en-IN")}
                              </span>
                            ))}
                          </div>
                        )}

                        {e.description && (
                          <div style={{ fontSize: "0.76rem", color: "#64748b", fontStyle: "italic", marginTop: "4px" }}>
                            "{e.description}"
                          </div>
                        )}

                        {e.receipt_url && (
                          <div style={{ marginTop: "8px" }}>
                            <button
                              type="button"
                              className="receipt-pill-btn"
                              onClick={() => setViewingReceiptUrl(e.receipt_url)}
                            >
                              <FileText size={13} />
                              <span>View Payment Proof</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {(isPayer || isAdmin) && (
                        <button
                          type="button"
                          onClick={() => handleDeleteExpense(e.id)}
                          style={{ border: "none", background: "transparent", color: "#ef4444", cursor: "pointer", padding: "6px", opacity: 0.7 }}
                          title="Delete Expense"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                style={{
                  textAlign: "center",
                  padding: "48px 20px",
                  background: "#f8fafc",
                  borderRadius: "14px",
                  border: "1.5px dashed #cbd5e1",
                  margin: "10px 0"
                }}
              >
                <Receipt size={42} style={{ margin: "0 auto 12px", color: "#6366f1", opacity: 0.8 }} />
                <h4 style={{ margin: "0 0 6px", fontSize: "1rem", color: "#1e293b", fontWeight: 700 }}>
                  {pendingExpenses.length > 0 ? "Only pending expenses in this group so far" : "No expenses yet. Add your first group expense."}
                </h4>
                <p style={{ margin: "0 0 18px", fontSize: "0.85rem", color: "#64748b" }}>
                  Split dinner, hostel groceries, cab rides, or rent effortlessly with your group.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingExpense(null);
                    setShowAddExpense(true);
                  }}
                  className="primary-button"
                  style={{
                    padding: "10px 22px",
                    fontSize: "0.88rem",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px"
                  }}
                >
                  <Plus size={16} />
                  <span>Add Group Expense</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}


      {/* TAB 3: BALANCES & SETTLEMENTS ("WHO OWES WHOM") */}
      {activeTab === "balances" && balancesData && (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* Who Owes Whom (Suggested Settlements) */}
          <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
              <div>
                <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700 }}>Who Owes Whom (Smart Settlements)</h3>
                <p style={{ margin: "2px 0 0", fontSize: "0.84rem", color: "#64748b" }}>
                  Optimized debt calculations to settle the group in the fewest transactions
                </p>
              </div>
              <button
                onClick={() => {
                  setSettlePreload({ payerId: null, receiverId: null, amount: "" });
                  setShowSettleModal(true);
                }}
                className="primary-button"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <CheckCircle2 size={16} />
                <span>Record Settle Up</span>
              </button>
            </div>

            {balancesData.suggested_settlements.length > 0 ? (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "12px" }}>
                {balancesData.suggested_settlements.map((debt, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: "16px",
                      borderRadius: "12px",
                      background: "#f8fafc",
                      border: "1.5px solid #e2e8f0",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between"
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "0.95rem" }}>
                        <strong>{debt.from_user_name}</strong> owes <strong>{debt.to_user_name}</strong>
                      </div>
                      <div style={{ fontSize: "1.2rem", fontWeight: 700, color: "#4F46E5", marginTop: "4px" }}>
                        ₹{debt.amount.toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenSettleDebt(debt)}
                      className="primary-button"
                      style={{ padding: "6px 14px", fontSize: "0.82rem", background: "#0d9488" }}
                    >
                      Settle Now
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ textAlign: "center", padding: "30px", background: "#f0fdf4", borderRadius: "12px", border: "1px solid #bbf7d0" }}>
                <CheckCircle2 size={36} style={{ color: "#16a34a", margin: "0 auto 8px" }} />
                <h4 style={{ margin: "0 0 4px", color: "#166534" }}>All Settled Up!</h4>
                <p style={{ margin: 0, fontSize: "0.85rem", color: "#15803d" }}>
                  Nobody owes anyone in this group right now.
                </p>
              </div>
            )}
          </div>

          {/* Member Net Balances */}
          <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
            <h3 style={{ margin: "0 0 14px", fontSize: "1.1rem", fontWeight: 700 }}>Individual Member Balances</h3>

            {/* Mobile View: Clean Balances Feed */}
            <div className="mobile-tx-feed">
              {balancesData.member_balances.map((mb) => (
                <div key={mb.user_id} className="member-liability-card">
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <div className="member-avatar-circle">
                        {getUserInitials(mb.user_name)}
                      </div>
                      <div>
                        <strong style={{ fontSize: "0.98rem" }}>{mb.user_name} {currentUser?.id === mb.user_id ? "(You)" : ""}</strong>
                        <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                          {mb.email || "Active Member"}
                        </div>
                      </div>
                    </div>

                    <span style={{
                      fontWeight: 700,
                      fontSize: "0.85rem",
                      padding: "4px 10px",
                      borderRadius: "20px",
                      background: mb.net_balance > 0.01 ? "#f0fdf4" : mb.net_balance < -0.01 ? "#fef2f2" : "#f8fafc",
                      color: mb.net_balance > 0.01 ? "#16a34a" : mb.net_balance < -0.01 ? "#dc2626" : "#64748b",
                      border: `1px solid ${mb.net_balance > 0.01 ? "#bbf7d0" : mb.net_balance < -0.01 ? "#fecaca" : "#e2e8f0"}`
                    }}>
                      {mb.net_balance > 0.01
                        ? `Should receive: +₹${mb.net_balance.toLocaleString()}`
                        : mb.net_balance < -0.01
                        ? `Owes: -₹${Math.abs(mb.net_balance).toLocaleString()}`
                        : "Settled"}
                    </span>
                  </div>

                  <div className="liability-breakdown-row">
                    <div className="liability-item">
                      <span className="liability-label">Paid</span>
                      <strong className="liability-value">₹{mb.total_paid.toLocaleString()}</strong>
                    </div>
                    <div className="liability-item">
                      <span className="liability-label">Own Share</span>
                      <strong className="liability-value">₹{mb.total_share.toLocaleString()}</strong>
                    </div>
                    {mb.settlements_sent > 0 && (
                      <div className="liability-item">
                        <span className="liability-label">Settled Sent</span>
                        <strong className="liability-value" style={{ color: "#0d9488" }}>₹{mb.settlements_sent.toLocaleString()}</strong>
                      </div>
                    )}
                    {mb.settlements_received > 0 && (
                      <div className="liability-item">
                        <span className="liability-label">Settled Recv</span>
                        <strong className="liability-value" style={{ color: "#4F46E5" }}>₹{mb.settlements_received.toLocaleString()}</strong>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop View: Full Table */}
            <div className="desktop-table-container">
              <div className="table-wrapper">
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.88rem" }}>
                  <thead>
                    <tr style={{ borderBottom: "2px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                      <th style={{ padding: "10px" }}>Member</th>
                      <th style={{ padding: "10px" }}>Total Paid</th>
                      <th style={{ padding: "10px" }}>Total Share</th>
                      <th style={{ padding: "10px" }}>Settled Sent</th>
                      <th style={{ padding: "10px" }}>Settled Received</th>
                      <th style={{ padding: "10px" }}>Net Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {balancesData.member_balances.map((mb) => (
                      <tr key={mb.user_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                        <td style={{ padding: "12px 10px", fontWeight: 600 }}>
                          {mb.user_name} {currentUser?.id === mb.user_id ? "(You)" : ""}
                        </td>
                        <td style={{ padding: "12px 10px" }}>₹{mb.total_paid.toLocaleString()}</td>
                        <td style={{ padding: "12px 10px" }}>₹{mb.total_share.toLocaleString()}</td>
                        <td style={{ padding: "12px 10px", color: "#0d9488" }}>₹{mb.settlements_sent.toLocaleString()}</td>
                        <td style={{ padding: "12px 10px", color: "#64748b" }}>₹{mb.settlements_received.toLocaleString()}</td>
                        <td style={{
                          padding: "12px 10px",
                          fontWeight: 700,
                          color: mb.net_balance > 0 ? "#10b981" : mb.net_balance < 0 ? "#ef4444" : "#64748b"
                        }}>
                          {mb.net_balance > 0 ? `+₹${mb.net_balance.toLocaleString()} (gets back)` : mb.net_balance < 0 ? `-₹${Math.abs(mb.net_balance).toLocaleString()} (owes)` : "Settled"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>


          {/* Settlement History */}
          <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
            <h3 style={{ margin: "0 0 14px", fontSize: "1.1rem", fontWeight: 700 }}>Settlement Payment History ({settlements.length})</h3>
            {settlements.length > 0 ? (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {settlements.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      padding: "12px 16px",
                      borderRadius: "10px",
                      background: "#f8fafc",
                      border: "1px solid #e2e8f0",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between"
                    }}
                  >
                    <div>
                      <strong>{s.payer_name}</strong> paid <strong>{s.receiver_name}</strong>
                      <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                        {s.settled_at} • via {s.payment_method} {s.notes ? `• "${s.notes}"` : ""}
                      </div>
                    </div>
                    <div style={{ fontWeight: 700, color: "#0d9488", fontSize: "1.05rem" }}>
                      ₹{s.amount.toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ textAlign: "center", padding: "20px", color: "#94a3b8", fontSize: "0.85rem" }}>
                No settlements recorded yet. Once debts are paid, use "Record Settle Up" to record them.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: MEMBERS & INVITES */}
      {activeTab === "members" && (
        <div style={{ background: "#FFFFFF", padding: "20px", borderRadius: "16px", border: "1px solid #E2E8F0", boxShadow: "0 2px 10px rgba(15, 23, 42, 0.03)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "18px", flexWrap: "wrap", gap: "10px" }}>
            <div>
              <h3 style={{ margin: 0, fontSize: "1.08rem", fontWeight: 700, color: "#0F172A" }}>Group Members ({members.length})</h3>
              <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#64748B" }}>
                Active members sharing expenses and settling balances
              </p>
            </div>
            {!currentUser?.is_guest && (
              <button
                onClick={() => setShowInviteModal(true)}
                className="primary-button"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
              >
                <UserPlus size={16} />
                <span>Invite Friends</span>
              </button>
            )}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "14px" }}>
            {members.map((m) => (
              <div
                key={m.id}
                style={{
                  padding: "16px",
                  borderRadius: "12px",
                  background: "#F8FAFC",
                  border: "1px solid #E2E8F0",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "10px"
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
                  <div style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: "50%",
                    background: m.is_guest ? "#4F46E5" : "#172554",
                    color: "#FFFFFF",
                    display: "grid",
                    placeItems: "center",
                    fontWeight: 700,
                    fontSize: "0.95rem",
                    flexShrink: 0
                  }}>
                    {m.full_name ? m.full_name[0].toUpperCase() : "U"}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                      <strong style={{ color: "#0F172A" }}>{m.full_name}</strong>
                      {m.role === "admin" && (
                        <span style={{ fontSize: "0.7rem", background: "#F0FDFA", color: "#0D9488", padding: "2px 7px", borderRadius: "10px", fontWeight: 700 }}>
                          Admin
                        </span>
                      )}
                      {m.is_guest && (
                        <span style={{ fontSize: "0.7rem", background: "#EEF2FF", color: "#4F46E5", padding: "2px 7px", borderRadius: "10px", fontWeight: 700 }}>
                          Guest
                        </span>
                      )}
                      <span style={{ fontSize: "0.7rem", background: "#DCFCE7", color: "#15803D", padding: "2px 7px", borderRadius: "10px", fontWeight: 600 }}>
                        Active
                      </span>
                    </div>
                    <div style={{ fontSize: "0.76rem", color: "#64748B", marginTop: "2px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {m.email} {m.phone ? `• ${m.phone}` : ""}
                    </div>
                    <div style={{ fontSize: "0.72rem", color: "#94A3B8", marginTop: "2px" }}>
                      Joined {m.joined_at}
                    </div>
                  </div>
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                  {isAdmin && m.is_guest && m.user_id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => handleGenerateRestoreLink(m.user_id, m.full_name)}
                      className="secondary-button"
                      style={{ padding: "5px 9px", fontSize: "0.72rem", display: "inline-flex", alignItems: "center", gap: "4px" }}
                      title="Generate fresh single-use access link for this guest"
                    >
                      <KeyRound size={12} />
                      <span>Access Link</span>
                    </button>
                  )}
                  {isAdmin && m.user_id !== currentUser?.id && (
                    <button
                      type="button"
                      onClick={() => handleRemoveMember(m.user_id, m.full_name)}
                      style={{ border: "none", background: "transparent", color: "#EF4444", cursor: "pointer", padding: "4px" }}
                      title="Remove Member"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {members.length <= 1 && (
            <div
              style={{
                marginTop: "20px",
                padding: "32px 20px",
                textAlign: "center",
                background: "#F8FAFC",
                borderRadius: "14px",
                border: "1px dashed #CBD5E1"
              }}
            >
              <Users size={34} style={{ color: "#4F46E5", margin: "0 auto 10px", opacity: 0.85 }} />
              <h4 style={{ margin: "0 0 6px", fontSize: "0.96rem", color: "#0F172A", fontWeight: 700 }}>
                No other members in this group yet
              </h4>
              <p style={{ margin: "0 0 16px", fontSize: "0.84rem", color: "#64748B" }}>
                Invite friends or roommates via WhatsApp to start sharing expenses together.
              </p>
              {!currentUser?.is_guest && (
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  className="primary-button"
                  style={{
                    padding: "9px 18px",
                    fontSize: "0.84rem",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px"
                  }}
                >
                  <UserPlus size={16} />
                  <span>Invite Friends to Group</span>
                </button>
              )}
            </div>
          )}

          {isAdmin && invitations.length > 0 && (
            <div style={{ marginTop: "28px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
                <h4 style={{ margin: 0, fontSize: "0.95rem", fontWeight: 700, color: "#0F172A" }}>
                  Invitations Status ({invitations.length})
                </h4>
                <button
                  type="button"
                  onClick={() => setShowInviteModal(true)}
                  style={{ background: "none", border: "none", color: "#4F46E5", fontSize: "0.82rem", fontWeight: 600, cursor: "pointer" }}
                >
                  + Invite Friend
                </button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {invitations.map((inv) => {
                  const statusBg =
                    inv.status === "accepted"
                      ? "#DCFCE7"
                      : inv.status === "declined" || inv.status === "rejected"
                      ? "#FEE2E2"
                      : inv.status === "pending"
                      ? "#FEF3C7"
                      : "#F1F5F9";
                  const statusColor =
                    inv.status === "accepted"
                      ? "#15803D"
                      : inv.status === "declined" || inv.status === "rejected"
                      ? "#B91C1C"
                      : inv.status === "pending"
                      ? "#B45309"
                      : "#64748B";
                  const cleanPhone = inv.invitee_phone ? inv.invitee_phone.replace(/[^0-9]/g, "") : "";
                  const waText = `Hi ${inv.invitee_name || ""}! ${currentUser?.full_name || "Admin"} invited you to join "${group.name}" on FinMate to share expenses and split balances.\n\nOpen invitation:\n${window.location.origin}/invite/${inv.token}`;
                  const waHref = cleanPhone
                    ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(waText)}`
                    : `https://wa.me/?text=${encodeURIComponent(waText)}`;

                  return (
                    <div
                      key={inv.id}
                      style={{
                        padding: "14px 16px",
                        borderRadius: "12px",
                        background: "#F8FAFC",
                        border: "1px solid #E2E8F0",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "10px"
                      }}
                    >
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                          <strong style={{ fontSize: "0.88rem", color: "#0F172A" }}>
                            {inv.invitee_name || inv.invitee_email || inv.invitee_phone || "Invited Friend"}
                          </strong>
                          <span style={{ padding: "2px 8px", borderRadius: "10px", fontSize: "0.7rem", fontWeight: 700, textTransform: "capitalize", background: statusBg, color: statusColor }}>
                            {inv.status}
                          </span>
                          <span style={{ padding: "2px 7px", borderRadius: "10px", fontSize: "0.68rem", fontWeight: 600, background: inv.is_guest ? "#EEF2FF" : "#F0FDFA", color: inv.is_guest ? "#4F46E5" : "#0D9488" }}>
                            {inv.is_guest ? "Guest" : "Registered"}
                          </span>
                        </div>
                        <div style={{ fontSize: "0.76rem", color: "#64748B", marginTop: "3px" }}>
                          Membership:{" "}
                          <strong style={{ color: inv.membership_status === "active" ? "#15803D" : "#475569" }}>
                            {inv.membership_status === "active"
                              ? "Active Member"
                              : inv.membership_status === "declined"
                              ? "Declined"
                              : "Not Joined Yet"}
                          </strong>{" "}
                          • Sent {inv.created_at}
                          {inv.accepted_at ? ` • Accepted ${inv.accepted_at}` : ""}
                        </div>
                      </div>

                      {inv.status === "pending" && (
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              background: "#16A34A",
                              color: "#FFFFFF",
                              border: "none",
                              padding: "6px 11px",
                              borderRadius: "8px",
                              fontSize: "0.76rem",
                              fontWeight: 600,
                              textDecoration: "none",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px"
                            }}
                          >
                            <MessageSquare size={13} />
                            <span>WhatsApp</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(`${window.location.origin}/invite/${inv.token}`);
                              showSuccess("Invitation link copied!");
                            }}
                            style={{
                              background: "#FFFFFF",
                              border: "1px solid #CBD5E1",
                              padding: "6px 10px",
                              borderRadius: "8px",
                              fontSize: "0.76rem",
                              fontWeight: 500,
                              cursor: "pointer"
                            }}
                          >
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const isConfirmed = await confirmDelete({
                                title: "Cancel Invitation?",
                                text: "This invitation link will be invalidated.",
                                confirmButtonText: "Yes, cancel it"
                              });
                              if (!isConfirmed) return;
                              try {
                                await api.cancelInvitation(inv.id);
                                await loadAllGroupData();
                                showSuccess("Invitation cancelled");
                              } catch (e) {
                                showError("Could not cancel invitation", e.message);
                              }
                            }}
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "#EF4444",
                              cursor: "pointer",
                              padding: "6px",
                              display: "inline-flex",
                              alignItems: "center"
                            }}
                            title="Cancel Invitation"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: ACTIVITY (Settlement & Expense Activity Feed) */}
      {activeTab === "activity" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          {/* Settlements Activity */}
          <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
            <h3 style={{ margin: "0 0 14px", fontSize: "1.05rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "8px" }}>
              <Wallet size={18} color="#4F46E5" />
              Settlement Records ({settlements.length})
            </h3>
            {settlements.length === 0 ? (
              <p style={{ color: "#94a3b8", fontSize: "0.88rem", margin: 0, padding: "12px 0" }}>
                No settlements recorded yet. When members settle up, payment records will appear here.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {settlements.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      background: "#f8fafc",
                      borderRadius: "10px",
                      border: "1px solid #e2e8f0"
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>
                        <span style={{ color: "#4f46e5" }}>{s.payer_name}</span> paid <span style={{ color: "#10b981" }}>{s.receiver_name}</span>
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: "2px" }}>
                        Method: {s.payment_method} • {s.settled_at} {s.notes ? `• "${s.notes}"` : ""}
                      </div>
                    </div>
                    <div style={{ textAlign: "right", fontWeight: 700, color: "#10b981", fontSize: "0.95rem" }}>
                      ₹{s.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Expense Logs */}
          <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
            <h3 style={{ margin: "0 0 14px", fontSize: "1.05rem", fontWeight: 700, display: "flex", alignItems: "center", gap: "8px" }}>
              <Receipt size={18} color="#0d9488" />
              Expense Activity Log ({expenses.length})
            </h3>
            {expenses.length === 0 ? (
              <p style={{ color: "#94a3b8", fontSize: "0.88rem", margin: 0, padding: "12px 0" }}>
                No expenses logged yet in this group.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {expenses.map((exp) => (
                  <div
                    key={exp.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      background: "#f8fafc",
                      borderRadius: "10px",
                      border: "1px solid #e2e8f0"
                    }}
                  >
                    <div>
                      <div style={{ fontSize: "0.9rem", fontWeight: 600 }}>
                        {exp.title}
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: "2px" }}>
                        {exp.status === "pending_amount" ? `Reported by ${exp.reporter_name || exp.payer_name}` : `Paid by ${exp.payer_name}`} • {exp.expense_date} • {exp.category_name} ({exp.payment_method})
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontWeight: 700, color: exp.status === "pending_amount" ? "#d97706" : "#ef4444", fontSize: "0.95rem" }}>
                        {exp.status === "pending_amount" ? "Pending" : `₹${Number(exp.amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "#4F46E5", textTransform: "capitalize" }}>
                        {exp.status === "pending_amount" ? "awaiting confirmation" : `${exp.split_type} split`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: REPORTS (Group Visual Analytics) */}
      {activeTab === "reports" && dashboard && (
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* Key KPI Cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "14px" }}>
            <div style={{ background: "#ffffff", padding: "16px 18px", borderRadius: "14px", border: "1px solid #e2e8f0" }}>
              <div style={{ fontSize: "0.8rem", color: "#64748b", textTransform: "uppercase", fontWeight: 600 }}>Total Group Spending</div>
              <h2 style={{ fontSize: "1.6rem", fontWeight: 800, color: "var(--text-main)", margin: "6px 0 0" }}>
                ₹{dashboard.total_expenses.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </h2>
            </div>
            <div style={{ background: "#ffffff", padding: "16px 18px", borderRadius: "14px", border: "1px solid #e2e8f0" }}>
              <div style={{ fontSize: "0.8rem", color: "#64748b", textTransform: "uppercase", fontWeight: 600 }}>This Month</div>
              <h2 style={{ fontSize: "1.6rem", fontWeight: 800, color: "#4F46E5", margin: "6px 0 0" }}>
                ₹{dashboard.this_month_expenses.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </h2>
            </div>
            <div style={{ background: "#ffffff", padding: "16px 18px", borderRadius: "14px", border: "1px solid #e2e8f0" }}>
              <div style={{ fontSize: "0.8rem", color: "#64748b", textTransform: "uppercase", fontWeight: 600 }}>Average Per Member</div>
              <h2 style={{ fontSize: "1.6rem", fontWeight: 800, color: "#0d9488", margin: "6px 0 0" }}>
                ₹{members.length > 0 ? (dashboard.total_expenses / members.length).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "0.00"}
              </h2>
            </div>
          </div>

          {/* Charts Row */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: "16px" }}>
            {/* Category Chart */}
            <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
              <h4 style={{ margin: "0 0 14px", fontSize: "1rem", fontWeight: 700 }}>Group Category Breakdown</h4>
              <div style={{ height: "240px", width: "100%" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={dashboard.category_breakdown}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={3}
                    >
                      {dashboard.category_breakdown.map((entry, index) => (
                        <Cell key={`rep-cell-${index}`} fill={entry.color || "#4F46E5"} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => `₹${Number(val).toLocaleString()}`} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", justifyContent: "center", marginTop: "10px" }}>
                {dashboard.category_breakdown.map((c, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "0.78rem" }}>
                    <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: c.color || "#4F46E5" }} />
                    <span>{c.name}: <strong>₹{c.value.toLocaleString()}</strong></span>
                  </div>
                ))}
              </div>
            </div>

            {/* Member Net Balance Breakdown */}
            <div style={{ background: "#ffffff", padding: "20px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)" }}>
              <h4 style={{ margin: "0 0 14px", fontSize: "1rem", fontWeight: 700 }}>Member Contribution Summary</h4>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {dashboard.member_summaries.map((m, idx) => (
                  <div key={idx} style={{ padding: "10px 12px", background: "#f8fafc", borderRadius: "10px", border: "1px solid #e2e8f0" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong>{m.name}</strong>
                      <span style={{ fontWeight: 700, color: m.net > 0 ? "#10b981" : m.net < 0 ? "#ef4444" : "#64748b" }}>
                        {m.net > 0 ? `+₹${m.net.toLocaleString()}` : m.net < 0 ? `-₹${Math.abs(m.net).toLocaleString()}` : "Settled"}
                      </span>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.78rem", color: "#64748b", marginTop: "4px" }}>
                      <span>Total Paid: ₹{m.paid.toLocaleString()}</span>
                      <span>Total Share: ₹{m.share.toLocaleString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: SETTINGS */}
      {activeTab === "settings" && (
        <div style={{ background: "#ffffff", padding: "24px", borderRadius: "16px", boxShadow: "0 4px 20px rgba(0, 0, 0, 0.04)", maxWidth: "600px" }}>
          <h3 style={{ margin: "0 0 16px", fontSize: "1.1rem", fontWeight: 700 }}>Group Settings</h3>

          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div className="form-group">
              <label>Group Name</label>
              <input type="text" value={group.name} readOnly style={{ background: "#f8fafc" }} />
            </div>

            <div className="form-group">
              <label>Group Type</label>
              <input type="text" value={group.group_type} readOnly style={{ background: "#f8fafc" }} />
            </div>

            <div className="form-group">
              <label>Description</label>
              <textarea rows={2} value={group.description || "No description set"} readOnly style={{ background: "#f8fafc" }} />
            </div>

            {isAdmin ? (
              <div style={{ marginTop: "20px", borderTop: "1px solid #fee2e2", paddingTop: "18px" }}>
                <h4 style={{ color: "#b91c1c", margin: "0 0 6px" }}>Danger Zone</h4>
                <p style={{ fontSize: "0.82rem", color: "#64748b", margin: "0 0 12px" }}>
                  Deleting this group will erase all group expenses, member splits, and settlements permanently.
                </p>
                <button
                  type="button"
                  onClick={handleDeleteGroup}
                  style={{
                    padding: "9px 16px",
                    background: "#ef4444",
                    color: "#fff",
                    border: "none",
                    borderRadius: "8px",
                    fontWeight: 600,
                    cursor: "pointer",
                    fontSize: "0.85rem"
                  }}
                >
                  Delete Group Permanently
                </button>
              </div>
            ) : (
              <div style={{ marginTop: "20px", borderTop: "1px solid #e2e8f0", paddingTop: "18px" }}>
                <button
                  type="button"
                  onClick={() => handleRemoveMember(currentUser?.id, "yourself")}
                  style={{
                    padding: "9px 16px",
                    background: "#f1f5f9",
                    color: "#ef4444",
                    border: "1px solid #e2e8f0",
                    borderRadius: "8px",
                    fontWeight: 600,
                    cursor: "pointer",
                    fontSize: "0.85rem"
                  }}
                >
                  Leave Group
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODALS */}
      {showAddExpense && (
        <AddGroupExpenseModal
          groupId={groupId}
          members={members}
          currentUser={currentUser}
          pendingExpense={confirmingExpense}
          onClose={() => {
            setShowAddExpense(false);
            setConfirmingExpense(null);
          }}
          onExpenseAdded={async () => {
            setConfirmingExpense(null);
            await loadAllGroupData();
          }}
        />
      )}

      {showInviteModal && (
        <InviteMembersModal
          group={group}
          currentUser={currentUser}
          onClose={() => setShowInviteModal(false)}
          onMembersInvited={loadAllGroupData}
        />
      )}

      {showSettleModal && (
        <RecordSettlementModal
          groupId={groupId}
          members={members}
          currentUser={currentUser}
          initialPayerId={settlePreload.payerId}
          initialReceiverId={settlePreload.receiverId}
          initialAmount={settlePreload.amount}
          onClose={() => setShowSettleModal(false)}
          onSettled={loadAllGroupData}
        />
      )}

      {/* Payment Receipt Preview Modal */}
      {viewingReceiptUrl && (
        <div className="modal-backdrop" onClick={() => setViewingReceiptUrl(null)}>
          <div className="modal-card receipt-view-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <FileText size={20} color="#4F46E5" />
                <h3 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 700 }}>Payment Receipt Proof</h3>
              </div>
              <button
                type="button"
                className="modal-close-button"
                onClick={() => setViewingReceiptUrl(null)}
              >
                <X size={20} />
              </button>
            </div>
            <div className="modal-body" style={{ textAlign: "center", padding: "16px" }}>
              {viewingReceiptUrl.toLowerCase().endsWith(".pdf") ? (
                <div style={{ padding: "30px 10px" }}>
                  <FileText size={48} color="#ef4444" style={{ margin: "0 auto 12px" }} />
                  <p style={{ fontWeight: 600, marginBottom: "16px" }}>PDF Receipt Document Attached</p>
                  <a
                    href={viewingReceiptUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="primary-button"
                    style={{ textDecoration: "none", display: "inline-block" }}
                  >
                    Open PDF Document
                  </a>
                </div>
              ) : (
                <img
                  src={viewingReceiptUrl}
                  alt="Payment Receipt"
                  style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: "10px", objectFit: "contain" }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
