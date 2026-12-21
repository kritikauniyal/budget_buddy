import React, { useState, useEffect } from "react";
import {
  FileSpreadsheet,
  FileText,
  Printer,
  TrendingUp,
  TrendingDown,
  Wallet,
  Calendar,
  Users,
  User,
  Layers,
  CreditCard,
  ArrowUpRight,
  ArrowDownRight,
} from "lucide-react";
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
  CartesianGrid,
  Legend,
} from "recharts";
import api from "../../services/api";
import { CategoryIcon } from "../../utils/icons";

const COLORS = ["#4F46E5", "#0D9488", "#F59E0B", "#EF4444", "#0284C7", "#7C3AED", "#EC4899"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const PAYMENT_METHODS = ["Cash", "UPI", "Bank Transfer", "Debit Card", "Credit Card", "Other"];
const CATEGORIES = ["Food", "Grocery", "Rent", "Electricity", "Water", "Internet", "Transportation", "Shopping", "Entertainment", "Travel", "Medical", "Education", "Bills", "Other"];

export default function ReportsPage() {
  const now = new Date();
  const [mode, setMode] = useState("personal"); // personal | groups | combined
  const [period, setPeriod] = useState("monthly"); // daily | monthly | yearly | custom
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [groupId, setGroupId] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("");

  const [report, setReport] = useState(null);
  const [groupsList, setGroupsList] = useState([]);
  const [loading, setLoading] = useState(true);

  const reportOpts = {
    mode,
    period,
    month: period === "monthly" || period === "yearly" ? month : undefined,
    year: period === "monthly" || period === "yearly" ? year : undefined,
    startDate: period === "custom" ? startDate : undefined,
    endDate: period === "custom" ? endDate : undefined,
    groupId: groupId || undefined,
    category: categoryFilter || undefined,
    paymentMethod: paymentFilter || undefined,
  };

  const loadReports = async () => {
    if (period === "custom" && (!startDate || !endDate)) return;
    setLoading(true);
    try {
      const [data, grps] = await Promise.all([
        api.getReportData(reportOpts),
        groupsList.length === 0 ? api.getGroups().catch(() => []) : Promise.resolve(groupsList),
      ]);
      setReport(data);
      if (data?.group_analytics?.groups_list?.length) {
        setGroupsList(data.group_analytics.groups_list);
      } else if (Array.isArray(grps) && grps.length > 0 && groupsList.length === 0) {
        setGroupsList(grps.map((g) => ({ id: g.id, name: g.name })));
      }
    } catch (e) {
      console.error("Failed loading reports:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
  }, [mode, period, month, year, startDate, endDate, groupId, categoryFilter, paymentFilter]);

  const summary = report?.summary || {
    total_income: 0,
    total_expenses: 0,
    personal_expenses: 0,
    group_expense_share: 0,
    net_savings: 0,
    savings_rate: 0,
    transaction_count: 0,
    average_daily_expense: 0,
    highest_category: "None",
    start_date: "",
    end_date: "",
  };

  const comparison = report?.comparison || {};
  const series = report?.period_series || [];
  const categories = report?.category_breakdown || [];
  const paymentMethods = report?.payment_method_breakdown || [];
  const groupAnalytics = report?.group_analytics || null;

  const fmt = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="module-page reports-print-root">
      {/* Header & Exports */}
      <div className="welcome-section" style={{ flexWrap: "wrap", gap: "14px" }}>
        <div>
          <h2>Financial Reports &amp; Analytics</h2>
          <p>
            Comprehensive personal, group, and combined spending insights powered by live database records.
          </p>
        </div>

        <div className="reports-export-actions no-print">
          <a href={api.getReportCsvUrl(reportOpts)} download className="secondary-button" style={{ textDecoration: "none" }}>
            <FileSpreadsheet size={15} /> CSV
          </a>
          <a href={api.getReportExcelUrl(reportOpts)} download className="secondary-button" style={{ textDecoration: "none" }}>
            <FileSpreadsheet size={15} /> Excel
          </a>
          <a href={api.getReportPdfUrl(reportOpts)} download className="primary-button" style={{ textDecoration: "none" }}>
            <FileText size={15} /> PDF
          </a>
          <button type="button" className="secondary-button" onClick={() => window.print()}>
            <Printer size={15} /> Print
          </button>
        </div>
      </div>

      {/* Mode Switcher + Filters */}
      <div className="panel reports-filter-panel no-print" style={{ marginBottom: "20px" }}>
        <div className="reports-mode-bar">
          <div className="scope-toggle-pills">
            {[
              { id: "personal", label: "Personal", Icon: User },
              { id: "groups", label: "Groups", Icon: Users },
              { id: "combined", label: "Combined", Icon: Layers },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={`scope-pill ${mode === id ? "active" : ""}`}
                onClick={() => setMode(id)}
              >
                <Icon size={14} /> {label}
              </button>
            ))}
          </div>

          <div className="period-pills-row">
            {[
              { id: "daily", label: "Daily" },
              { id: "monthly", label: "Monthly" },
              { id: "yearly", label: "Yearly" },
              { id: "custom", label: "Custom" },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                className={`period-pill ${period === p.id ? "active" : ""}`}
                onClick={() => setPeriod(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="reports-secondary-filters">
          {period === "monthly" && (
            <select
              aria-label="Report Month"
              className="filter-select-compact"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
            >
              {MONTHS.map((mName, idx) => (
                <option key={mName} value={idx + 1}>{mName}</option>
              ))}
            </select>
          )}

          {(period === "monthly" || period === "yearly") && (
            <select
              aria-label="Report Year"
              className="filter-select-compact"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {[now.getFullYear() - 2, now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((yr) => (
                <option key={yr} value={yr}>{yr}</option>
              ))}
            </select>
          )}

          {period === "custom" && (
            <div className="reports-custom-dates">
              <input
                type="date"
                aria-label="Start Date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <span>to</span>
              <input
                type="date"
                aria-label="End Date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          )}

          {(mode === "groups" || mode === "combined") && (
            <select
              aria-label="Filter by Group"
              className="filter-select-compact"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
            >
              <option value="">All My Groups</option>
              {groupsList.map((g) => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>
          )}

          <select
            aria-label="Filter by Category"
            className="filter-select-compact"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>

          <select
            aria-label="Filter by Payment Method"
            className="filter-select-compact"
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
          >
            <option value="">All Payment Methods</option>
            {PAYMENT_METHODS.map((pm) => (
              <option key={pm} value={pm}>{pm}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Period Info Banner */}
      {summary.start_date && (
        <div className="reports-range-banner">
          <Calendar size={14} />
          <span>
            Showing <strong>{mode}</strong> analytics from <strong>{summary.start_date}</strong> to{" "}
            <strong>{summary.end_date}</strong> ({summary.transaction_count} transactions)
          </span>
        </div>
      )}

      {/* KPI Summary Cards */}
      <div className="stats-grid" style={{ marginBottom: "22px" }}>
        {mode !== "groups" && (
          <div className="stat-card">
            <div className="stat-top">
              <span>Total Income</span>
              <div className="stat-icon green"><TrendingUp size={20} /></div>
            </div>
            <h2 className="tabular-nums">{fmt(summary.total_income)}</h2>
            <div className="stat-footer">
              <span>Prev period: {fmt(comparison.previous_income)}</span>
            </div>
          </div>
        )}

        <div className="stat-card">
          <div className="stat-top">
            <span>
              {mode === "groups"
                ? "Total Group Expenses"
                : mode === "combined"
                ? "Combined Outflow"
                : "Personal Expenses"}
            </span>
            <div className="stat-icon orange"><TrendingDown size={20} /></div>
          </div>
          <h2 className="tabular-nums">{fmt(summary.total_expenses)}</h2>
          <div className="stat-footer">
            <span>
              Avg daily: {fmt(summary.average_daily_expense)}
              {comparison.expense_change_pct !== null && comparison.expense_change_pct !== undefined && (
                <strong
                  style={{
                    marginLeft: "8px",
                    color: comparison.expense_change_pct > 0 ? "#dc2626" : "#0d9488",
                  }}
                >
                  {comparison.expense_change_pct > 0 ? "+" : ""}
                  {comparison.expense_change_pct}% vs prev
                </strong>
              )}
            </span>
          </div>
        </div>

        {mode === "combined" && (
          <div className="stat-card">
            <div className="stat-top">
              <span>Personal vs Group Share</span>
              <div className="stat-icon purple"><Layers size={20} /></div>
            </div>
            <h2 className="tabular-nums">{fmt(summary.personal_expenses)}</h2>
            <div className="stat-footer">
              <span>Personal • Group Share: <strong>{fmt(summary.group_expense_share)}</strong></span>
            </div>
          </div>
        )}

        {mode !== "groups" ? (
          <div className="stat-card">
            <div className="stat-top">
              <span>Net Savings</span>
              <div className="stat-icon teal"><Wallet size={20} /></div>
            </div>
            <h2 className="tabular-nums" style={{ color: summary.net_savings >= 0 ? "#0D9488" : "#DC2626" }}>
              {fmt(summary.net_savings)}
            </h2>
            <div className="stat-footer">
              <span>Savings Rate: <strong>{summary.savings_rate}%</strong> • Top: {summary.highest_category}</span>
            </div>
          </div>
        ) : (
          <div className="stat-card">
            <div className="stat-top">
              <span>Your Group Net Position</span>
              <div className="stat-icon teal"><Users size={20} /></div>
            </div>
            <h2
              className="tabular-nums"
              style={{
                color:
                  Number(groupAnalytics?.my_net_balance || 0) > 0
                    ? "#0D9488"
                    : Number(groupAnalytics?.my_net_balance || 0) < 0
                    ? "#DC2626"
                    : "inherit",
              }}
            >
              {Number(groupAnalytics?.my_net_balance || 0) >= 0 ? "+" : "-"}
              {fmt(Math.abs(Number(groupAnalytics?.my_net_balance || 0)))}
            </h2>
            <div className="stat-footer">
              <span>
                Paid {fmt(groupAnalytics?.my_group_paid)} • Share {fmt(groupAnalytics?.my_group_share)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Period Comparison Highlights */}
      {(comparison.highest_period || comparison.lowest_period) && (
        <div className="panel reports-comparison-strip" style={{ marginBottom: "22px" }}>
          <div className="comp-item">
            <ArrowUpRight size={16} color="#dc2626" />
            <span>
              Highest spending point: <strong>{comparison.highest_period?.label}</strong> ({fmt(comparison.highest_period?.amount)})
            </span>
          </div>
          <div className="comp-item">
            <ArrowDownRight size={16} color="#0d9488" />
            <span>
              Lowest spending point: <strong>{comparison.lowest_period?.label}</strong> ({fmt(comparison.lowest_period?.amount)})
            </span>
          </div>
          <div className="comp-item">
            <CreditCard size={16} color="#4f46e5" />
            <span>
              Previous period expenses: <strong>{fmt(comparison.previous_expenses)}</strong>
            </span>
          </div>
        </div>
      )}

      {/* Charts Grid */}
      <div className="charts-grid" style={{ marginBottom: "22px" }}>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>{mode === "combined" ? "Income vs Personal & Group Share" : "Period Spending Trend"}</h3>
              <p>Breakdown across dates in selected timeframe</p>
            </div>
          </div>
          <div style={{ width: "100%", height: "280px" }}>
            {series.length === 0 ? (
              <div className="chart-empty-state">No spending records for this period.</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color, #e2e8f0)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#64748b" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                  <Tooltip formatter={(val) => fmt(val)} />
                  <Legend />
                  {mode !== "groups" && <Bar dataKey="income" name="Income" fill="#0D9488" radius={[4, 4, 0, 0]} />}
                  {mode !== "groups" && (
                    <Bar dataKey="personal" name="Personal" stackId="outflow" fill="#4F46E5" radius={[4, 4, 0, 0]} />
                  )}
                  {(mode === "groups" || mode === "combined") && (
                    <Bar
                      dataKey="group_share"
                      name={mode === "groups" ? "Group Expenses" : "Group Share"}
                      stackId="outflow"
                      fill="#F59E0B"
                      radius={[4, 4, 0, 0]}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Category Breakdown</h3>
              <p>Proportion of spending across categories</p>
            </div>
          </div>

          {categories.length === 0 ? (
            <div className="chart-empty-state" style={{ height: "240px" }}>
              No categorized expenses recorded in this period.
            </div>
          ) : (
            <div className="reports-cat-layout">
              <div style={{ width: "100%", height: "220px" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categories}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={3}
                    >
                      {categories.map((item, idx) => (
                        <Cell key={item.category} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => fmt(val)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="category-list">
                {categories.map((cat, idx) => (
                  <div className="category-item" key={cat.category}>
                    <span>
                      <i style={{ background: COLORS[idx % COLORS.length] }} />
                      {cat.category}
                    </span>
                    <strong className="tabular-nums">
                      {fmt(cat.amount)} ({cat.percentage}%)
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Payment Method Breakdown */}
      <section className="panel" style={{ marginBottom: "22px" }}>
        <div className="panel-heading">
          <div>
            <h3>Payment Method Breakdown</h3>
            <p>Spending distribution across Cash, UPI, Cards, and Transfers</p>
          </div>
        </div>
        {paymentMethods.length === 0 ? (
          <p style={{ color: "var(--text-muted)", fontSize: "0.88rem", margin: 0 }}>
            No payment method data available for the selected filters.
          </p>
        ) : (
          <div className="reports-pm-grid">
            {paymentMethods.map((pm) => (
              <div key={pm.payment_method} className="reports-pm-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{pm.payment_method}</strong>
                  <span className="status-pill pill-normal">{pm.percentage}%</span>
                </div>
                <div className="tabular-nums" style={{ fontSize: "1.1rem", fontWeight: 700, marginTop: "6px" }}>
                  {fmt(pm.amount)}
                </div>
                <span style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>
                  {pm.count} transaction{pm.count === 1 ? "" : "s"}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Group Member Contributions & Settlements (when mode is groups or combined) */}
      {groupAnalytics && (
        <div className="charts-grid" style={{ marginBottom: "22px" }}>
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h3>Group Member Contributions</h3>
                <p>Paid vs share &amp; net balances across selected group scope</p>
              </div>
            </div>
            {groupAnalytics.member_contributions?.length === 0 ? (
              <p style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>No member activity in this period.</p>
            ) : (
              <div className="table-wrapper">
                <table>
                  <thead>
                    <tr>
                      <th>MEMBER</th>
                      <th>PAID</th>
                      <th>SHARE</th>
                      <th>NET</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groupAnalytics.member_contributions.map((mc) => (
                      <tr key={mc.user_id}>
                        <td><strong>{mc.name}</strong></td>
                        <td className="tabular-nums">{fmt(mc.total_paid)}</td>
                        <td className="tabular-nums">{fmt(mc.total_share)}</td>
                        <td
                          className="tabular-nums"
                          style={{
                            fontWeight: 700,
                            color: mc.net_balance > 0 ? "#0D9488" : mc.net_balance < 0 ? "#DC2626" : "inherit",
                          }}
                        >
                          {mc.net_balance >= 0 ? "+" : "-"}
                          {fmt(Math.abs(mc.net_balance))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <h3>Settlement History</h3>
                <p>Recorded group repayments in this period</p>
              </div>
            </div>
            {groupAnalytics.settlements?.length === 0 ? (
              <p style={{ color: "var(--text-muted)", fontSize: "0.88rem" }}>No settlements recorded in this period.</p>
            ) : (
              <div className="mobile-tx-feed">
                {groupAnalytics.settlements.map((s) => (
                  <div key={s.id} className="mobile-tx-card">
                    <div className="mobile-tx-info">
                      <strong className="mobile-tx-title">
                        {s.payer_name} → {s.receiver_name}
                      </strong>
                      <div className="mobile-tx-meta">
                        <span>{s.group_name}</span>
                        <span className="mobile-tx-dot">•</span>
                        <span>{s.payment_date}</span>
                        <span className="mobile-tx-dot">•</span>
                        <span>{s.payment_method}</span>
                      </div>
                    </div>
                    <span className="mobile-tx-amount income tabular-nums">{fmt(s.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Detailed Ledger */}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Detailed Expense Ledger ({report?.expenses?.length || 0})</h3>
            <p>Confirmed records included in this report</p>
          </div>
        </div>

        {loading && !report ? (
          <p style={{ color: "var(--text-muted)", textAlign: "center", padding: "24px" }}>Loading report data...</p>
        ) : !report?.expenses?.length ? (
          <p style={{ color: "var(--text-muted)", textAlign: "center", padding: "24px" }}>
            No expenses found for this report configuration.
          </p>
        ) : (
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>DESCRIPTION</th>
                  <th>CATEGORY</th>
                  <th>METHOD</th>
                  <th>DATE</th>
                  <th>AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                {report.expenses.map((exp) => (
                  <tr key={`${exp.scope || "p"}-${exp.id}`}>
                    <td>
                      <div className="transaction-name">
                        <span className="tx-table-icon" style={{ backgroundColor: "#EEF2FF", color: "#4F46E5" }}>
                          <CategoryIcon name={exp.category || exp.description} size={14} />
                        </span>
                        <strong>{exp.description}</strong>
                      </div>
                    </td>
                    <td><span className="payment-badge">{exp.category}</span></td>
                    <td><span className="payment-badge">{exp.payment_method || "UPI"}</span></td>
                    <td>{exp.date}</td>
                    <td className="amount tabular-nums" style={{ color: "#DC2626", fontWeight: 700 }}>
                      -{fmt(exp.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
