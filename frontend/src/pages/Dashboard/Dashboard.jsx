import React, { useState, useMemo } from "react";
import {
  Wallet,
  ArrowDownRight,
  ArrowUpRight,
  CircleDollarSign,
  PiggyBank,
  Calendar,
  AlertTriangle,
  AlertOctagon,
  ArrowRight,
  Plus,
  Users,
  ChevronRight,
  Receipt,
  Repeat,
  Target,
  BarChart3,
  Eye,
  EyeOff
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell
} from "recharts";
import AddPersonalExpenseModal from "../../components/expenses/AddPersonalExpenseModal";
import AddPersonalIncomeModal from "../../components/expenses/AddPersonalIncomeModal";
import { CategoryIcon, GroupTypeIcon, getGroupVisuals } from "../../utils/icons";

export default function Dashboard({
  summary = {},
  spendingData = [],
  categoryData = [],
  transactions = [],
  recurringBills = [],
  userGroups = [],
  savingsData = null,
  pendingSummary = null,
  period = "this_month",
  onPeriodChange,
  startDate = "",
  endDate = "",
  onDateChange,
  onAddExpense,
  onRefresh,
  onNavigate,
  onOpenGroup
}) {
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showIncomeModal, setShowIncomeModal] = useState(false);
  const [hideBalances, setHideBalances] = useState(
    () => localStorage.getItem("finmate_hide_balances") === "true"
  );
  const [selectedDayIso, setSelectedDayIso] = useState(null);

  const togglePrivacy = () => {
    const next = !hideBalances;
    setHideBalances(next);
    localStorage.setItem("finmate_hide_balances", String(next));
  };

  const formatAmount = (val) =>
    val != null
      ? `₹${Number(val).toLocaleString("en-IN", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2
        })}`
      : "₹0.00";

  const displayMoney = (val, prefix = "") =>
    hideBalances ? `${prefix}₹••••` : `${prefix}${formatAmount(val)}`;

  // Real 7-day daily summary strip computed purely from DB transactions
  const weekDays = useMemo(() => {
    const days = [];
    const today = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = d.toISOString().split("T")[0];
      const dayTxs = (transactions || []).filter((t) => String(t.date || "").startsWith(iso));
      const dayInc = dayTxs
        .filter((t) => t.type === "income")
        .reduce((acc, t) => acc + Number(t.amount || 0), 0);
      const dayExp = dayTxs
        .filter((t) => t.type !== "income")
        .reduce((acc, t) => acc + Number(t.amount || 0), 0);
      days.push({
        iso,
        short: d.toLocaleDateString("en-US", { weekday: "short" }),
        num: d.getDate(),
        isToday: i === 0,
        count: dayTxs.length,
        income: dayInc,
        expense: dayExp
      });
    }
    return days;
  }, [transactions]);

  const activeDaySummary = useMemo(
    () => (selectedDayIso ? weekDays.find((d) => d.iso === selectedDayIso) : null),
    [selectedDayIso, weekDays]
  );

  const visibleTransactions = useMemo(() => {
    const list = transactions || [];
    if (!selectedDayIso) return list.slice(0, 8);
    return list.filter((t) => String(t.date || "").startsWith(selectedDayIso));
  }, [transactions, selectedDayIso]);

  const totalInc = summary.total_income ?? 0;
  const totalExp = summary.total_expenses ?? 0;
  const availBal = summary.available_balance ?? 0;
  const budget = summary.monthly_budget ?? 0;
  const remBudget = summary.remaining_budget ?? 0;
  const savings = summary.total_savings ?? 0;
  const highestCat = summary.highest_spending_category || "None";
  const highestAmt = summary.highest_spending_amount || 0;
  const budgetUtilization = summary.budget_utilization ?? 0;

  const activeBills = (recurringBills || []).filter((b) => b.is_active !== false);
  const groupsList = userGroups || [];

  const periodOptions = [
    { id: "today", label: "Today" },
    { id: "this_week", label: "This Week" },
    { id: "this_month", label: "This Month" },
    { id: "last_month", label: "Last Month" },
    { id: "custom", label: "Custom Range" }
  ];

  const handleAfterCreate = async () => {
    if (onRefresh) {
      await onRefresh();
    } else if (onAddExpense) {
      window.location.reload();
    }
  };

  return (
    <div className="dashboard-container">
      {/* ============================================================== */}
      {/* 1. MOBILE-ONLY VIEW (Smartphones < 768px)                      */}
      {/* ============================================================== */}
      <div className="mobile-only-section">
        {/* Mobile Hero Financial Wallet Card */}
        <section className="finance-hero-card">
          <div className="hero-card-glow" />
          <div className="hero-card-top">
            <div className="hero-balance-label">
              <Wallet size={15} className="hero-wallet-icon" />
              <span>Available Balance</span>
              <button
                type="button"
                className="hero-privacy-toggle"
                onClick={togglePrivacy}
                aria-label={hideBalances ? "Show balances" : "Hide balances"}
                title={hideBalances ? "Show balances" : "Hide balances"}
              >
                {hideBalances ? <Eye size={14} /> : <EyeOff size={14} />}
              </button>
            </div>
            <span className={`hero-status-pill ${availBal >= 0 ? "healthy" : "deficit"}`}>
              {availBal >= 0 ? "Healthy" : "Low Funds"}
            </span>
          </div>

          <div className="hero-balance-display">
            <h1
              className="hero-balance-number tabular-nums"
              style={{ color: availBal >= 0 ? "#ffffff" : "#fecaca" }}
            >
              {displayMoney(availBal)}
            </h1>
            <p className="hero-net-hint">Current net balance across personal accounts</p>
          </div>

          <div className="hero-cashflow-row">
            <div className="cashflow-pill income">
              <div className="cashflow-icon-circle green">
                <ArrowDownRight size={15} />
              </div>
              <div className="cashflow-data">
                <span className="cashflow-label">Income</span>
                <strong className="cashflow-val tabular-nums">{displayMoney(totalInc, "+")}</strong>
              </div>
            </div>

            <div className="cashflow-pill expense">
              <div className="cashflow-icon-circle orange">
                <ArrowUpRight size={15} />
              </div>
              <div className="cashflow-data">
                <span className="cashflow-label">Expenses</span>
                <strong className="cashflow-val tabular-nums">{displayMoney(totalExp, "-")}</strong>
              </div>
            </div>
          </div>

          <div className="hero-actions-row">
            <button
              type="button"
              className="hero-action-btn primary-action"
              onClick={() => setShowExpenseModal(true)}
              aria-label="Add Expense"
            >
              <Plus size={16} strokeWidth={2.5} />
              <span>Expense</span>
            </button>

            <button
              type="button"
              className="hero-action-btn secondary-action"
              onClick={() => setShowIncomeModal(true)}
              aria-label="Add Income"
            >
              <ArrowDownRight size={16} />
              <span>Income</span>
            </button>

            <button
              type="button"
              className="hero-action-btn secondary-action"
              onClick={() => onNavigate("Groups")}
              aria-label="Split Bill"
            >
              <Users size={16} />
              <span>Groups</span>
            </button>
          </div>
        </section>

        {/* Mobile Period Pills Bar */}
        <div className="period-pills-bar">
          <div className="period-pills-scroll">
            {periodOptions.map((opt) => (
              <button
                key={`mob-${opt.id}`}
                type="button"
                className={`period-pill-btn ${period === opt.id ? "active" : ""}`}
                onClick={() => onPeriodChange(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {period === "custom" && (
            <div className="custom-dates-box">
              <input
                type="date"
                value={startDate}
                onChange={(e) => onDateChange(e.target.value, endDate)}
                className="filter-date-input"
              />
              <span className="date-separator">to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => onDateChange(startDate, e.target.value)}
                className="filter-date-input"
              />
            </div>
          )}
        </div>

        {/* Mobile 7-Day Daily Transactions Strip */}
        <section className="daily-week-card">
          <div className="daily-week-header">
            <h4>Daily Activity</h4>
            {selectedDayIso ? (
              <button
                type="button"
                className="daily-week-reset"
                onClick={() => setSelectedDayIso(null)}
              >
                Show All
              </button>
            ) : (
              <span className="daily-week-sub">Last 7 days</span>
            )}
          </div>
          <div className="daily-week-strip">
            {weekDays.map((day) => {
              const active = selectedDayIso === day.iso;
              return (
                <button
                  key={day.iso}
                  type="button"
                  className={`daily-day-pill ${active ? "active" : ""} ${day.isToday ? "today" : ""}`}
                  onClick={() => setSelectedDayIso(active ? null : day.iso)}
                >
                  <span className="daily-day-name">{day.short}</span>
                  <span className="daily-day-num">{day.num}</span>
                  <span className={`daily-day-dot ${day.count > 0 ? "has-data" : ""}`} />
                </button>
              );
            })}
          </div>
          {activeDaySummary && (
            <div className="daily-selected-bar tabular-nums">
              <span>{activeDaySummary.iso}</span>
              <div className="daily-selected-sums">
                <span className="pos">+{formatAmount(activeDaySummary.income)}</span>
                <span className="neg">-{formatAmount(activeDaySummary.expense)}</span>
              </div>
            </div>
          )}
        </section>

        {/* Mobile Budget Glance Card */}
        <section className="budget-glance-card">
          <div className="budget-glance-header">
            <div className="budget-glance-title">
              <div className="budget-icon-circle">
                <Target size={17} />
              </div>
              <div>
                <h4>Monthly Budget</h4>
                <p>
                  {budget > 0
                    ? `${budgetUtilization}% used of ${formatAmount(budget)}`
                    : "No monthly budget configured"}
                </p>
              </div>
            </div>

            <button
              type="button"
              className="budget-config-link"
              onClick={() => onNavigate("Budgets")}
            >
              {budget > 0 ? "Manage" : "Set Limit"} <ChevronRight size={14} />
            </button>
          </div>

          {budget > 0 ? (
            <div className="budget-progress-container">
              <div className="budget-progress-track">
                <div
                  className={`budget-progress-fill ${
                    budgetUtilization > 100
                      ? "danger"
                      : budgetUtilization >= 80
                      ? "warning"
                      : "healthy"
                  }`}
                  style={{ width: `${Math.min(budgetUtilization, 100)}%` }}
                />
              </div>
              <div className="budget-progress-stats tabular-nums">
                <span>
                  Spent: <strong>{formatAmount(totalExp)}</strong>
                </span>
                <span style={{ color: remBudget >= 0 ? "#0D9488" : "#DC2626" }}>
                  {remBudget >= 0 ? `Left: ${formatAmount(remBudget)}` : "Over budget"}
                </span>
              </div>
            </div>
          ) : (
            <div className="budget-empty-glance">
              <span>Set a monthly spending target to track budget limits automatically.</span>
              <button
                type="button"
                className="set-budget-btn"
                onClick={() => onNavigate("Budgets")}
              >
                Set Limit
              </button>
            </div>
          )}
        </section>

        {/* Mobile Category Chips */}
        {categoryData.length > 0 && (
          <section className="category-chips-section" style={{ marginTop: "14px" }}>
            <div className="section-header-compact">
              <h4>Top Categories</h4>
              <span className="section-sub-count">Top: {highestCat}</span>
            </div>

            <div className="category-chips-scroll">
              {categoryData.map((cat) => (
                <div className="category-chip-item" key={`mob-cat-${cat.name}`}>
                  <span
                    className="category-chip-color"
                    style={{ background: cat.color || "#4F46E5" }}
                  />
                  <span className="category-chip-name">{cat.name}</span>
                  <strong className="category-chip-amount tabular-nums">
                    {formatAmount(cat.value)}
                  </strong>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* ============================================================== */}
      {/* 2. DESKTOP WELCOME & FILTER CONTROLS (Tablets & Desktop > 768px)*/}
      {/* ============================================================== */}
      <div className="welcome-section desktop-only-section">
        <div>
          <h2>Financial Overview</h2>
          <p>Real-time cash flow, budgets, recurring obligations, and shared group balances.</p>
        </div>

        <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="primary-button"
            onClick={() => setShowExpenseModal(true)}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <Plus size={16} />
            <span>Add Expense</span>
          </button>

          <button
            type="button"
            className="outline-button"
            onClick={() => setShowIncomeModal(true)}
            style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
          >
            <ArrowDownRight size={16} />
            <span>Add Income</span>
          </button>

          <div className="filter-select-wrapper">
            <Calendar size={15} />
            <select
              value={period}
              onChange={(e) => onPeriodChange(e.target.value)}
              className="dashboard-period-select"
            >
              <option value="today">Today</option>
              <option value="this_week">This Week</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
              <option value="custom">Custom Range</option>
            </select>
          </div>

          {period === "custom" && (
            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
              <input
                type="date"
                value={startDate}
                onChange={(e) => onDateChange(e.target.value, endDate)}
                className="filter-select"
              />
              <span style={{ fontSize: "12px", color: "#64748B" }}>to</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => onDateChange(startDate, e.target.value)}
                className="filter-select"
              />
            </div>
          )}
        </div>
      </div>

      {/* BUDGET ALERTS */}
      {summary.budget_alert === "exceeded_100" && (
        <div className="budget-alert-banner danger">
          <AlertOctagon size={18} />
          <div>
            <strong>Monthly Budget Limit Exceeded</strong>
            <p>
              You have spent {formatAmount(totalExp)}, exceeding your monthly limit of{" "}
              {formatAmount(budget)}.
            </p>
          </div>
        </div>
      )}

      {summary.budget_alert === "warning_80" && (
        <div className="budget-alert-banner warning">
          <AlertTriangle size={18} />
          <div>
            <strong>{budgetUtilization}% of Monthly Budget Used</strong>
            <p>Remaining monthly allowance: {formatAmount(remBudget)}.</p>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* 3. DESKTOP 5 KPI STAT CARDS (Fintech SaaS Standard)            */}
      {/* ============================================================== */}
      <div className="desktop-stats-grid stats-grid kpi-5-grid" style={{ marginBottom: "24px" }}>
        <div className="stat-card">
          <div className="stat-top">
            <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
              Available Balance
              <button
                type="button"
                className="inline-privacy-btn"
                onClick={togglePrivacy}
                aria-label={hideBalances ? "Show amounts" : "Hide amounts"}
                title={hideBalances ? "Show amounts" : "Hide amounts"}
              >
                {hideBalances ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
            </span>
            <div className="stat-icon indigo">
              <Wallet size={18} />
            </div>
          </div>
          <h2 className="tabular-nums" style={{ color: availBal >= 0 ? "var(--text-main)" : "#DC2626" }}>
            {displayMoney(availBal)}
          </h2>
          <div className="stat-footer">
            <span className={availBal >= 0 ? "positive-change" : "negative-change"}>
              {availBal >= 0 ? "Healthy" : "Deficit"}
            </span>
            <span>Net funds</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Total Income</span>
            <div className="stat-icon teal">
              <ArrowDownRight size={18} />
            </div>
          </div>
          <h2 className="tabular-nums">{displayMoney(totalInc)}</h2>
          <div className="stat-footer">
            <span className="positive-change">Inflows</span>
            <span>Selected period</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Total Expenses</span>
            <div className="stat-icon amber">
              <ArrowUpRight size={18} />
            </div>
          </div>
          <h2 className="tabular-nums">{displayMoney(totalExp)}</h2>
          <div className="stat-footer">
            <span className="negative-change">Outflows</span>
            <span>Top: {highestCat}</span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Monthly Budget</span>
            <div className="stat-icon navy">
              <CircleDollarSign size={18} />
            </div>
          </div>
          <h2 className="tabular-nums">{formatAmount(budget)}</h2>
          <div className="stat-footer">
            {budget > 0 ? (
              <>
                <span className={budgetUtilization >= 90 ? "negative-change" : "positive-change"}>
                  {budgetUtilization}% used
                </span>
                <span>Left: {formatAmount(Math.max(remBudget, 0))}</span>
              </>
            ) : (
              <span style={{ color: "var(--text-muted)" }}>No budget configured</span>
            )}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Total Savings</span>
            <div className="stat-icon green">
              <PiggyBank size={18} />
            </div>
          </div>
          <h2 className="tabular-nums">{formatAmount(savings)}</h2>
          <div className="stat-footer">
            <span className="positive-change">Net saved</span>
            <span>Income - Expense</span>
          </div>
        </div>
      </div>

      {/* ============================================================== */}
      {/* 4. CHARTS GRID (Side-by-side on Desktop)                       */}
      {/* ============================================================== */}
      <div className="charts-grid" style={{ marginBottom: "24px" }}>
        <section className="panel spending-panel">
          <div className="panel-heading">
            <div>
              <h3>Income vs Expenses</h3>
              <p>Monthly cash flow trend from your recorded transactions</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => onNavigate("Reports")}
              style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
            >
              <BarChart3 size={14} />
              <span>Reports</span>
            </button>
          </div>

          <div className="chart-legend">
            <span>
              <i className="income-dot" /> Income
            </span>
            <span>
              <i className="expense-dot" /> Expenses
            </span>
          </div>

          <div className="chart-area">
            {spendingData.length === 0 ||
            spendingData.every((d) => d.income === 0 && d.expense === 0) ? (
              <div className="chart-empty-state">
                No cash flow history recorded for this period yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={spendingData}>
                  <defs>
                    <linearGradient id="incomeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#4F46E5" stopOpacity={0} />
                    </linearGradient>

                    <linearGradient id="expenseFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0D9488" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#0D9488" stopOpacity={0} />
                    </linearGradient>
                  </defs>

                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />

                  <XAxis
                    dataKey="month"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#64748B", fontSize: 12 }}
                  />

                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#64748B", fontSize: 12 }}
                    tickFormatter={(val) =>
                      `₹${val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}`
                    }
                  />

                  <Tooltip formatter={(val) => formatAmount(val)} />

                  <Area
                    type="monotone"
                    dataKey="income"
                    stroke="#4F46E5"
                    strokeWidth={2.5}
                    fill="url(#incomeFill)"
                  />

                  <Area
                    type="monotone"
                    dataKey="expense"
                    stroke="#0D9488"
                    strokeWidth={2.5}
                    fill="url(#expenseFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="panel category-panel">
          <div className="panel-heading">
            <div>
              <h3>Category Breakdown</h3>
              <p>
                Top: <strong>{highestCat}</strong> ({formatAmount(highestAmt)})
              </p>
            </div>
          </div>

          <div className="donut-chart" style={{ position: "relative" }}>
            {categoryData.length === 0 || categoryData.every((c) => c.value === 0) ? (
              <div className="chart-empty-state">
                No category expenses recorded in this period.
              </div>
            ) : (
              <>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={58}
                      outerRadius={82}
                      paddingAngle={3}
                    >
                      {categoryData.map((item) => (
                        <Cell key={item.name} fill={item.color || "#4F46E5"} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => formatAmount(val)} />
                  </PieChart>
                </ResponsiveContainer>
                <div
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    pointerEvents: "none",
                  }}
                >
                  <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--text-muted, #64748B)", textTransform: "uppercase" }}>
                    Total
                  </span>
                  <strong className="tabular-nums" style={{ fontSize: "13px", color: "var(--text-main, #0F172A)" }}>
                    {formatAmount(totalExp)}
                  </strong>
                </div>
              </>
            )}
          </div>

          <div className="category-list">
            {categoryData.length === 0 ? (
              <div style={{ textAlign: "center", fontSize: "12px", color: "#64748B", padding: "12px" }}>
                Zero expense categories recorded
              </div>
            ) : (
              categoryData.slice(0, 5).map((item) => (
                <div className="category-item" key={item.name}>
                  <span>
                    <i style={{ background: item.color || "#4F46E5" }} />
                    {item.name}
                  </span>
                  <strong className="tabular-nums">{formatAmount(item.value)}</strong>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* ============================================================== */}
      {/* 5. UPCOMING RECURRING BILLS + GROUP EXPENSE SUMMARY            */}
      {/* ============================================================== */}
      <div className="charts-grid" style={{ marginBottom: "24px" }}>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Upcoming Recurring Bills</h3>
              <p>Scheduled personal obligations</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => onNavigate("Recurring")}
              style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
            >
              <span>Manage</span>
              <ChevronRight size={14} />
            </button>
          </div>

          {activeBills.length === 0 ? (
            <div className="dash-empty-box">
              <Repeat size={22} className="dash-empty-icon" />
              <p>No active recurring bills scheduled.</p>
              <button
                type="button"
                className="outline-button"
                onClick={() => onNavigate("Recurring")}
              >
                Add Recurring Bill
              </button>
            </div>
          ) : (
            <div className="dash-compact-list">
              {activeBills.slice(0, 4).map((bill) => (
                <div
                  key={bill.id}
                  className="dash-compact-row"
                  onClick={() => onNavigate("Recurring")}
                >
                  <div className="dash-compact-left">
                    <div className="dash-icon-box indigo">
                      <CategoryIcon name={bill.category_name || bill.title} size={16} />
                    </div>
                    <div className="dash-compact-text">
                      <strong>{bill.title}</strong>
                      <span>
                        {bill.frequency} • Due {bill.next_due_date || "Scheduled"}
                      </span>
                    </div>
                  </div>
                  <div className="dash-compact-right tabular-nums">
                    <strong>{formatAmount(bill.amount)}</strong>
                    <span>{bill.category_name || "Bill"}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Group Expense Summary</h3>
              <p>Shared expenses &amp; settlement status</p>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => onNavigate("Groups")}
              style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
            >
              <span>All Groups</span>
              <ChevronRight size={14} />
            </button>
          </div>

          {pendingSummary && pendingSummary.total_pending > 0 && (
            <div
              className="dash-pending-summary-strip"
              onClick={() => onNavigate("Group Inbox")}
            >
              <div className="dash-pending-summary-left">
                <strong>
                  {pendingSummary.total_pending} Pending Group Expense{pendingSummary.total_pending === 1 ? "" : "s"}
                </strong>
                <span>
                  {pendingSummary.overdue_count > 0
                    ? `${pendingSummary.overdue_count} overdue (72h+) • `
                    : ""}
                  {pendingSummary.awaiting_confirmation_count} awaiting confirmation
                </span>
              </div>
              <span className="dash-pending-action-chip">Confirm</span>
            </div>
          )}

          {groupsList.length === 0 ? (
            <div className="dash-empty-box">
              <Users size={22} className="dash-empty-icon" />
              <p>You have not joined any expense groups yet.</p>
              <button
                type="button"
                className="outline-button"
                onClick={() => onNavigate("Groups")}
              >
                Create or Join Group
              </button>
            </div>
          ) : (
            <div className="dash-compact-list">
              {groupsList.slice(0, 4).map((g) => {
                const visuals = getGroupVisuals(g.group_type);
                const bal = Number(g.my_balance || 0);
                return (
                  <div
                    key={g.id}
                    className="dash-compact-row"
                    onClick={() =>
                      onOpenGroup ? onOpenGroup(g.id) : onNavigate("Groups")
                    }
                  >
                    <div className="dash-compact-left">
                      <div
                        className="dash-icon-box"
                        style={{ backgroundColor: visuals.bg, color: visuals.color }}
                      >
                        <GroupTypeIcon type={g.group_type} size={16} />
                      </div>
                      <div className="dash-compact-text">
                        <strong>{g.name}</strong>
                        <span>
                          {g.member_count || 1} members • Total {formatAmount(g.total_expense || 0)}
                        </span>
                      </div>
                    </div>
                    <div className="dash-compact-right tabular-nums">
                      <strong
                        style={{
                          color: bal > 0.01 ? "#0D9488" : bal < -0.01 ? "#DC2626" : "#64748B"
                        }}
                      >
                        {bal > 0.01
                          ? `+${formatAmount(bal)}`
                          : bal < -0.01
                          ? `-${formatAmount(Math.abs(bal))}`
                          : "Settled"}
                      </strong>
                      <span>
                        {bal > 0.01 ? "You receive" : bal < -0.01 ? "You owe" : "Balanced"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ============================================================== */}
      {/* 5B. SAVINGS GOALS PROGRESS                                     */}
      {/* ============================================================== */}
      <section className="panel" style={{ marginBottom: "24px" }}>
        <div className="panel-heading">
          <div>
            <h3>Savings Goals Progress</h3>
            <p>
              {savingsData && Number(savingsData.total_goals || 0) > 0
                ? `${savingsData.active_goals} active • Saved ${formatAmount(savingsData.total_saved || 0)} of ${formatAmount(savingsData.total_target || 0)}`
                : "Dedicated targets separated from monthly expenses"}
            </p>
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => onNavigate("Savings")}
            style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
          >
            <span>Manage Goals</span>
            <ChevronRight size={14} />
          </button>
        </div>

        {!savingsData || !savingsData.goals || savingsData.goals.length === 0 ? (
          <div className="dash-empty-box">
            <PiggyBank size={22} className="dash-empty-icon" />
            <p>No savings goals created yet. Start building an emergency fund or trip target.</p>
            <button
              type="button"
              className="outline-button"
              onClick={() => onNavigate("Savings")}
            >
              Create Savings Goal
            </button>
          </div>
        ) : (
          <div className="dash-savings-grid">
            {savingsData.goals.slice(0, 3).map((goal) => {
              const pct = Math.min(100, Math.round(Number(goal.progress_percentage ?? goal.progress_percent ?? 0)));
              const isCompleted = goal.status === "completed" || pct >= 100;
              return (
                <div
                  key={goal.id}
                  className="dash-savings-card"
                  onClick={() => onNavigate("Savings")}
                >
                  <div className="dash-savings-card-top">
                    <div className="dash-savings-title-wrap">
                      <div
                        className="dash-icon-box"
                        style={{
                          background: isCompleted ? "rgba(13, 148, 136, 0.14)" : "rgba(79, 70, 229, 0.12)",
                          color: isCompleted ? "#0D9488" : "#4F46E5",
                        }}
                      >
                        <PiggyBank size={16} />
                      </div>
                      <div>
                        <strong>{goal.name}</strong>
                        <span>
                          {goal.target_date ? `Target: ${goal.target_date}` : "No target date"}
                        </span>
                      </div>
                    </div>
                    <span className={`dash-savings-pct ${isCompleted ? "done" : ""}`}>
                      {pct}%
                    </span>
                  </div>

                  <div className="dash-savings-bar-track">
                    <div
                      className="dash-savings-bar-fill"
                      style={{
                        width: `${pct}%`,
                        background: isCompleted ? "#0D9488" : "#4F46E5",
                      }}
                    />
                  </div>

                  <div className="dash-savings-amounts tabular-nums">
                    <span>
                      Saved <strong>{formatAmount(goal.saved_amount || 0)}</strong> / {formatAmount(goal.target_amount || 0)}
                    </span>
                    <span style={{ color: "var(--text-muted, #64748B)" }}>
                      {Number(goal.remaining_amount || 0) > 0
                        ? `${formatAmount(goal.remaining_amount)} left`
                        : "Goal reached"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* ============================================================== */}
      {/* 6. RECENT TRANSACTIONS (Mobile Cards + Desktop Table)          */}
      {/* ============================================================== */}
      <section className="panel transactions-panel" style={{ marginBottom: "24px" }}>
        <div className="panel-heading">
          <div>
            <h3>Recent Transactions</h3>
            <p>Live personal inflows and outflows from your database</p>
          </div>

          <button
            type="button"
            className="text-button"
            onClick={() => onNavigate("Transactions")}
            style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}
          >
            <span>View All</span>
            <ArrowRight size={14} />
          </button>
        </div>

        <div className="mobile-tx-feed">
          {visibleTransactions.length === 0 ? (
            <div className="empty-tx-mobile">
              <div className="empty-tx-icon">
                <Receipt size={24} />
              </div>
              <h5>{selectedDayIso ? `No transactions on ${selectedDayIso}` : "No transactions recorded"}</h5>
              <p>
                {selectedDayIso
                  ? "Select another day or tap Show All to see your recent ledger."
                  : "Add your first personal expense or income to start tracking."}
              </p>
              <button
                type="button"
                className="empty-add-btn"
                onClick={() => (selectedDayIso ? setSelectedDayIso(null) : setShowExpenseModal(true))}
              >
                {selectedDayIso ? "Show All Transactions" : "+ Add Expense"}
              </button>
            </div>
          ) : (
            visibleTransactions.map((item) => (
              <div
                className="mobile-tx-card"
                key={`mob-dash-${item.type}-${item.id}`}
                onClick={() => onNavigate("Transactions")}
              >
                <div
                  className="mobile-tx-avatar"
                  style={{
                    backgroundColor: item.type === "income" ? "#ECFDF5" : "#EEF2FF",
                    color: item.type === "income" ? "#0D9488" : "#4F46E5"
                  }}
                >
                  <CategoryIcon name={item.category || item.name} size={17} />
                </div>

                <div className="mobile-tx-info">
                  <strong className="mobile-tx-title">{item.name}</strong>
                  <div className="mobile-tx-meta">
                    <span className="mobile-tx-cat">{item.category}</span>
                    <span className="mobile-tx-dot">•</span>
                    <span className="mobile-tx-date">{item.date}</span>
                    {item.payment_method && (
                      <>
                        <span className="mobile-tx-dot">•</span>
                        <span className="mobile-tx-payment">{item.payment_method}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="mobile-tx-right">
                  <span
                    className={`mobile-tx-amount tabular-nums ${
                      item.type === "income" ? "income" : "expense"
                    }`}
                  >
                    {item.type === "income" ? "+" : "-"}
                    {formatAmount(item.amount)}
                  </span>
                  <span className="mobile-tx-status">Completed</span>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="desktop-table-container">
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>TRANSACTION</th>
                  <th>CATEGORY</th>
                  <th>DATE</th>
                  <th>PAYMENT</th>
                  <th>AMOUNT</th>
                  <th>STATUS</th>
                </tr>
              </thead>

              <tbody>
                {transactions.length === 0 ? (
                  <tr>
                    <td
                      colSpan="6"
                      style={{ textAlign: "center", padding: "32px", color: "#64748B" }}
                    >
                      No transactions recorded in this period.
                    </td>
                  </tr>
                ) : (
                  transactions.slice(0, 8).map((item) => (
                    <tr key={`tbl-${item.type}-${item.id}`}>
                      <td>
                        <div className="transaction-name">
                          <span
                            className="tx-table-icon"
                            style={{
                              backgroundColor: item.type === "income" ? "#ECFDF5" : "#EEF2FF",
                              color: item.type === "income" ? "#0D9488" : "#4F46E5"
                            }}
                          >
                            <CategoryIcon name={item.category || item.name} size={15} />
                          </span>
                          <strong>{item.name}</strong>
                        </div>
                      </td>
                      <td>{item.category}</td>
                      <td>{item.date}</td>
                      <td>
                        <span className="payment-badge">{item.payment_method || "Direct"}</span>
                      </td>
                      <td
                        className="amount tabular-nums"
                        style={{
                          color: item.type === "income" ? "#0D9488" : "#DC2626",
                          fontWeight: "700"
                        }}
                      >
                        {item.type === "income" ? "+" : "-"}
                        {formatAmount(item.amount)}
                      </td>
                      <td>
                        <span className="paid-badge">Completed</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <AddPersonalExpenseModal
        isOpen={showExpenseModal}
        onClose={() => setShowExpenseModal(false)}
        onExpenseAdded={handleAfterCreate}
      />

      <AddPersonalIncomeModal
        isOpen={showIncomeModal}
        onClose={() => setShowIncomeModal(false)}
        onIncomeAdded={handleAfterCreate}
      />
    </div>
  );
}
