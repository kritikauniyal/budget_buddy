import React, { useState, useEffect } from "react";
import {
  PiggyBank,
  Plus,
  Edit2,
  Trash2,
  ArrowUpCircle,
  ArrowDownCircle,
  History,
  Target,
  Calendar,
  CheckCircle2,
  X
} from "lucide-react";
import api from "../../services/api";
import { confirmDelete, showError, showSuccess } from "../../utils/swal";
import PageSkeleton from "../../components/common/LoadingSkeleton";

export default function SavingsPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  const [showGoalModal, setShowGoalModal] = useState(false);
  const [editingGoal, setEditingGoal] = useState(null);
  const [goalForm, setGoalForm] = useState({
    name: "",
    target_amount: "",
    saved_amount: "0",
    target_date: "",
    description: "",
  });

  const [actionModal, setActionModal] = useState(null); // { type: 'deposit' | 'withdraw', goal }
  const [actionAmount, setActionAmount] = useState("");
  const [actionNote, setActionNote] = useState("");

  const [historyGoal, setHistoryGoal] = useState(null);
  const [historyItems, setHistoryItems] = useState([]);
  const [submitting, setSubmitting] = useState(false);

  const loadSavings = async () => {
    setLoading(true);
    try {
      const res = await api.getSavingsGoals();
      setData(res);
    } catch (err) {
      showError("Could not load savings goals", err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSavings();
  }, []);

  const openCreateModal = () => {
    setEditingGoal(null);
    setGoalForm({
      name: "",
      target_amount: "",
      saved_amount: "0",
      target_date: "",
      description: "",
    });
    setShowGoalModal(true);
  };

  const openEditModal = (goal) => {
    setEditingGoal(goal);
    setGoalForm({
      name: goal.name,
      target_amount: String(goal.target_amount),
      saved_amount: String(goal.saved_amount),
      target_date: goal.target_date || "",
      description: goal.description || "",
    });
    setShowGoalModal(true);
  };

  const handleSaveGoal = async (e) => {
    e.preventDefault();
    if (!goalForm.name.trim() || !goalForm.target_amount) return;
    setSubmitting(true);
    try {
      const payload = {
        name: goalForm.name.trim(),
        target_amount: parseFloat(goalForm.target_amount),
        saved_amount: parseFloat(goalForm.saved_amount || 0),
        target_date: goalForm.target_date || null,
        description: goalForm.description.trim() || null,
      };
      if (editingGoal) {
        await api.updateSavingsGoal(editingGoal.id, payload);
        showSuccess("Savings goal updated!");
      } else {
        await api.createSavingsGoal(payload);
        showSuccess("Savings goal created!");
      }
      setShowGoalModal(false);
      await loadSavings();
    } catch (err) {
      showError("Failed to save goal", err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteGoal = async (goal) => {
    const ok = await confirmDelete({
      title: `Delete "${goal.name}"?`,
      text: "This savings goal and its contribution history will be deleted.",
      confirmButtonText: "Yes, delete",
    });
    if (!ok) return;
    try {
      await api.deleteSavingsGoal(goal.id);
      showSuccess("Savings goal deleted");
      await loadSavings();
    } catch (err) {
      showError("Failed to delete goal", err.message);
    }
  };

  const handleAmountActionSubmit = async (e) => {
    e.preventDefault();
    if (!actionModal || !actionAmount) return;
    const num = parseFloat(actionAmount);
    if (!num || num <= 0) {
      showError("Invalid amount", "Please enter an amount greater than ₹0.");
      return;
    }
    setSubmitting(true);
    try {
      if (actionModal.type === "deposit") {
        await api.depositSavingsGoal(actionModal.goal.id, num, actionNote);
        showSuccess(`Added ₹${num.toLocaleString("en-IN")} to ${actionModal.goal.name}!`);
      } else {
        await api.withdrawSavingsGoal(actionModal.goal.id, num, actionNote);
        showSuccess(`Withdrew ₹${num.toLocaleString("en-IN")} from ${actionModal.goal.name}.`);
      }
      setActionModal(null);
      setActionAmount("");
      setActionNote("");
      await loadSavings();
    } catch (err) {
      showError("Transaction failed", err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenHistory = async (goal) => {
    setHistoryGoal(goal);
    setHistoryItems([]);
    try {
      const list = await api.getSavingsGoalHistory(goal.id);
      setHistoryItems(list || []);
    } catch (err) {
      showError("Could not load history", err.message);
    }
  };

  if (loading && !data) {
    return <PageSkeleton cards={3} />;
  }

  const goals = data?.goals || [];

  return (
    <div className="module-page">
      <div className="welcome-section" style={{ flexWrap: "wrap", gap: "16px" }}>
        <div>
          <h2>Savings Goals</h2>
          <p>Build emergency funds, travel budgets, and long-term milestones step by step.</p>
        </div>

        <button type="button" className="primary-button" onClick={openCreateModal}>
          <Plus size={17} />
          <span>New Savings Goal</span>
        </button>
      </div>

      {/* KPI SUMMARY */}
      <div className="stats-grid" style={{ marginBottom: "22px" }}>
        <div className="stat-card">
          <div className="stat-top">
            <span>Total Saved Across Goals</span>
            <div className="stat-icon teal">
              <PiggyBank size={19} />
            </div>
          </div>
          <h2 className="tabular-nums">
            ₹{(data?.total_saved || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </h2>
          <div className="stat-footer">
            <span className="positive-change">{data?.overall_progress || 0}% of total targets</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Combined Goal Targets</span>
            <div className="stat-icon indigo">
              <Target size={19} />
            </div>
          </div>
          <h2 className="tabular-nums">
            ₹{(data?.total_target || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </h2>
          <div className="stat-footer">
            <span>
              {data?.active_goals || 0} Active • {data?.completed_goals || 0} Completed
            </span>
          </div>
        </div>
      </div>

      {/* GOALS GRID */}
      {goals.length === 0 ? (
        <div className="panel" style={{ textAlign: "center", padding: "44px 20px" }}>
          <div className="empty-tx-icon" style={{ margin: "0 auto 12px" }}>
            <PiggyBank size={26} />
          </div>
          <h4>No savings goals yet</h4>
          <p style={{ color: "var(--text-muted)", maxWidth: "420px", margin: "6px auto 18px", fontSize: "0.88rem" }}>
            Create goals for emergency savings, gadgets, vacations, or home deposits and track every contribution.
          </p>
          <button type="button" className="primary-button" onClick={openCreateModal}>
            <Plus size={16} />
            <span>Create Your First Goal</span>
          </button>
        </div>
      ) : (
        <div className="savings-goals-grid">
          {goals.map((g) => {
            const pct = Math.min(100, g.progress_percentage || 0);
            const isCompleted = g.status === "completed";
            return (
              <div key={g.id} className={`savings-goal-card ${isCompleted ? "completed" : ""}`}>
                <div className="savings-goal-header">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                      <h3>{g.name}</h3>
                      {isCompleted && (
                        <span className="status-pill pill-normal" style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                          <CheckCircle2 size={12} /> Completed
                        </span>
                      )}
                    </div>
                    {g.description && <p className="savings-goal-desc">{g.description}</p>}
                  </div>

                  <div style={{ display: "flex", gap: "4px" }}>
                    <button type="button" className="icon-button" onClick={() => handleOpenHistory(g)} title="History">
                      <History size={15} />
                    </button>
                    <button type="button" className="icon-button" onClick={() => openEditModal(g)} title="Edit Goal">
                      <Edit2 size={15} />
                    </button>
                    <button type="button" className="icon-button" style={{ color: "#dc2626" }} onClick={() => handleDeleteGoal(g)} title="Delete Goal">
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="savings-goal-amounts tabular-nums">
                  <div>
                    <span>Saved</span>
                    <strong style={{ color: "#0D9488" }}>₹{g.saved_amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                  </div>
                  <div>
                    <span>Remaining</span>
                    <strong>₹{g.remaining_amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                  </div>
                  <div>
                    <span>Target</span>
                    <strong>₹{g.target_amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>
                  </div>
                </div>

                <div className="budget-progress-track" style={{ margin: "10px 0 6px" }}>
                  <div
                    className={`budget-progress-fill ${isCompleted ? "healthy" : "normal"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                <div className="savings-goal-meta">
                  <strong>{g.progress_percentage}% achieved</strong>
                  {g.target_date && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
                      <Calendar size={12} /> Target: {g.target_date}
                    </span>
                  )}
                </div>

                <div className="savings-goal-actions">
                  <button
                    type="button"
                    className="primary-button"
                    style={{ flex: 1, padding: "8px 12px", fontSize: "0.82rem" }}
                    onClick={() => {
                      setActionAmount("");
                      setActionNote("");
                      setActionModal({ type: "deposit", goal: g });
                    }}
                  >
                    <ArrowUpCircle size={15} />
                    <span>Add Money</span>
                  </button>
                  <button
                    type="button"
                    className="outline-button"
                    style={{ flex: 1, padding: "8px 12px", fontSize: "0.82rem" }}
                    disabled={g.saved_amount <= 0}
                    onClick={() => {
                      setActionAmount("");
                      setActionNote("");
                      setActionModal({ type: "withdraw", goal: g });
                    }}
                  >
                    <ArrowDownCircle size={15} />
                    <span>Withdraw</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT GOAL MODAL */}
      {showGoalModal && (
        <div className="modal-backdrop" onClick={() => setShowGoalModal(false)}>
          <div className="modal-card" style={{ maxWidth: "480px" }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{editingGoal ? "Edit Savings Goal" : "Create Savings Goal"}</h3>
                <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
                  Does not count as an expense unless logged separately.
                </p>
              </div>
              <button type="button" className="modal-close-button" onClick={() => setShowGoalModal(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveGoal}>
              <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div className="form-group">
                  <label>Goal Name *</label>
                  <input
                    required
                    type="text"
                    className="form-input"
                    placeholder="e.g. Emergency Fund, Goa Trip, Laptop"
                    value={goalForm.name}
                    onChange={(e) => setGoalForm({ ...goalForm, name: e.target.value })}
                  />
                </div>
                <div className="form-group-row">
                  <div className="form-group" style={{ flex: 1 }}>
                    <label>Target Amount (₹) *</label>
                    <input
                      required
                      type="number"
                      min="1"
                      step="any"
                      className="form-input"
                      placeholder="50000"
                      value={goalForm.target_amount}
                      onChange={(e) => setGoalForm({ ...goalForm, target_amount: e.target.value })}
                    />
                  </div>
                  <div className="form-group" style={{ flex: 1 }}>
                    <label>Saved So Far (₹)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      className="form-input"
                      value={goalForm.saved_amount}
                      onChange={(e) => setGoalForm({ ...goalForm, saved_amount: e.target.value })}
                    />
                  </div>
                </div>
                <div className="form-group">
                  <label>Target Date (Optional)</label>
                  <input
                    type="date"
                    className="form-input"
                    value={goalForm.target_date}
                    onChange={(e) => setGoalForm({ ...goalForm, target_date: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label>Description (Optional)</label>
                  <textarea
                    rows={2}
                    className="form-input"
                    placeholder="Why are you saving for this goal?"
                    value={goalForm.description}
                    onChange={(e) => setGoalForm({ ...goalForm, description: e.target.value })}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-button" onClick={() => setShowGoalModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="primary-button" disabled={submitting}>
                  {submitting ? "Saving..." : editingGoal ? "Save Changes" : "Create Goal"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DEPOSIT / WITHDRAW MODAL */}
      {actionModal && (
        <div className="modal-backdrop" onClick={() => setActionModal(null)}>
          <div className="modal-card" style={{ maxWidth: "430px" }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>{actionModal.type === "deposit" ? "Add Money to Goal" : "Withdraw from Goal"}</h3>
                <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
                  {actionModal.goal.name} (Saved: ₹{actionModal.goal.saved_amount.toLocaleString("en-IN")})
                </p>
              </div>
              <button type="button" className="modal-close-button" onClick={() => setActionModal(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAmountActionSubmit}>
              <div className="modal-body" style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                <div className="form-group">
                  <label>Amount (₹) *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="any"
                    className="form-input"
                    placeholder="1000"
                    value={actionAmount}
                    onChange={(e) => setActionAmount(e.target.value)}
                    autoFocus
                  />
                </div>
                <div className="form-group">
                  <label>Note (Optional)</label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Monthly salary transfer"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-button" onClick={() => setActionModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="primary-button" disabled={submitting}>
                  {submitting ? "Processing..." : actionModal.type === "deposit" ? "Add Money" : "Withdraw"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GOAL HISTORY MODAL */}
      {historyGoal && (
        <div className="modal-backdrop" onClick={() => setHistoryGoal(null)}>
          <div className="modal-card" style={{ maxWidth: "480px" }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Goal History: {historyGoal.name}</h3>
                <p style={{ margin: "2px 0 0", fontSize: "0.82rem", color: "#64748b" }}>
                  Deposits &amp; withdrawals recorded for this goal
                </p>
              </div>
              <button type="button" className="modal-close-button" onClick={() => setHistoryGoal(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {historyItems.length === 0 ? (
                <p style={{ textAlign: "center", color: "#64748b", padding: "20px 0" }}>
                  No contributions or withdrawals logged yet.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {historyItems.map((tx) => (
                    <div key={tx.id} className="dash-compact-row">
                      <div className="dash-compact-text">
                        <strong>{tx.note || (tx.tx_type === "deposit" ? "Added Savings" : "Withdrawal")}</strong>
                        <span>{tx.created_at}</span>
                      </div>
                      <strong
                        className="tabular-nums"
                        style={{ color: tx.tx_type === "deposit" ? "#0D9488" : "#DC2626" }}
                      >
                        {tx.tx_type === "deposit" ? "+" : "-"}₹{tx.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </strong>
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
