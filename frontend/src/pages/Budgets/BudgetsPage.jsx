import React, { useState, useEffect } from "react";
import {
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  Edit3,
  Trash2,
  Calendar,
  Plus,
  X,
} from "lucide-react";
import api from "../../services/api";
import { confirmDelete, showError, showSuccess } from "../../utils/swal";
import { CategoryIcon } from "../../utils/icons";
import PageSkeleton from "../../components/common/LoadingSkeleton";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export default function BudgetsPage() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [budgetData, setBudgetData] = useState(null);
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const [totalBudgetInput, setTotalBudgetInput] = useState("");
  const [startDateInput, setStartDateInput] = useState("");
  const [endDateInput, setEndDateInput] = useState("");
  const [catLimits, setCatLimits] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const loadBudgets = async (m = month, y = year) => {
    setLoading(true);
    try {
      const data = await api.getBudgets(m, y);
      setBudgetData(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBudgets(month, year);
  }, [month, year]);

  const openEditor = () => {
    setTotalBudgetInput(
      budgetData?.total_budget > 0 ? String(budgetData.total_budget) : ""
    );
    setStartDateInput(budgetData?.start_date || "");
    setEndDateInput(budgetData?.end_date || "");
    const initialCats = {};
    (budgetData?.categories || []).forEach((c) => {
      if (c.budgeted_amount > 0) {
        initialCats[c.category_id] = String(c.budgeted_amount);
      }
    });
    setCatLimits(initialCats);
    setShowModal(true);
  };

  const handleSaveBudget = async (e) => {
    e.preventDefault();
    const numericTotal = parseFloat(totalBudgetInput || "0");
    if (Number.isNaN(numericTotal) || numericTotal < 0) {
      showError("Invalid Budget", "Enter a valid non-negative monthly budget.");
      return;
    }

    if (startDateInput && endDateInput && startDateInput > endDateInput) {
      showError("Invalid Date Range", "Start date must be on or before end date.");
      return;
    }

    const category_budgets = Object.entries(catLimits)
      .map(([catId, val]) => ({
        category_id: Number(catId),
        budgeted_amount: parseFloat(val || "0"),
      }))
      .filter((item) => !Number.isNaN(item.budgeted_amount) && item.budgeted_amount > 0);

    setSubmitting(true);
    try {
      await api.saveBudget({
        month,
        year,
        total_budget: numericTotal,
        start_date: startDateInput || null,
        end_date: endDateInput || null,
        category_budgets,
      });
      setShowModal(false);
      showSuccess("Budget settings saved successfully!");
      window.dispatchEvent(new Event("finmate-notifications-updated"));
      await loadBudgets(month, year);
    } catch (err) {
      showError("Failed to update budget", err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteOverallBudget = async () => {
    if (!budgetData?.budget_id) return;
    const confirmed = await confirmDelete({
      title: "Delete Monthly Budget?",
      text: `Remove the ${MONTHS[month - 1]} ${year} budget and its category limits? Confirmed expenses will remain untouched.`,
      confirmButtonText: "Delete Budget",
    });
    if (!confirmed) return;

    try {
      await api.deleteBudget(budgetData.budget_id);
      showSuccess("Monthly budget deleted");
      await loadBudgets(month, year);
    } catch (err) {
      showError("Delete failed", err.message);
    }
  };

  const handleDeleteCategoryLimit = async (cat) => {
    const confirmed = await confirmDelete({
      title: `Remove ${cat.category_name} Limit?`,
      text: `Clear the ₹${cat.budgeted_amount.toLocaleString("en-IN")} limit for ${cat.category_name} in ${MONTHS[month - 1]} ${year}?`,
      confirmButtonText: "Remove Limit",
    });
    if (!confirmed) return;

    try {
      await api.deleteCategoryBudget(cat.category_id, month, year);
      showSuccess(`${cat.category_name} budget limit removed`);
      await loadBudgets(month, year);
    } catch (err) {
      showError("Delete failed", err.message);
    }
  };

  if (loading && !budgetData) {
    return <PageSkeleton cards={2} />;
  }

  const utilization = Number(budgetData?.utilization_percentage || 0);
  const status = budgetData?.alert_status || "normal";
  const isExceeded = status === "exceeded_100";
  const isLimitReached = status === "limit_100";
  const isWarning = status === "warning_80";
  const hasOverallBudget = Number(budgetData?.total_budget || 0) > 0;

  const activeCategories = (budgetData?.categories || []).filter(
    (c) => c.budgeted_amount > 0 || c.spent_amount > 0
  );

  return (
    <div className="module-page">
      <div className="welcome-section" style={{ flexWrap: "wrap", gap: "14px" }}>
        <div>
          <h2>Budgets &amp; Smart Alerts</h2>
          <p>
            Track monthly and category limits using confirmed expenses only. Automatic alerts fire at 80%, 100%, and overspending.
          </p>
        </div>

        <div className="budgets-toolbar-controls">
          <select
            aria-label="Select Month"
            className="filter-select-compact"
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
          >
            {MONTHS.map((label, idx) => (
              <option key={label} value={idx + 1}>
                {label}
              </option>
            ))}
          </select>

          <select
            aria-label="Select Year"
            className="filter-select-compact"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
          </select>

          <button type="button" className="primary-button" onClick={openEditor}>
            <Edit3 size={16} />
            {hasOverallBudget ? "Edit Budget & Limits" : "Set Budget"}
          </button>

          {budgetData?.budget_id && (
            <button
              type="button"
              className="danger-outline-btn"
              onClick={handleDeleteOverallBudget}
              title="Delete this period's budget"
            >
              <Trash2 size={15} />
              <span className="hide-xs">Delete</span>
            </button>
          )}
        </div>
      </div>

      {/* THRESHOLD ALERTS */}
      {isExceeded && (
        <div className="budget-alert-banner danger">
          <AlertOctagon size={22} />
          <div>
            <strong>Overspending Alert: Monthly Budget Exceeded ({utilization}%)</strong>
            <p>
              You have spent ₹{Number(budgetData?.total_spent || 0).toLocaleString("en-IN")}, exceeding your ₹
              {Number(budgetData?.total_budget || 0).toLocaleString("en-IN")} goal.
            </p>
          </div>
        </div>
      )}

      {isLimitReached && (
        <div className="budget-alert-banner danger">
          <AlertOctagon size={22} />
          <div>
            <strong>100% Budget Limit Reached</strong>
            <p>
              Your monthly budget limit of ₹{Number(budgetData?.total_budget || 0).toLocaleString("en-IN")} has been reached.
            </p>
          </div>
        </div>
      )}

      {isWarning && (
        <div className="budget-alert-banner warning">
          <AlertTriangle size={22} />
          <div>
            <strong>80% Budget Threshold Warning</strong>
            <p>
              You have used {utilization}% of your budget for {MONTHS[month - 1]}. ₹
              {Number(budgetData?.remaining_budget || 0).toLocaleString("en-IN")} remains.
            </p>
          </div>
        </div>
      )}

      {/* OVERALL BUDGET CARD */}
      <div className="budget-overview-card">
        <div className="budget-overview-header">
          <div>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <Calendar size={14} />
              {MONTHS[month - 1]} {year} Budget
              {budgetData?.start_date && budgetData?.end_date
                ? ` (${budgetData.start_date} to ${budgetData.end_date})`
                : ""}
            </span>
            <h3>
              {hasOverallBudget
                ? `₹${Number(budgetData.total_budget).toLocaleString("en-IN")}`
                : "No Monthly Limit Set"}
            </h3>
          </div>

          <div className="budget-overview-stats">
            <div>
              <span>Confirmed Spent</span>
              <strong>₹{Number(budgetData?.total_spent || 0).toLocaleString("en-IN")}</strong>
            </div>
            <div>
              <span>Remaining</span>
              <strong style={{ color: isExceeded || isLimitReached ? "#dc2626" : "#0D9488" }}>
                ₹{Number(budgetData?.remaining_budget || 0).toLocaleString("en-IN")}
              </strong>
            </div>
          </div>
        </div>

        <div className="budget-progress-track">
          <div
            className={`budget-progress-fill ${
              isExceeded || isLimitReached ? "danger" : isWarning ? "warning" : "normal"
            }`}
            style={{ width: `${Math.min(100, utilization)}%` }}
          />
        </div>

        <div className="budget-progress-meta">
          <span>0%</span>
          <span>{hasOverallBudget ? `${utilization}% Utilized` : "Set a limit to monitor utilization"}</span>
          <span>100%</span>
        </div>
      </div>

      {/* CATEGORY BREAKDOWNS */}
      <div className="panel-heading" style={{ margin: "24px 0 14px" }}>
        <div>
          <h3 style={{ fontSize: "16px", margin: 0, color: "var(--text-main)" }}>
            Category-Wise Spending Limits
          </h3>
          <p style={{ margin: "2px 0 0", fontSize: "0.84rem", color: "var(--text-muted)" }}>
            Monitor individual expense categories independently with 80% / 100% threshold alerts.
          </p>
        </div>
        <button type="button" className="outline-button" onClick={openEditor}>
          <Plus size={15} />
          Configure Limits
        </button>
      </div>

      {activeCategories.length === 0 ? (
        <div className="panel" style={{ textAlign: "center", padding: "32px 20px" }}>
          <CheckCircle2 size={28} style={{ color: "#4F46E5", marginBottom: "8px" }} />
          <h4 style={{ margin: "0 0 6px" }}>No category budgets or spending in {MONTHS[month - 1]}</h4>
          <p style={{ color: "var(--text-muted)", fontSize: "0.88rem", margin: "0 0 14px" }}>
            Click &ldquo;Configure Limits&rdquo; to assign monthly budgets per category (e.g., Food, Grocery, Travel).
          </p>
          <button type="button" className="primary-button" onClick={openEditor} style={{ margin: "0 auto" }}>
            Configure Category Budgets
          </button>
        </div>
      ) : (
        <div className="category-budgets-grid">
          {activeCategories.map((cat) => {
            const catUtil = Number(cat.utilization_percentage || 0);
            const catStatus = cat.alert_status || "normal";
            const catExceeded = catStatus === "exceeded_100";
            const catLimitReached = catStatus === "limit_100";
            const catWarning = catStatus === "warning_80";
            const hasLimit = Number(cat.budgeted_amount || 0) > 0;

            return (
              <div className="category-budget-card" key={cat.category_id}>
                <div className="cat-card-top">
                  <div className="cat-icon-title">
                    <span className="cat-bubble" style={{ background: "#EEF2FF", color: "#4F46E5" }}>
                      <CategoryIcon name={cat.category_name} size={17} />
                    </span>
                    <div>
                      <strong>{cat.category_name}</strong>
                      <span>
                        {hasLimit
                          ? `Limit: ₹${Number(cat.budgeted_amount).toLocaleString("en-IN")}`
                          : "No limit set"}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span
                      className={`status-pill ${
                        catExceeded || catLimitReached
                          ? "pill-danger"
                          : catWarning
                          ? "pill-warning"
                          : "pill-normal"
                      }`}
                    >
                      {catExceeded
                        ? "Overspent"
                        : catLimitReached
                        ? "100% Limit"
                        : catWarning
                        ? "80% Alert"
                        : hasLimit
                        ? "On Track"
                        : "Tracked"}
                    </span>

                    {hasLimit && (
                      <button
                        type="button"
                        className="icon-btn-subtle danger"
                        onClick={() => handleDeleteCategoryLimit(cat)}
                        title={`Delete ${cat.category_name} limit`}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="budget-progress-track small">
                  <div
                    className={`budget-progress-fill ${
                      catExceeded || catLimitReached ? "danger" : catWarning ? "warning" : "normal"
                    }`}
                    style={{ width: `${Math.min(100, hasLimit ? catUtil : 0)}%` }}
                  />
                </div>

                <div className="cat-card-footer">
                  <span>Spent: ₹{Number(cat.spent_amount).toLocaleString("en-IN")}</span>
                  <span>
                    {hasLimit
                      ? `Remaining: ₹${Number(cat.remaining_amount).toLocaleString("en-IN")}`
                      : "Click Edit to add limit"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* EDIT OVERALL & CATEGORY BUDGETS MODAL */}
      {showModal && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}>
          <div className="modal-card" style={{ maxWidth: "560px" }}>
            <div className="modal-header">
              <div>
                <h3>Configure Budgets — {MONTHS[month - 1]} {year}</h3>
                <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--text-muted)" }}>
                  Set your overall target, optional custom period, and category limits.
                </p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setShowModal(false)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveBudget}>
              <div className="modal-body" style={{ padding: "18px 20px", maxHeight: "70vh", overflowY: "auto" }}>
                <div className="form-group">
                  <label>Total Monthly Budget (₹) *</label>
                  <input
                    required
                    type="number"
                    min="0"
                    step="100"
                    placeholder="e.g. 25000"
                    value={totalBudgetInput}
                    onChange={(e) => setTotalBudgetInput(e.target.value)}
                  />
                </div>

                <div className="responsive-grid-2">
                  <div className="form-group">
                    <label>Custom Start Date (Optional)</label>
                    <input
                      type="date"
                      value={startDateInput}
                      onChange={(e) => setStartDateInput(e.target.value)}
                    />
                  </div>
                  <div className="form-group">
                    <label>Custom End Date (Optional)</label>
                    <input
                      type="date"
                      value={endDateInput}
                      onChange={(e) => setEndDateInput(e.target.value)}
                    />
                  </div>
                </div>

                <div style={{ marginTop: "12px", borderTop: "1px solid var(--border-color, #e2e8f0)", paddingTop: "14px" }}>
                  <label style={{ display: "block", marginBottom: "10px", fontWeight: 600 }}>
                    Category-Wise Limits (Optional)
                  </label>
                  <div className="budget-cat-editor-grid">
                    {(budgetData?.categories || []).map((cat) => (
                      <div key={cat.category_id} className="budget-cat-editor-row">
                        <div className="budget-cat-editor-label">
                          <CategoryIcon name={cat.category_name} size={15} />
                          <span>{cat.category_name}</span>
                        </div>
                        <input
                          type="number"
                          min="0"
                          step="50"
                          placeholder="0 (No limit)"
                          value={catLimits[cat.category_id] ?? ""}
                          onChange={(e) =>
                            setCatLimits((prev) => ({
                              ...prev,
                              [cat.category_id]: e.target.value,
                            }))
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="modal-footer" style={{ padding: "14px 20px" }}>
                <button type="button" className="secondary-button" onClick={() => setShowModal(false)} disabled={submitting}>
                  Cancel
                </button>
                <button type="submit" className="primary-button" disabled={submitting}>
                  {submitting ? "Saving..." : "Save Budget"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
