import React, { useState, useEffect } from "react";
import {
  Bell,
  CheckCheck,
  AlertTriangle,
  AlertOctagon,
  Info,
  Clock,
  ArrowRight,
  SlidersHorizontal,
  Save,
} from "lucide-react";
import api from "../../services/api";
import { showError, showSuccess } from "../../utils/swal";

const TYPE_FILTERS = [
  { id: "", label: "All" },
  { id: "pending_reminder", label: "Pending" },
  { id: "pending_overdue", label: "Overdue" },
  { id: "budget_warning", label: "Budget Alerts" },
  { id: "budget_exceeded", label: "Exceeded" },
  { id: "unusual_spending", label: "Unusual Spending" },
];

const PREF_ITEMS = [
  { key: "pending_reminders", label: "Pending Amount Reminders", desc: "24h, 48h & 72h reminders for unconfirmed group cash expenses" },
  { key: "budget_alerts", label: "Smart Budget Thresholds", desc: "Alerts when spending hits 80%, 100%, or exceeds budget limits" },
  { key: "savings_alerts", label: "Savings Goal Milestones", desc: "Celebrate reaching target amounts on your savings goals" },
  { key: "unusual_spending_alerts", label: "Unusual Spending Detection", desc: "Notify when category spend exceeds your historical average" },
  { key: "recurring_alerts", label: "Recurring Expense Executions", desc: "Updates when scheduled recurring bills run automatically" },
  { key: "group_updates", label: "Group Activity Updates", desc: "Notifications when members join or record shared expenses" },
  { key: "settlement_updates", label: "Settlement Confirmations", desc: "Alerts when balances are settled up in your groups" },
];

