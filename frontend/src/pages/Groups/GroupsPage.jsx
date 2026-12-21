import React, { useState, useEffect } from "react";
import {
  Users,
  Plus,
  Mail,
  RefreshCw,
  Wallet,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  Clock
} from "lucide-react";
import api from "../../services/api";
import GroupDetailView from "./GroupDetailView";
import CreateGroupModal from "./CreateGroupModal";
import InvitationsModal from "./InvitationsModal";
import { getGroupVisuals } from "../../utils/icons";
import PageSkeleton from "../../components/common/LoadingSkeleton";

export default function GroupsPage({
  currentUser,
  selectedGroupId: propGroupId = null,
  onSelectGroup,
  externalAddTrigger = null,
  initialTab = "expenses",
  initialPendingExpenseId = null,
  onPendingHandled = null
}) {
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(propGroupId);
  const [detailInitialTab, setDetailInitialTab] = useState(initialTab || "expenses");
  const [pendingInvitesCount, setPendingInvitesCount] = useState(0);
  const [filter, setFilter] = useState("all"); // 'all' | 'owe' | 'receive' | 'settled'
  const isGuest = Boolean(currentUser?.is_guest);

  useEffect(() => {
    setSelectedGroupId(propGroupId);
  }, [propGroupId]);

  useEffect(() => {
    if (initialTab) {
      setDetailInitialTab(initialTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (externalAddTrigger && !selectedGroupId && !isGuest) {
      setShowCreateModal(true);
    }
  }, [externalAddTrigger, selectedGroupId, isGuest]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showInvitesModal, setShowInvitesModal] = useState(false);

  const loadGroupsData = async () => {
    setRefreshing(true);
    setError("");
    try {
      const [grps, invites] = await Promise.all([
        api.getGroups(),
        api.getMyPendingInvitations().catch(() => []),
      ]);
      setGroups(grps || []);
      setPendingInvitesCount((invites || []).length);
    } catch (err) {
      setError(err.message || "Failed to load groups.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadGroupsData();
  }, []);

  const handleSelectGroup = (id) => {
    setSelectedGroupId(id);
    if (onSelectGroup) {
      onSelectGroup(id);
    }
  };

  const handleGroupCreated = (newGroup) => {
    setGroups((prev) => [newGroup, ...prev]);
    // If friends were invited during creation, open Members tab so admin can immediately share WhatsApp links
    if (newGroup?.created_invitations && newGroup.created_invitations.length > 0) {
      setDetailInitialTab("members");
    } else {
      setDetailInitialTab("expenses");
    }
    handleSelectGroup(newGroup.id);
  };

  const handleInvitationAccepted = (newGroupId) => {
    loadGroupsData();
    if (newGroupId) {
      setDetailInitialTab("expenses");
      handleSelectGroup(newGroupId);
    }
  };

  // If a group is selected, render the detailed view
  if (selectedGroupId) {
    return (
      <GroupDetailView
        groupId={selectedGroupId}
        currentUser={currentUser}
        externalAddTrigger={externalAddTrigger}
        initialTab={detailInitialTab || "expenses"}
        initialPendingExpenseId={initialPendingExpenseId}
        onPendingHandled={onPendingHandled}
        onBack={() => {
          setDetailInitialTab("expenses");
          handleSelectGroup(null);
          loadGroupsData();
        }}
      />
    );
  }

  const filteredGroups = groups.filter((g) => {
    if (filter === "owe") return g.my_balance < -0.01;
    if (filter === "receive") return g.my_balance > 0.01;
    if (filter === "settled") return Math.abs(g.my_balance) <= 0.01;
    return true;
  });

  return (
    <div className="groups-container">
      {/* Modern Groups App Header */}
      <div className="groups-page-header">
        <div className="groups-header-meta">
          <h2>Shared Groups</h2>
          <p className="groups-header-sub">
            {groups.length} {groups.length === 1 ? "group" : "groups"} • Split balances effortlessly
          </p>
        </div>

        <div className="groups-header-actions-bar">
          {/* Refresh */}
          <button
            onClick={loadGroupsData}
            className="groups-header-icon-btn"
            title="Refresh groups"
            disabled={refreshing}
            aria-label="Refresh"
          >
            <RefreshCw size={15} className={refreshing ? "spin-icon" : ""} />
          </button>

          {/* Pending Invitations & Create Group (Registered Users) */}
          {!isGuest && (
            <>
              <button
                onClick={() => setShowInvitesModal(true)}
                className="groups-header-pill invites"
              >
                <Mail size={15} />
                <span>Invites</span>
                {pendingInvitesCount > 0 && (
                  <span className="invites-badge-dot">
                    {pendingInvitesCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => setShowCreateModal(true)}
                className="groups-header-pill primary"
              >
                <Plus size={16} strokeWidth={2.4} />
                <span>New Group</span>
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="auth-alert error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Filter Chips Bar */}
      {groups.length > 0 && (
        <div style={{ display: "flex", gap: "8px", overflowX: "auto", paddingBottom: "4px" }}>
          {[
            { id: "all", label: `All Groups (${groups.length})` },
            { id: "receive", label: "You Will Receive" },
            { id: "owe", label: "You Owe" },
            { id: "settled", label: "All Settled" },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              style={{
                padding: "6px 14px",
                borderRadius: "20px",
                border: filter === tab.id ? "2px solid #4F46E5" : "1px solid #E2E8F0",
                background: filter === tab.id ? "#EEF2FF" : "var(--bg-surface, #ffffff)",
                color: filter === tab.id ? "#4F46E5" : "#64748B",
                fontWeight: filter === tab.id ? 700 : 500,
                fontSize: "0.82rem",
                cursor: "pointer",
                whiteSpace: "nowrap"
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      )}

      {/* Groups List */}
      {loading ? (
        <PageSkeleton cards={3} />
      ) : filteredGroups.length > 0 ? (
        <div className="groups-card-grid">
          {filteredGroups.map((g) => {
            const isOwed = g.my_balance > 0.01;
            const owes = g.my_balance < -0.01;
            const { Icon: GroupIcon, bg, color } = getGroupVisuals(g.group_type);
            const totalExp = g.total_expense ?? g.total_expenses ?? 0;

            return (
              <div
                key={g.id}
                className="group-card-pro"
                onClick={() => handleSelectGroup(g.id)}
              >
                <div>
                  <div className="group-card-header">
                    <div
                      className="group-avatar-box"
                      style={{ background: bg, color }}
                    >
                      <GroupIcon size={22} />
                    </div>

                    <div className="group-info-meta">
                      <h3 className="group-title-text">{g.name}</h3>
                      <div className="group-type-label">
                        <span>{g.group_type}</span>
                        <span>•</span>
                        <span>{g.member_count} {g.member_count === 1 ? "member" : "members"}</span>
                      </div>
                    </div>

                    <span
                      className="group-role-badge"
                      style={{
                        background: g.my_role === "admin" ? "#F0FDFA" : g.my_role === "guest" ? "#EEF2FF" : "#F1F5F9",
                        color: g.my_role === "admin" ? "#0D9488" : g.my_role === "guest" ? "#4F46E5" : "#64748B"
                      }}
                    >
                      {g.my_role === "admin" ? "Admin" : g.my_role === "guest" ? "Guest" : "Member"}
                    </span>
                  </div>

                  {g.pending_count > 0 && (
                    <div
                      style={{
                        marginTop: "10px",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        padding: "4px 10px",
                        borderRadius: "999px",
                        fontSize: "0.75rem",
                        fontWeight: 700,
                        background: g.overdue_count > 0 ? "#FEF2F2" : "#FFFBEB",
                        color: g.overdue_count > 0 ? "#DC2626" : "#B45309",
                        border: g.overdue_count > 0 ? "1px solid #FECACA" : "1px solid #FDE68A"
                      }}
                    >
                      <Clock size={12} />
                      <span>
                        {g.pending_count} Pending Amount{g.overdue_count > 0 ? ` • ${g.overdue_count} Overdue` : ""}
                      </span>
                    </div>
                  )}

                  {g.description && (
                    <p style={{
                      fontSize: "0.82rem",
                      color: "#64748B",
                      margin: "10px 0 0",
                      lineHeight: 1.4,
                      display: "-webkit-box",
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden"
                    }}>
                      {g.description}
                    </p>
                  )}
                </div>

                <div className="group-card-footer">
                  <div>
                    <span className="group-spend-meta">
                      Total: ₹{totalExp.toLocaleString("en-IN")}
                    </span>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span className={`group-balance-chip ${isOwed ? "owed" : owes ? "owes" : "settled"}`}>
                      {isOwed ? (
                        <>
                          <TrendingUp size={13} />
                          <span>+₹{g.my_balance.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
                        </>
                      ) : owes ? (
                        <>
                          <TrendingDown size={13} />
                          <span>-₹{Math.abs(g.my_balance).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={13} />
                          <span>Settled</span>
                        </>
                      )}
                    </span>
                    <ChevronRight size={17} color="#94A3B8" />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{
          background: "#FFFFFF",
          borderRadius: "16px",
          padding: "44px 20px",
          textAlign: "center",
          border: "1px solid #E2E8F0",
          boxShadow: "0 2px 10px rgba(15, 23, 42, 0.03)"
        }}>
          <div style={{
            width: "56px",
            height: "56px",
            borderRadius: "16px",
            background: "#EEF2FF",
            color: "#4F46E5",
            display: "grid",
            placeItems: "center",
            margin: "0 auto 14px"
          }}>
            <Users size={26} />
          </div>
          <h3 style={{ margin: "0 0 6px", fontSize: "1.15rem", fontWeight: 700, color: "#0F172A" }}>
            {filter === "all" ? "No shared groups yet" : "No groups matching filter"}
          </h3>
          <p style={{ margin: "0 auto 18px", maxWidth: "400px", color: "#64748B", fontSize: "0.86rem", lineHeight: 1.5 }}>
            {isGuest
              ? "You can view any group you've accepted an invitation to here."
              : "Create a group for trips, roommates, or shared outings. Invite friends via WhatsApp and split balances cleanly."}
          </p>
          {!isGuest && (
            <button
              onClick={() => setShowCreateModal(true)}
              className="primary-button"
              style={{ padding: "10px 20px", borderRadius: "10px", display: "inline-flex", alignItems: "center", gap: "6px", margin: "0 auto" }}
            >
              <Plus size={17} />
              <span>Create Your First Group</span>
            </button>
          )}
        </div>
      )}

      {/* CREATE GROUP MODAL */}
      {showCreateModal && (
        <CreateGroupModal
          onClose={() => setShowCreateModal(false)}
          onGroupCreated={handleGroupCreated}
        />
      )}

      {/* PENDING INVITATIONS MODAL */}
      {showInvitesModal && (
        <InvitationsModal
          onClose={() => setShowInvitesModal(false)}
          onInvitationAccepted={handleInvitationAccepted}
        />
      )}
    </div>
  );
}
