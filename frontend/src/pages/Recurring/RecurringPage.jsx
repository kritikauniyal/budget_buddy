import React, { useState, useEffect } from "react";
import {
  Repeat,
  Plus,
  Trash2,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Edit2,
  Pause,
  Play,
  XCircle,
  History,
  Users,
  User,
  X,
} from "lucide-react";
import { CategoryIcon } from "../../utils/icons";
import api from "../../services/api";
import { confirmAction, confirmDelete, showError, showSuccess } from "../../utils/swal";

const PAYMENT_METHODS = ["Cash", "UPI", "Bank Transfer", "Debit Card", "Credit Card", "Other"];
const CATEGORIES = ["Bills", "Rent", "Internet", "Electricity", "Water", "Entertainment", "Grocery", "Food", "Transportation", "Medical", "Education", "Other"];

const emptyForm = () => ({
  title: "",
  amount: "",
  category_name: "Bills",
  frequency: "monthly",
  scope: "personal",
  group_id: "",
  payment_method: "UPI",
  start_date: new Date().toISOString().split("T")[0],
  end_date: "",
  next_due_date: new Date().toISOString().split("T")[0],
  notes: "",
});

export default function RecurringPage() {
  const [recurringList, setRecurringList] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [formData, setFormData] = useState(emptyForm);

  // History Modal State
  const [historyItem, setHistoryItem] = useState(null);
  const [historyRows, setHistoryRows] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [rec, grps] = await Promise.all([
        api.getRecurringExpenses(),
        api.getGroups().catch(() => []),
      ]);
      setRecurringList(rec || []);
      setGroups(grps || []);
    } catch (err) {
      console.warn("Could not load recurring expenses:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormData(emptyForm());
    setErrorMsg("");
    setShowModal(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setFormData({
      title: item.title || "",
      amount: String(item.amount || ""),
      category_name: item.category_name || "Bills",
      frequency: item.frequency || "monthly",
      scope: item.scope || "personal",
      group_id: item.group_id ? String(item.group_id) : "",
      payment_method: item.payment_method || "UPI",
      start_date: item.start_date || new Date().toISOString().split("T")[0],
      end_date: item.end_date || "",
      next_due_date: item.next_due_date || new Date().toISOString().split("T")[0],
      notes: item.notes || "",
    });
    setErrorMsg("");
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.title.trim() || !formData.amount) return;
    if (formData.scope === "group" && !formData.group_id) {
      setErrorMsg("Please select a group for a group recurring expense.");
      return;
    }
    if (formData.end_date && formData.end_date < formData.start_date) {
      setErrorMsg("End date cannot be earlier than start date.");
      return;
    }

    const payload = {
      title: formData.title.trim(),
      amount: parseFloat(formData.amount),
      category_name: formData.category_name,
      frequency: formData.frequency,
      scope: formData.scope,
      group_id: formData.scope === "group" ? Number(formData.group_id) : null,
      payment_method: formData.payment_method,
      start_date: formData.start_date,
      end_date: formData.end_date || null,
      next_due_date: formData.next_due_date,
      notes: formData.notes.trim() || null,
    };

    setSubmitting(true);
    setErrorMsg("");
    try {
      if (editingItem) {
        await api.updateRecurringExpense(editingItem.id, payload);
        showSuccess("Recurring schedule updated!");
      } else {
        await api.createRecurringExpense(payload);
        showSuccess("Recurring schedule created!");
      }
      setShowModal(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err.message || "Failed to save recurring schedule.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePauseResume = async (item) => {
    try {
      if (item.status === "paused" || !item.is_active) {
        await api.resumeRecurringExpense(item.id);
        showSuccess(`Resumed "${item.title}"`);
      } else {
        await api.pauseRecurringExpense(item.id);
        showSuccess(`Paused "${item.title}"`);
      }
      await loadData();
    } catch (err) {
      showError("Action failed", err.message);
    }
  };

  const handleCancelSchedule = async (item) => {
    const confirmed = await confirmAction({
      title: `Cancel "${item.title}"?`,
      text: "Cancelled schedules will stop generating future transactions, while keeping past history.",
      confirmButtonText: "Cancel Schedule",
      confirmButtonColor: "#dc2626",
      icon: "warning",
    });
    if (!confirmed) return;

    try {
      await api.cancelRecurringExpense(item.id);
      showSuccess("Recurring schedule cancelled");
      await loadData();
    } catch (err) {
      showError("Cancel failed", err.message);
    }
  };

  const handleDelete = async (id) => {
    const isConfirmed = await confirmDelete({
      title: "Delete Recurring Bill?",
      text: "Remove this recurring schedule permanently from your account?",
      confirmButtonText: "Yes, delete",
    });
    if (!isConfirmed) return;

    try {
      await api.deleteRecurringExpense(id);
      await loadData();
      showSuccess("Recurring bill deleted!");
    } catch (err) {
      showError("Failed to delete", err.message);
    }
  };

  const handleLogNow = async (id, title) => {
    try {
      const res = await api.logRecurringExpenseNow(id);
      showSuccess(res.message || `Logged ${title} into your live expenses!`);
      window.dispatchEvent(new Event("finmate-notifications-updated"));
      await loadData();
    } catch (err) {
      showError("Failed to log expense", err.message);
    }
  };

  const openHistory = async (item) => {
    setHistoryItem(item);
    setHistoryLoading(true);
    setHistoryRows([]);
    try {
      const rows = await api.getRecurringHistory(item.id);
      setHistoryRows(rows || []);
    } catch (err) {
      showError("Failed to load history", err.message);
    } finally {
      setHistoryLoading(false);
    }
  };

  const activeItems = recurringList.filter((r) => r.status === "active" || (r.is_active && r.status !== "cancelled" && r.status !== "paused"));
  const totalMonthlyRecurring = activeItems.reduce((sum, r) => {
    if (r.frequency === "monthly") return sum + r.amount;
    if (r.frequency === "weekly") return sum + r.amount * 4.33;
    if (r.frequency === "daily") return sum + r.amount * 30;
    if (r.frequency === "yearly") return sum + r.amount / 12;
    return sum + r.amount;
  }, 0);

  return (
    <div className="module-page">
      <div className="welcome-section" style={{ flexWrap: "wrap", gap: "16px" }}>
        <div>
          <h2>Recurring Expenses</h2>
          <p>
            Schedule personal or shared group bills with idempotent backend execution and complete audit history.
          </p>
        </div>

        <button type="button" className="primary-button" onClick={openCreateModal}>
          <Plus size={17} />
          Add Recurring Expense
        </button>
      </div>

      {/* KPI STATS */}
      <div className="stats-grid" style={{ marginBottom: "24px" }}>
        <div className="stat-card">
          <div className="stat-top">
            <span>Active Monthly Commitment</span>
            <div className="stat-icon purple">
              <Repeat size={20} />
            </div>
          </div>
          <h2 className="tabular-nums">
            ₹{totalMonthlyRecurring.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </h2>
          <div className="stat-footer">
            <span className="positive-change">
              {activeItems.length} Active / {recurringList.length} Total Schedules
            </span>
          </div>
        </div>
      </div>

      {/* LIST OF RECURRING ITEMS */}
      <div className="panel">
        <div className="panel-heading">
          <div>
            <h3>Scheduled Bills &amp; Subscriptions</h3>
            <p>Upcoming daily, weekly, monthly, and yearly recurring expenses</p>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: "36px", textAlign: "center", color: "var(--text-muted)" }}>
            Loading recurring schedules...
          </div>
        ) : recurringList.length === 0 ? (
          <div style={{ padding: "40px 20px", textAlign: "center" }}>
            <div className="empty-tx-icon" style={{ margin: "0 auto 12px" }}>
              <Calendar size={24} />
            </div>
            <h4>No recurring expenses scheduled</h4>
            <p style={{ color: "var(--text-muted)", maxWidth: "420px", margin: "4px auto 16px", fontSize: "0.88rem" }}>
              Keep track of recurring rent, broadband, shared group bills, and subscriptions automatically.
            </p>
            <button type="button" className="primary-button" onClick={openCreateModal} style={{ margin: "0 auto" }}>
              <Plus size={16} /> Add First Schedule
            </button>
          </div>
        ) : (
          <div className="mobile-tx-feed">
            {recurringList.map((item) => {
              const st = item.status || (item.is_active ? "active" : "paused");
              const isPaused = st === "paused";
              const isCancelled = st === "cancelled";

              return (
                <div className="mobile-tx-card recurring-item-card" key={item.id}>
                  <div className="mobile-tx-avatar" style={{ backgroundColor: "#EEF2FF", color: "#4F46E5" }}>
                    <CategoryIcon name={item.category_name || item.title} size={18} />
                  </div>

                  <div className="mobile-tx-info" style={{ flex: 1 }}>
                    <div className="recurring-card-top">
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                        <strong className="mobile-tx-title">{item.title}</strong>
                        <span className={`recurring-status-badge status-${st}`}>
                          {st}
                        </span>
                        <span className="recurring-scope-badge">
                          {item.scope === "group" ? (
                            <><Users size={11} /> {item.group_name || "Group"}</>
                          ) : (
                            <><User size={11} /> Personal</>
                          )}
                        </span>
                      </div>
                      <span className="mobile-tx-amount expense tabular-nums">
                        ₹{Number(item.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </span>
                    </div>

                    <div className="recurring-meta-row">
                      <span>
                        <strong style={{ textTransform: "capitalize", color: "#4F46E5" }}>{item.frequency}</strong>
                        {" • "}{item.category_name}
                        {" • "}{item.payment_method || "UPI"}
                        {" • "}Next Due: <strong>{item.next_due_date}</strong>
                        {item.end_date ? ` • Ends: ${item.end_date}` : ""}
                      </span>
                    </div>

                    <div className="recurring-actions-row">
                      {!isCancelled && (
                        <button
                          type="button"
                          className="rec-action-btn primary"
                          onClick={() => handleLogNow(item.id, item.title)}
                        >
                          <CheckCircle2 size={13} /> Log Now
                        </button>
                      )}

                      <button
                        type="button"
                        className="rec-action-btn"
                        onClick={() => openHistory(item)}
                      >
                        <History size={13} /> History
                      </button>

                      {!isCancelled && (
                        <>
                          <button
                            type="button"
                            className="rec-action-btn"
                            onClick={() => openEditModal(item)}
                          >
                            <Edit2 size={13} /> Edit
                          </button>

                          <button
                            type="button"
                            className="rec-action-btn"
                            onClick={() => handlePauseResume(item)}
                          >
                            {isPaused ? <><Play size={13} /> Resume</> : <><Pause size={13} /> Pause</>}
                          </button>

                          <button
                            type="button"
                            className="rec-action-btn warn"
                            onClick={() => handleCancelSchedule(item)}
                          >
                            <XCircle size={13} /> Cancel
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        className="rec-action-btn danger"
                        onClick={() => handleDelete(item.id)}
                        title="Delete recurring schedule"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* CREATE / EDIT MODAL */}
      {showModal && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="modal-card" style={{ maxWidth: "520px" }}>
            <div className="modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div className="modal-icon-badge" style={{ background: "#EEF2FF", color: "#4F46E5" }}>
                  <Repeat size={20} />
                </div>
                <div>
                  <h3>{editingItem ? "Edit Recurring Schedule" : "Add Recurring Expense"}</h3>
                  <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-muted)" }}>
                    Configure personal or group automatic recurrence
                  </p>
                </div>
              </div>
              <button className="modal-close-btn" type="button" onClick={() => setShowModal(false)}>
                <X size={18} />
              </button>
            </div>

            {errorMsg && (
              <div className="auth-alert error" style={{ margin: "14px 20px 0" }}>
                <AlertCircle size={16} />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div className="modal-body" style={{ padding: "18px 20px", maxHeight: "72vh", overflowY: "auto" }}>
                {/* Scope selector */}
                <div className="form-group">
                  <label>Expense Scope</label>
                  <div className="scope-toggle-pills">
                    <button
                      type="button"
                      className={`scope-pill ${formData.scope === "personal" ? "active" : ""}`}
                      onClick={() => setFormData({ ...formData, scope: "personal", group_id: "" })}
                    >
                      <User size={14} /> Personal Expense
                    </button>
                    <button
                      type="button"
                      className={`scope-pill ${formData.scope === "group" ? "active" : ""}`}
                      onClick={() => setFormData({ ...formData, scope: "group" })}
                    >
                      <Users size={14} /> Group Shared Expense
                    </button>
                  </div>
                </div>

                {formData.scope === "group" && (
                  <div className="form-group">
                    <label>Select Group *</label>
                    <select
                      required
                      value={formData.group_id}
                      onChange={(e) => setFormData({ ...formData, group_id: e.target.value })}
                    >
                      <option value="">-- Choose a group --</option>
                      {groups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({g.member_count || 1} members)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="form-group">
                  <label>Title *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Room Rent, Broadband Wi-Fi, Netflix"
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                  />
                </div>

                <div className="responsive-grid-2">
                  <div className="form-group">
                    <label>Amount (₹) *</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      placeholder="0.00"
                      value={formData.amount}
                      onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label>Frequency</label>
                    <select
                      value={formData.frequency}
                      onChange={(e) => setFormData({ ...formData, frequency: e.target.value })}
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                  </div>
                </div>

                <div className="responsive-grid-2">
                  <div className="form-group">
                    <label>Category</label>
                    <select
                      value={formData.category_name}
                      onChange={(e) => setFormData({ ...formData, category_name: e.target.value })}
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label>Payment Method</label>
                    <select
                      value={formData.payment_method}
                      onChange={(e) => setFormData({ ...formData, payment_method: e.target.value })}
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>{pm}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="responsive-grid-2">
                  <div className="form-group">
                    <label>Start Date *</label>
                    <input
                      type="date"
                      required
                      value={formData.start_date}
                      onChange={(e) => setFormData({ ...formData, start_date: e.target.value })}
                    />
                  </div>
                  <div className="form-group">
                    <label>Next Due Date *</label>
                    <input
                      type="date"
                      required
                      value={formData.next_due_date}
                      onChange={(e) => setFormData({ ...formData, next_due_date: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>End Date (Optional)</label>
                  <input
                    type="date"
                    value={formData.end_date}
                    onChange={(e) => setFormData({ ...formData, end_date: e.target.value })}
                  />
                </div>

                <div className="form-group">
                  <label>Description / Notes (Optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. Monthly house rent split equally"
                    value={formData.notes}
                    onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                  />
                </div>
              </div>

              <div className="modal-footer" style={{ padding: "14px 20px" }}>
                <button type="button" className="secondary-button" onClick={() => setShowModal(false)} disabled={submitting}>
                  Cancel
                </button>
                <button type="submit" className="primary-button" disabled={submitting}>
                  {submitting ? "Saving..." : editingItem ? "Update Schedule" : "Create Schedule"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EXECUTION HISTORY MODAL */}
      {historyItem && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setHistoryItem(null); }}>
          <div className="modal-card" style={{ maxWidth: "480px" }}>
            <div className="modal-header">
              <div>
                <h3>Execution History</h3>
                <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-muted)" }}>
                  {historyItem.title} • {historyItem.frequency}
                </p>
              </div>
              <button className="modal-close-btn" type="button" onClick={() => setHistoryItem(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ padding: "18px 20px", maxHeight: "60vh", overflowY: "auto" }}>
              {historyLoading ? (
                <p style={{ textAlign: "center", color: "var(--text-muted)" }}>Loading execution log...</p>
              ) : historyRows.length === 0 ? (
                <p style={{ textAlign: "center", color: "var(--text-muted)", padding: "20px 0" }}>
                  No executions recorded yet for this schedule.
                </p>
              ) : (
                <div className="history-list">
                  {historyRows.map((row) => (
                    <div key={row.id} className="history-item-row">
                      <div>
                        <strong>Occurrence: {row.execution_date}</strong>
                        <span style={{ display: "block", fontSize: "0.8rem", color: "var(--text-muted)" }}>
                          {row.notes || `Executed ${row.executed_at}`}
                        </span>
                      </div>
                      <span className="status-pill pill-normal">{row.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