export default function NotificationsPage({ onOpenAction }) {
  const [tab, setTab] = useState("notifications"); // notifications | preferences
  const [notifications, setNotifications] = useState([]);
  const [typeFilter, setTypeFilter] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const [prefs, setPrefs] = useState({
    pending_reminders: true,
    budget_alerts: true,
    savings_alerts: true,
    group_updates: true,
    settlement_updates: true,
    recurring_alerts: true,
    unusual_spending_alerts: true,
  });
  const [savingPrefs, setSavingPrefs] = useState(false);

  const loadNotes = async () => {
    setLoading(true);
    try {
      const data = await api.getNotifications({ unreadOnly, typeFilter });
      setNotifications(data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  const loadPrefs = async () => {
    try {
      const p = await api.getNotificationPreferences();
      if (p) setPrefs(p);
    } catch (e) {
      console.warn("Could not load notification preferences:", e);
    }
  };

  useEffect(() => {
    loadNotes();
  }, [unreadOnly, typeFilter]);

  useEffect(() => {
    loadPrefs();
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
      window.dispatchEvent(new Event("finmate-notifications-updated"));
    } catch (err) {
      console.error(err);
    }
  };

  const handleMarkAll = async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      window.dispatchEvent(new Event("finmate-notifications-updated"));
    } catch (err) {
      console.error(err);
    }
  };

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    try {
      const updated = await api.updateNotificationPreferences(prefs);
      setPrefs(updated);
      showSuccess("Notification preferences saved!");
    } catch (err) {
      showError("Failed to save preferences", err.message);
    } finally {
      setSavingPrefs(false);
    }
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="module-page">
      <div className="welcome-section" style={{ flexWrap: "wrap", gap: "14px" }}>
        <div>
          <h2>Notifications &amp; Preferences</h2>
          <p>Stay on top of budget alerts, unusual spending, pending expenses, and group activity.</p>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <div className="scope-toggle-pills">
            <button
              type="button"
              className={`scope-pill ${tab === "notifications" ? "active" : ""}`}
              onClick={() => setTab("notifications")}
            >
              <Bell size={14} /> Notifications {unreadCount > 0 ? `(${unreadCount})` : ""}
            </button>
            <button
              type="button"
              className={`scope-pill ${tab === "preferences" ? "active" : ""}`}
              onClick={() => setTab("preferences")}
            >
              <SlidersHorizontal size={14} /> Preferences
            </button>
          </div>

          {tab === "notifications" && unreadCount > 0 && (
            <button type="button" className="secondary-button" onClick={handleMarkAll}>
              <CheckCheck size={16} />
              Mark All Read
            </button>
          )}
        </div>
      </div>

      {tab === "notifications" ? (
        <>
          {/* Filter Chips */}
          <div className="notifications-filter-bar">
            <div className="period-pills-row" style={{ flexWrap: "wrap" }}>
              {TYPE_FILTERS.map((tf) => (
                <button
                  key={tf.id || "all"}
                  type="button"
                  className={`period-pill ${typeFilter === tf.id ? "active" : ""}`}
                  onClick={() => setTypeFilter(tf.id)}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            <label className="unread-only-toggle">
              <input
                type="checkbox"
                checked={unreadOnly}
                onChange={(e) => setUnreadOnly(e.target.checked)}
              />
              <span>Unread only</span>
            </label>
          </div>

          <div className="notifications-list">
            {loading && notifications.length === 0 ? (
              <div className="panel" style={{ textAlign: "center", padding: "36px", color: "var(--text-muted)" }}>
                Loading notifications...
              </div>
            ) : notifications.length === 0 ? (
              <div className="panel" style={{ textAlign: "center", padding: "40px", color: "var(--text-muted)" }}>
                <Bell size={32} style={{ margin: "0 auto 12px", opacity: 0.5 }} />
                <p style={{ margin: 0 }}>No notifications match this filter.</p>
              </div>
            ) : (
              notifications.map((note) => {
                const isDanger = note.type === "budget_exceeded" || note.type === "pending_overdue";
                const isWarning = note.type === "budget_warning" || note.type === "pending_reminder" || note.type === "unusual_spending";
                const isPendingType = note.type === "pending_reminder" || note.type === "pending_overdue";

                return (
                  <div
                    key={note.id}
                    className={`notification-item-card ${note.is_read ? "read" : "unread"} ${isDanger ? "danger" : isWarning ? "warning" : ""}`}
                    onClick={() => !note.is_read && handleMarkRead(note.id)}
                  >
                    <div className="note-icon-col">
                      {note.type === "pending_overdue" ? (
                        <AlertOctagon size={20} className="text-danger" />
                      ) : note.type === "pending_reminder" ? (
                        <Clock size={20} className="text-warning" />
                      ) : isDanger ? (
                        <AlertOctagon size={20} className="text-danger" />
                      ) : isWarning ? (
                        <AlertTriangle size={20} className="text-warning" />
                      ) : (
                        <Info size={20} className="text-info" />
                      )}
                    </div>

                    <div className="note-content-col">
                      <div className="note-header-line">
                        <strong>{note.title}</strong>
                        <span className="note-time">{note.created_at}</span>
                      </div>
                      <p>{note.message}</p>
                      {note.action_url && onOpenAction && (
                        <button
                          type="button"
                          className="note-action-link-btn"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            if (!note.is_read) handleMarkRead(note.id);
                            onOpenAction(note.action_url);
                          }}
                        >
                          <span>{isPendingType ? "Update & Confirm Expense" : "View Details"}</span>
                          <ArrowRight size={13} />
                        </button>
                      )}
                    </div>

                    {!note.is_read && <span className="unread-dot" title="Unread notification" />}
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : (
        <section className="panel" style={{ maxWidth: "680px" }}>
          <div className="panel-heading">
            <div>
              <h3>Notification Preferences</h3>
              <p>Control which automatic alerts FinMate sends to your account</p>
            </div>
          </div>

          <div className="notif-prefs-list">
            {PREF_ITEMS.map((item) => {
              const enabled = Boolean(prefs[item.key]);
              return (
                <div key={item.key} className="notif-pref-row">
                  <div>
                    <strong>{item.label}</strong>
                    <span>{item.desc}</span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    className={`finmate-switch ${enabled ? "on" : ""}`}
                    onClick={() => setPrefs((prev) => ({ ...prev, [item.key]: !enabled }))}
                  >
                    <span className="finmate-switch-thumb" />
                  </button>
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: "20px", display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="primary-button"
              onClick={handleSavePrefs}
              disabled={savingPrefs}
            >
              <Save size={15} />
              {savingPrefs ? "Saving..." : "Save Preferences"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
