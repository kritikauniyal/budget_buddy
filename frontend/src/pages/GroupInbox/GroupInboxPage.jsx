import React, { useState, useEffect, useCallback } from "react";
import {
  Plus,
  Check,
  X,
  Users,
  AlertCircle,
  Inbox,
  FileText,
  RefreshCw,
  Receipt,
  ExternalLink
} from "lucide-react";
import api from "../../services/api";
import { confirmAction, showError, showSuccess } from "../../utils/swal";
import { CategoryIcon, GroupTypeIcon } from "../../utils/icons";
import PageSkeleton from "../../components/common/LoadingSkeleton";
import AddGroupExpenseModal from "../Groups/AddGroupExpenseModal";

export default function GroupInboxPage({ currentUser, onOpenGroup }) {
  const [items, setItems] = useState([]);
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  // Add real group expense modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [modalGroupId, setModalGroupId] = useState(null);
  const [modalMembers, setModalMembers] = useState([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Receipt preview modal
  const [viewingReceiptUrl, setViewingReceiptUrl] = useState(null);

  // Legacy reject modal
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState("");

  const loadGroups = useCallback(async () => {
    try {
      const data = await api.getGroups();
      setGroups(data || []);
      return data || [];
    } catch (err) {
      setError(err.message || "Failed to load your groups.");
      return [];
    }
  }, []);

  const loadInbox = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setRefreshing(true);
      setError("");
      try {
        const gid = selectedGroupId ? parseInt(selectedGroupId, 10) : null;
        const [data, grpData] = await Promise.all([
          api.getGroupInbox(statusFilter, gid),
          api.getGroups().catch(() => null),
        ]);
        setItems(Array.isArray(data) ? data : []);
        if (Array.isArray(grpData)) {
          setGroups(grpData);
        }
      } catch (err) {
        setError(err.message || "Could not load Group Inbox expenses.");
        setItems([]);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, selectedGroupId]
  );

  useEffect(() => {
    loadInbox();
  }, [loadInbox]);

  // Automatic refresh on window focus so new expenses added by any member show right away
  useEffect(() => {
    const onFocus = () => loadInbox(true);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [loadInbox]);

  const handleOpenAddExpense = async (targetGid = null) => {
    let grpId = targetGid || (selectedGroupId ? parseInt(selectedGroupId, 10) : null);
    let currentGroups = groups;
    if (!currentGroups || currentGroups.length === 0) {
      currentGroups = await loadGroups();
    }
    if (!grpId && currentGroups.length > 0) {
      grpId = currentGroups[0].id;
    }
    if (!grpId) {
      showError("No group available", "Please create or join a group before adding a group expense.");
      return;
    }

    setLoadingMembers(true);
    try {
      const mems = await api.getGroupMembers(grpId);
      setModalGroupId(grpId);
      setModalMembers(mems || []);
      setShowAddModal(true);
    } catch (err) {
      showError("Could not load group members", err.message);
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleChangeModalGroup = async (newGid) => {
    const parsed = parseInt(newGid, 10);
    if (!parsed) return;
    setLoadingMembers(true);
    try {
      const mems = await api.getGroupMembers(parsed);
      setModalGroupId(parsed);
      setModalMembers(mems || []);
    } catch (err) {
      showError("Could not load members", err.message);
    } finally {
      setLoadingMembers(false);
    }
  };

  const handleApprove = async (id) => {
    const isConfirmed = await confirmAction({
      title: "Approve Expense?",
      text: "This expense will be added to your live spending records.",
      confirmButtonText: "Yes, approve",
      confirmButtonColor: "#16a34a",
      icon: "question",
    });
    if (!isConfirmed) return;

    try {
      await api.approveGroupExpense(id);
      showSuccess("Expense approved!");
      await loadInbox();
    } catch (err) {
      showError("Error approving expense", err.message);
    }
  };

  const handleRejectConfirm = async (e) => {
    e.preventDefault();
    if (!rejectReason.trim()) return;

    try {
      await api.rejectGroupExpense(rejectingId, rejectReason);
      setRejectingId(null);
      setRejectReason("");
      showSuccess("Expense rejected");
      await loadInbox();
    } catch (err) {
      showError("Error rejecting expense", err.message);
    }
  };

  const totalAmount = items.reduce((acc, item) => acc + Number(item.amount || 0), 0);
  const unsettledCount = items.filter((i) => i.status === "unsettled" || i.status === "pending").length;

  const getUserPosition = (item) => {
    if (!currentUser || !item.splits || item.splits.length === 0) return null;
    const isPayer = item.paid_by === currentUser.id;
    const mySplit = item.splits.find((s) => s.user_id === currentUser.id);
    if (isPayer) {
      const lent = Number(item.amount || 0) - Number(mySplit?.owed_amount || 0);
      return {
        label: `You lent ₹${lent.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
        bg: "#ECFDF5",
        color: "#0D9488",
      };
    }
    if (mySplit) {
      return {
        label: `You owe ₹${Number(mySplit.owed_amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`,
        bg: "#FEF2F2",
        color: "#DC2626",
      };
    }
    return { label: "Not involved", bg: "#F8FAFC", color: "#64748B" };
  };

  if (loading && items.length === 0 && !error) {
    return <PageSkeleton cards={2} />;
  }

  return (
    <div className="module-page">
      <div className="welcome-section" style={{ flexWrap: "wrap", gap: "16px" }}>
        <div>
          <h2>Group Inbox</h2>
          <p>
            Live shared expenses, payer details, member split shares, and settlement status across your groups.
          </p>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="outline-button"
            onClick={() => loadInbox(true)}
            disabled={refreshing}
            title="Refresh Group Inbox"
          >
            <RefreshCw size={15} className={refreshing ? "spin-icon" : ""} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            className="primary-button"
            onClick={() => handleOpenAddExpense()}
            disabled={loadingMembers}
          >
            <Plus size={17} />
            <span>{loadingMembers ? "Opening..." : "Add Group Expense"}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          className="budget-alert-banner danger"
          style={{ marginBottom: "18px", justifyContent: "space-between", alignItems: "center" }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <AlertCircle size={18} />
            <div>
              <strong>Could not load Group Inbox</strong>
              <p>{error}</p>
            </div>
          </div>
          <button type="button" className="outline-button" onClick={() => loadInbox()}>
            Retry
          </button>
        </div>
      )}

      {/* KPI SUMMARY CARDS */}
      <div className="stats-grid" style={{ marginBottom: "20px" }}>
        <div className="stat-card">
          <div className="stat-top">
            <span>Shared Expenses</span>
            <div className="stat-icon indigo">
              <Receipt size={19} />
            </div>
          </div>
          <h2 className="tabular-nums">{items.length}</h2>
          <div className="stat-footer">
            <span className="positive-change">
              {selectedGroupId
                ? groups.find((g) => String(g.id) === String(selectedGroupId))?.name || "Selected Group"
                : `${groups.length} Active Group${groups.length === 1 ? "" : "s"}`}
            </span>
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-top">
            <span>Total Group Spend</span>
            <div className="stat-icon teal">
              <Users size={19} />
            </div>
          </div>
          <h2 className="tabular-nums">
            ₹{totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
          </h2>
          <div className="stat-footer">
            <span>{unsettledCount} Unsettled</span>
          </div>
        </div>
      </div>

      {/* GROUP & STATUS FILTERS */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          marginBottom: "16px",
        }}
      >
        <div className="filter-tabs" style={{ display: "flex", gap: "8px", flexWrap: "wrap", margin: 0 }}>
          {[
            { label: "All Expenses", value: "" },
            { label: "Unsettled", value: "unsettled" },
            { label: "Settled", value: "settled" },
          ].map((tab) => (
            <button
              key={tab.value}
              type="button"
              className={`tab-pill ${statusFilter === tab.value ? "active" : ""}`}
              onClick={() => setStatusFilter(tab.value)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {groups.length > 0 && (
          <div className="filter-select-wrapper" style={{ minWidth: "180px" }}>
            <Users size={15} />
            <select
              aria-label="Filter by group"
              className="dashboard-period-select"
              value={selectedGroupId}
              onChange={(e) => setSelectedGroupId(e.target.value)}
            >
              <option value="">All My Groups ({groups.length})</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <section className="panel">
        {items.length === 0 ? (
          <div className="empty-tx-mobile" style={{ padding: "36px 16px" }}>
            <div className="empty-tx-icon">
              <Inbox size={26} />
            </div>
            <h5>No group expenses found</h5>
            <p>
              {selectedGroupId
                ? "No expenses have been recorded in this group yet."
                : "Expenses added inside any of your groups will appear here automatically."}
            </p>
            {groups.length > 0 && (
              <button
                type="button"
                className="empty-add-btn"
                onClick={() => handleOpenAddExpense()}
              >
                + Add Group Expense
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {items.map((item) => {
              const isPayer = currentUser && item.paid_by === currentUser.id;
              const pos = getUserPosition(item);
              const isSettled = item.status === "settled" || item.status === "approved";

              return (
                <div
                  key={`${item.source}-${item.id}`}
                  className="group-inbox-item"
                  style={{
                    flexDirection: "column",
                    alignItems: "stretch",
                    gap: "10px",
                    padding: "16px",
                    borderRadius: "14px",
                    border: "1px solid var(--border-color, #E2E8F0)",
                    background: "var(--bg-surface, #FFFFFF)",
                  }}
                >
                  {/* Top Row: Category Icon + Title + Group + Total Amount */}
                  <div
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: "12px",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "flex-start", gap: "12px", minWidth: 0, flex: 1 }}>
                      <div
                        className="group-inbox-cat-icon"
                        style={{
                          background: "#EEF2FF",
                          color: "#4F46E5",
                          flexShrink: 0,
                        }}
                      >
                        <CategoryIcon name={item.category_name || item.title} size={18} />
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                          <strong style={{ fontSize: "1rem", color: "var(--text-main, #0F172A)" }}>
                            {item.title}
                          </strong>
                          <button
                            type="button"
                            className="group-badge"
                            onClick={() => item.group_id && onOpenGroup && onOpenGroup(item.group_id)}
                            title="Open group dashboard"
                            style={{ cursor: onOpenGroup && item.group_id ? "pointer" : "default" }}
                          >
                            <GroupTypeIcon type={item.group_type} size={13} />
                            <span>{item.group_name}</span>
                            {onOpenGroup && item.group_id && <ExternalLink size={11} />}
                          </button>
                        </div>

                        <div
                          style={{
                            fontSize: "0.82rem",
                            color: "var(--text-muted, #64748B)",
                            marginTop: "4px",
                            display: "flex",
                            flexWrap: "wrap",
                            gap: "6px",
                            alignItems: "center",
                          }}
                        >
                          <span>
                            Paid by{" "}
                            <strong style={{ color: isPayer ? "#4F46E5" : "var(--text-main, #0F172A)" }}>
                              {isPayer ? "You" : item.payer_name}
                            </strong>
                          </span>
                          <span>•</span>
                          <span>{item.expense_date}</span>
                          <span>•</span>
                          <span>{item.category_name}</span>
                          <span>•</span>
                          <span>{item.payment_method}</span>
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div
                        className="tabular-nums"
                        style={{
                          fontSize: "1.1rem",
                          fontWeight: 800,
                          color: "var(--text-main, #0F172A)",
                        }}
                      >
                        ₹{Number(item.amount || 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                      </div>
                      <div style={{ display: "flex", gap: "6px", justifyContent: "flex-end", marginTop: "4px", flexWrap: "wrap" }}>
                        <span
                          className={`status-pill ${
                            isSettled ? "pill-normal" : item.status === "rejected" ? "pill-danger" : "pill-warning"
                          }`}
                          style={{ fontSize: "11px", padding: "2px 9px" }}
                        >
                          {item.payment_status}
                        </span>
                        {pos && (
                          <span
                            style={{
                              fontSize: "11px",
                              fontWeight: 700,
                              padding: "2px 9px",
                              borderRadius: "20px",
                              background: pos.bg,
                              color: pos.color,
                            }}
                          >
                            {pos.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Description */}
                  {item.description && (
                    <div
                      style={{
                        fontSize: "0.8rem",
                        color: "var(--text-muted, #64748B)",
                        fontStyle: "italic",
                      }}
                    >
                      "{item.description}"
                    </div>
                  )}

                  {/* Member Share Splits */}
                  {item.splits && item.splits.length > 0 && (
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        gap: "8px",
                        alignItems: "center",
                        paddingTop: "10px",
                        borderTop: "1px dashed var(--border-color, #E2E8F0)",
                        fontSize: "0.8rem",
                      }}
                    >
                      <span style={{ fontWeight: 600, color: "var(--text-muted, #64748B)" }}>
                        Member Shares ({item.split_type}):
                      </span>
                      {item.splits.map((s) => {
                        const isMe = currentUser && s.user_id === currentUser.id;
                        return (
                          <span
                            key={s.id}
                            className="tabular-nums"
                            style={{
                              padding: "4px 10px",
                              borderRadius: "8px",
                              background: isMe ? "#EEF2FF" : "var(--bg-subtle, #F1F5F9)",
                              color: isMe ? "#4F46E5" : "var(--text-main, #0F172A)",
                              fontWeight: 600,
                              fontSize: "0.78rem",
                            }}
                          >
                            {isMe ? "You" : s.user_name}: ₹
                            {Number(s.owed_amount || 0).toLocaleString("en-IN", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                            {s.percentage ? ` (${s.percentage}%)` : ""}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {/* Receipt / Legacy Actions */}
                  {(item.receipt_url || (item.source === "inbox_submission" && item.status === "pending")) && (
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                      {item.receipt_url && (
                        <button
                          type="button"
                          className="receipt-pill-btn"
                          onClick={() => setViewingReceiptUrl(item.receipt_url)}
                        >
                          <FileText size={13} />
                          <span>View Receipt Proof</span>
                        </button>
                      )}

                      {item.source === "inbox_submission" && item.status === "pending" && (
                        <>
                          <button
                            type="button"
                            className="outline-button"
                            style={{ color: "#16A34A", borderColor: "#BBF7D0", padding: "5px 10px", fontSize: "0.78rem" }}
                            onClick={() => handleApprove(item.id)}
                          >
                            <Check size={14} /> Approve
                          </button>
                          <button
                            type="button"
                            className="outline-button"
                            style={{ color: "#DC2626", borderColor: "#FECACA", padding: "5px 10px", fontSize: "0.78rem" }}
                            onClick={() => setRejectingId(item.id)}
                          >
                            <X size={14} /> Reject
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* REAL GROUP EXPENSE MODAL (Creates GroupExpense + GroupExpenseSplit records) */}
      {showAddModal && modalGroupId && (
        <div>
          {groups.length > 1 && (
            <div
              style={{
                position: "fixed",
                top: "12px",
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 2200,
                background: "#172554",
                color: "#ffffff",
                padding: "6px 12px",
                borderRadius: "10px",
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "0.82rem",
                boxShadow: "0 6px 20px rgba(15, 23, 42, 0.3)",
              }}
            >
              <span>Group:</span>
              <select
                value={modalGroupId}
                onChange={(e) => handleChangeModalGroup(e.target.value)}
                style={{
                  background: "#1E3A8A",
                  color: "#FFFFFF",
                  border: "1px solid rgba(255,255,255,0.25)",
                  borderRadius: "6px",
                  padding: "3px 8px",
                }}
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <AddGroupExpenseModal
            groupId={modalGroupId}
            members={modalMembers}
            currentUser={currentUser}
            onClose={() => setShowAddModal(false)}
            onExpenseAdded={async () => {
              await loadInbox();
              showSuccess("Group expense saved to Group Inbox!");
            }}
          />
        </div>
      )}

      {/* RECEIPT ATTACHMENT PREVIEW MODAL */}
      {viewingReceiptUrl && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingReceiptUrl(null);
          }}
        >
          <div className="modal-card" style={{ maxWidth: "520px" }}>
            <div className="modal-header">
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <FileText size={20} color="#4F46E5" />
                <h3 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>Payment Receipt Proof</h3>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setViewingReceiptUrl(null)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body" style={{ textAlign: "center", padding: "18px" }}>
              {viewingReceiptUrl.toLowerCase().endsWith(".pdf") ? (
                <div style={{ padding: "24px 10px" }}>
                  <FileText size={44} color="#DC2626" style={{ margin: "0 auto 12px" }} />
                  <p style={{ fontWeight: 600, marginBottom: "14px" }}>PDF Receipt Attached</p>
                  <a
                    href={viewingReceiptUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="primary-button"
                    style={{ textDecoration: "none" }}
                  >
                    Open PDF Receipt
                  </a>
                </div>
              ) : (
                <img
                  src={viewingReceiptUrl}
                  alt="Expense receipt"
                  style={{ maxWidth: "100%", maxHeight: "65vh", borderRadius: "10px", objectFit: "contain" }}
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* LEGACY REJECT REASON MODAL */}
      {rejectingId && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRejectingId(null);
          }}
        >
          <div className="modal-card" style={{ maxWidth: "460px" }}>
            <div className="modal-header">
              <div>
                <h3>Reject Expense</h3>
                <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#64748B" }}>
                  Provide a reason for rejecting this submission.
                </p>
              </div>
              <button className="modal-close-btn" type="button" onClick={() => setRejectingId(null)}>
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleRejectConfirm}>
              <div className="modal-body">
                <div className="form-group">
                  <label>Rejection Reason *</label>
                  <textarea
                    required
                    rows={3}
                    placeholder="e.g. Duplicate submission, receipt missing..."
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                  />
                </div>
              </div>

              <div className="modal-footer">
                <button type="button" className="secondary-button" onClick={() => setRejectingId(null)}>
                  Cancel
                </button>
                <button type="submit" className="primary-button" style={{ background: "#DC2626" }}>
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
