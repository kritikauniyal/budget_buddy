import React, { useEffect, useState, useMemo, lazy, Suspense } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { createFastApiClient } from "./api/fastapi";
import { FinmateProvider, useStore } from "./lib/store";
import { Shell } from "./screens/Shell";
import { Auth } from "./screens/Auth";
import { Home } from "./screens/Home";
import { Money, TransactionSheet } from "./screens/Money";
import { AddSheet } from "./forms/AddSheet";
import { Card, ErrorState, ToastProvider } from "./ui";
import FinMateLogo from "./components/common/FinMateLogo";
import PageSkeleton from "./components/common/LoadingSkeleton";
import api from "./services/api";
import { confirmAction } from "./utils/swal";

const Reports = lazy(() => import("./screens/Reports").then((m) => ({ default: m.Reports })));
const Calendar = lazy(() => import("./screens/Reports").then((m) => ({ default: m.Calendar })));
const MasterReport = lazy(() => import("./screens/MasterReport").then((m) => ({ default: m.MasterReport })));
const AdminDashboard = lazy(() => import("./screens/AdminDashboard").then((m) => ({ default: m.AdminDashboard })));
const Groups = lazy(() => import("./screens/Groups").then((m) => ({ default: m.Groups })));
const GroupScreen = lazy(() => import("./screens/Groups").then((m) => ({ default: m.GroupScreen })));
const GroupInboxScreen = lazy(() => import("./screens/Groups").then((m) => ({ default: m.GroupInboxScreen })));
const Plan = lazy(() => import("./screens/Plan").then((m) => ({ default: m.Plan })));
const Account = lazy(() => import("./screens/Account").then((m) => ({ default: m.Account })));
const AlertSettings = lazy(() => import("./screens/Account").then((m) => ({ default: m.AlertSettings })));
const Alerts = lazy(() => import("./screens/Account").then((m) => ({ default: m.Alerts })));
const Categories = lazy(() => import("./screens/Account").then((m) => ({ default: m.Categories })));
const Help = lazy(() => import("./screens/Account").then((m) => ({ default: m.Help })));
const ProfileScreen = lazy(() => import("./screens/Account").then((m) => ({ default: m.ProfileScreen })));
const Security = lazy(() => import("./screens/Account").then((m) => ({ default: m.Security })));
const Gallery = lazy(() => import("./screens/Gallery").then((m) => ({ default: m.Gallery })));
const MorePage = lazy(() => import("./pages/More/MorePage"));
const InvitePreviewSheet = lazy(() => import("./components/invitations/InvitePreviewSheet"));

const PAGE_TO_HASH = {
  Dashboard: "home",
  Transactions: "money",
  Reports: "reports",
  MasterReport: "master-report",
  Calendar: "calendar",
  Groups: "groups",
  "Group Inbox": "inbox",
  Budgets: "plan/budget",
  Savings: "plan/goals",
  Recurring: "plan/bills",
  Account: "account",
  Profile: "profile",
  Notifications: "alerts",
  AlertSettings: "alerts/settings",
  Categories: "categories",
  Security: "security",
  Help: "help",
  Design: "design",
  Admin: "admin",
  More: "more",
};

const HASH_TO_PAGE = {
  home: "Dashboard",
  groups: "Groups",
  reports: "Reports",
  "master-report": "MasterReport",
  calendar: "Calendar",
  money: "Transactions",
  expenses: "Transactions",
  income: "Transactions",
  budgets: "Budgets",
  savings: "Savings",
  recurring: "Recurring",
  categories: "Categories",
  inbox: "Group Inbox",
  alerts: "Notifications",
  account: "Account",
  profile: "Profile",
  security: "Security",
  help: "Help",
  design: "Design",
  admin: "Admin",
  more: "More",
};

function Phase4Workspace({
  activePage,
  setActivePage,
  user,
  onLogout,
  onRefreshLegacy,
  isRefreshing,
  selectedGroupId,
  setSelectedGroupId,
  groupInitialTab,
  pendingFocusExpenseId,
  setPendingFocusExpenseId,
  pendingSummary,
  guestRecoveryCode,
  onDismissRecoveryCode,
  onNotificationAction,
}) {
  const store = useStore();
  const [addReq, setAddReq] = useState(null);
  const [openTx, setOpenTx] = useState(null);
  const isGuest = Boolean(user?.is_guest);

  const handleRefreshAll = async () => {
    await Promise.all([onRefreshLegacy(), store.reload()]);
  };

  const handleNavigate = (page) => {
    if (page === "Groups") {
      setSelectedGroupId(null);
    }
    setActivePage(page);
    const targetHash = PAGE_TO_HASH[page];
    if (targetHash && window.location.hash !== `#/${targetHash}`) {
      window.location.hash = `/${targetHash}`;
    }
  };

  const handleQuickAddClick = () => {
    if (activePage === "Groups" && selectedGroupId) {
      setAddReq({ mode: "group", groupId: String(selectedGroupId) });
    } else if (isGuest) {
      const firstGid = store.data?.groups?.[0]?.id;
      if (firstGid) {
        setAddReq({ mode: "group", groupId: String(firstGid) });
      } else {
        setActivePage("Groups");
      }
    } else {
      setAddReq({ mode: "expense" });
    }
  };

  const mapGroupTab = (t) => (t === "balances" || t === "settlements" ? "balances" : t === "members" || t === "people" ? "people" : "bills");

  const renderScreen = () => {
    if (!store.data) {
      return store.status === "error" ? (
        <Card>
          <ErrorState onRetry={() => void store.reload()} />
        </Card>
      ) : (
        <PageSkeleton />
      );
    }

    if (isGuest) {
      switch (activePage) {
        case "Notifications":
          return <Alerts onOpenAction={onNotificationAction} isGuest />;
        case "Group Inbox":
          return <GroupInboxScreen onAdd={setAddReq} />;
        case "Account":
          return <Account onSignOut={onLogout} isGuest />;
        case "Profile":
          return <ProfileScreen isGuest />;
        case "Security":
          return <Security isGuest />;
        case "Help":
          return <Help isGuest />;
        case "More":
          return <MorePage onNavigate={handleNavigate} onLogout={onLogout} />;
        case "Groups":
        default:
          return selectedGroupId ? (
            <GroupScreen
              id={String(selectedGroupId)}
              initialTab={mapGroupTab(groupInitialTab)}
              focusExpenseId={pendingFocusExpenseId ? String(pendingFocusExpenseId) : null}
              onFocusHandled={() => setPendingFocusExpenseId(null)}
              onAdd={setAddReq}
              isGuest
            />
          ) : (
            <Groups isGuest />
          );
      }
    }

    switch (activePage) {
      case "Dashboard":
        return (
          <Home
            onAdd={setAddReq}
            onOpen={setOpenTx}
            onBudget={() => setActivePage("Budgets")}
            onNavigate={handleNavigate}
          />
        );
      case "Transactions":
        return <Money onOpen={setOpenTx} onAdd={setAddReq} />;
      case "Reports":
        return <Reports />;
      case "MasterReport":
        return <MasterReport />;
      case "Calendar":
        return <Calendar />;
      case "Groups":
        return selectedGroupId ? (
          <GroupScreen
            id={String(selectedGroupId)}
            initialTab={mapGroupTab(groupInitialTab)}
            focusExpenseId={pendingFocusExpenseId ? String(pendingFocusExpenseId) : null}
            onFocusHandled={() => setPendingFocusExpenseId(null)}
            onAdd={setAddReq}
          />
        ) : (
          <Groups />
        );
      case "Group Inbox":
        return <GroupInboxScreen onAdd={setAddReq} />;
      case "Budgets":
        return <Plan tab="budget" />;
      case "Savings":
        return <Plan tab="goals" />;
      case "Recurring":
        return <Plan tab="bills" />;
      case "Categories":
        return <Categories />;
      case "Notifications":
        return <Alerts onOpenAction={onNotificationAction} />;
      case "AlertSettings":
        return <AlertSettings />;
      case "Account":
        return <Account onSignOut={onLogout} isAdmin={Boolean(user?.is_admin)} />;
      case "Admin":
        return <AdminDashboard />;
      case "Profile":
        return <ProfileScreen />;
      case "Security":
        return <Security />;
      case "Help":
        return <Help />;
      case "Design":
        return <Gallery />;
      case "More":
        return <MorePage onNavigate={handleNavigate} onLogout={onLogout} />;
      default:
        return (
          <Home
            onAdd={setAddReq}
            onOpen={setOpenTx}
            onBudget={() => setActivePage("Budgets")}
            onNavigate={handleNavigate}
          />
        );
    }
  };

  return (
    <>
      <Shell
        activePage={activePage}
        onNavigate={handleNavigate}
        user={user}
        onLogout={onLogout}
        onRefresh={handleRefreshAll}
        isRefreshing={isRefreshing}
        onQuickAdd={handleQuickAddClick}
        inGroupDetail={activePage === "Groups" && Boolean(selectedGroupId)}
        pendingCount={pendingSummary?.total_pending || 0}
      >
        {user?.is_guest && guestRecoveryCode && (
          <div
            style={{
              background: "#eef2ff",
              border: "1px solid #c7d2fe",
              borderRadius: "14px",
              padding: "12px 16px",
              marginBottom: "14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div style={{ fontSize: "0.84rem", color: "#312e81" }}>
              <strong>Guest Session Active:</strong> Save your recovery code{" "}
              <code
                style={{
                  background: "#ffffff",
                  padding: "2px 8px",
                  borderRadius: "6px",
                  fontWeight: 800,
                  color: "#4f46e5",
                }}
              >
                {guestRecoveryCode}
              </code>{" "}
              to restore access if your browser session expires later.
            </div>
            <button
              type="button"
              onClick={onDismissRecoveryCode}
              style={{
                background: "#4f46e5",
                color: "#ffffff",
                border: "none",
                borderRadius: "8px",
                padding: "6px 12px",
                fontSize: "0.78rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Got it
            </button>
          </div>
        )}
        <Suspense fallback={<PageSkeleton />}>{renderScreen()}</Suspense>
      </Shell>

      {store.data && (
        <>
          <AddSheet request={addReq} onClose={() => setAddReq(null)} isGuest={isGuest} />
          {!isGuest && (
            <TransactionSheet
              t={openTx}
              onClose={() => setOpenTx(null)}
              onEdit={(t) => {
                setOpenTx(null);
                setAddReq({ mode: t.kind, edit: t });
              }}
            />
          )}
        </>
      )}
    </>
  );
}

function MainApp() {
  const { user, logout, isAuthenticated, loading: authLoading, sessionExpired, setAuthSession, setGuestSession } = useAuth();
  const [activePage, setActivePage] = useState("Dashboard");
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [groupInitialTab, setGroupInitialTab] = useState("expenses");
  const [pendingSummary, setPendingSummary] = useState({ total_pending: 0, overdue_count: 0, awaiting_confirmation_count: 0 });
  const [pendingFocusExpenseId, setPendingFocusExpenseId] = useState(null);

  const [pendingInvite, setPendingInvite] = useState(null);
  const [inviteError, setInviteError] = useState("");
  const [forceAuthMode, setForceAuthMode] = useState(null);
  const [guestRecoveryCode, setGuestRecoveryCode] = useState(() =>
    sessionStorage.getItem("budget_buddy_guest_recovery_code") || ""
  );

  const finmateApi = useMemo(
    () =>
      createFastApiClient({
        setAuthSession,
        setGuestSession,
        logout,
        acceptInvite: (tok) => api.acceptInvitation(tok),
      }),
    [setAuthSession, setGuestSession, logout]
  );

  useEffect(() => {
    // Support direct app links like https://domain.com/master-report?year=2026&month=12 and https://domain.com/admin
    const pathname = window.location.pathname.toLowerCase();
    if (pathname.startsWith("/master-report")) {
      const qs = window.location.search || "";
      window.history.replaceState({}, document.title, `/#/master-report${qs}`);
    } else if (pathname.startsWith("/admin")) {
      const qs = window.location.search || "";
      window.history.replaceState({}, document.title, `/#/admin${qs}`);
    }

    const syncFromHash = () => {
      const rawHash = window.location.hash.replace(/^#\/?/, "");
      const pathOnly = rawHash.split("?")[0].toLowerCase();
      if (!pathOnly || pathOnly === "home") {
        setSelectedGroupId(null);
        setActivePage("Dashboard");
        return;
      }
      const [base, sub] = pathOnly.split("/");
      if (base === "groups") {
        setSelectedGroupId(null);
        setActivePage("Groups");
        return;
      }
      if (base === "group" && sub && /^\d+$/.test(sub)) {
        setSelectedGroupId(parseInt(sub, 10));
        setActivePage("Groups");
        return;
      }
      if (base === "plan") {
        setActivePage(sub === "goals" ? "Savings" : sub === "bills" ? "Recurring" : "Budgets");
        return;
      }
      if (base === "alerts" && sub === "settings") {
        setActivePage("AlertSettings");
        return;
      }
      if (HASH_TO_PAGE[base]) {
        setActivePage(HASH_TO_PAGE[base]);
      }
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  useEffect(() => {
    const match = window.location.pathname.match(/\/invite\/([a-zA-Z0-9_-]+)/);
    const searchParam = new URLSearchParams(window.location.search).get("invite");
    const token = (match && match[1]) || searchParam || localStorage.getItem("budget_buddy_pending_invite");

    if (token) {
      api
        .inspectInvitation(token)
        .then((data) => {
          setPendingInvite(data);
          setInviteError("");
        })
        .catch((err) => {
          console.warn("Could not inspect invitation:", err);
          localStorage.removeItem("budget_buddy_pending_invite");
          if (match && match[1]) {
            setInviteError(err.message || "This invitation link is invalid or has expired.");
          }
        });
    }

    if (isAuthenticated && user) {
      if (user.is_guest) {
        setActivePage((prev) => (["Groups", "Notifications", "Profile"].includes(prev) ? prev : "Groups"));
      }
    }
  }, [isAuthenticated, user]);

  useEffect(() => {
    if (isAuthenticated && user?.is_guest && !selectedGroupId && !pendingInvite) {
      api
        .getGroups()
        .then((grps) => {
          if (grps && grps.length === 1) {
            setSelectedGroupId(grps[0].id);
            setGroupInitialTab("expenses");
          }
        })
        .catch(() => {});
    }
  }, [isAuthenticated, user?.is_guest, selectedGroupId, pendingInvite]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      if (isAuthenticated) {
        const pend = await api.getPendingExpensesSummary().catch(() => ({
          total_pending: 0,
          overdue_count: 0,
          awaiting_confirmation_count: 0,
        }));
        if (pend) setPendingSummary(pend);
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      void loadData();
    }
  }, [isAuthenticated, user]);

  const handleLogout = async () => {
    const isConfirmed = await confirmAction({
      title: "Sign Out?",
      text: "Are you sure you want to sign out of FinMate?",
      confirmButtonText: "Yes, sign out",
      confirmButtonColor: "#172554",
      icon: "question",
    });
    if (isConfirmed) {
      await logout();
      setSelectedGroupId(null);
      setActivePage("Dashboard");
    }
  };

  if (authLoading) {
    return (
      <div className="auth-page-container">
        <div style={{ textAlign: "center" }}>
          <div style={{ margin: "0 auto 12px", display: "inline-flex" }}>
            <FinMateLogo variant="stacked" size={56} theme="dark" subtitle="Smart Finance. Better Living." />
          </div>
          <p style={{ color: "#CBD5E1", margin: "6px 0 0", fontSize: "0.86rem" }}>Verifying your session...</p>
        </div>
      </div>
    );
  }

  const handleInviteJoinSuccess = (res) => {
    setPendingInvite(null);
    if (res.recovery_code) setGuestRecoveryCode(res.recovery_code);
    setSelectedGroupId(res.group_id);
    setGroupInitialTab("expenses");
    setActivePage("Groups");
    window.history.replaceState({}, document.title, "/");
    void loadData();
    window.dispatchEvent(new Event("finmate-reload-store"));
  };

  const handleInviteOpenGroup = (groupId) => {
    setPendingInvite(null);
    setSelectedGroupId(groupId);
    setGroupInitialTab("expenses");
    setActivePage("Groups");
    window.history.replaceState({}, document.title, "/");
    window.dispatchEvent(new Event("finmate-reload-store"));
  };

  const handleInviteClose = () => {
    setPendingInvite(null);
    setInviteError("");
    localStorage.removeItem("budget_buddy_pending_invite");
    window.history.replaceState({}, document.title, window.location.pathname.replace(/\/invite\/[a-zA-Z0-9_-]+/, "/"));
  };

  if (!isAuthenticated && inviteError && !pendingInvite) {
    return (
      <div className="auth-page-container">
        <div className="auth-card" style={{ textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px", color: "#0f172a" }}>Invitation Unavailable</h2>
          <p style={{ color: "#64748b", marginBottom: "20px", fontSize: "0.92rem" }}>{inviteError}</p>
          <button
            type="button"
            className="primary-button"
            style={{ width: "100%" }}
            onClick={() => {
              setInviteError("");
              window.history.replaceState({}, document.title, "/");
            }}
          >
            Go to FinMate
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthenticated && pendingInvite) {
    return (
      <div className="auth-page-container" style={{ background: "linear-gradient(135deg, #eef2ff 0%, #f8fafc 100%)" }}>
        <Suspense fallback={<FinMateLogo variant="stacked" size={48} theme="light" />}>
          <InvitePreviewSheet
            invite={pendingInvite}
            onJoinSuccess={handleInviteJoinSuccess}
            onOpenGroup={handleInviteOpenGroup}
            onClose={handleInviteClose}
            onOpenRestore={() => {
              setPendingInvite(null);
              setForceAuthMode("guest_restore");
            }}
          />
        </Suspense>
      </div>
    );
  }

  if (!isAuthenticated && !pendingInvite) {
    return (
      <Auth
        finmateApi={finmateApi}
        initialMode={forceAuthMode || (sessionExpired ? "guest_restore" : "login")}
        sessionExpired={sessionExpired}
        onDone={() => setForceAuthMode(null)}
      />
    );
  }

  const handleNotificationAction = (actionUrl) => {
    if (!actionUrl) return;
    window.dispatchEvent(new Event("finmate-reload-store"));
    const match = actionUrl.match(/\/groups\/(\d+)(?:\?(.*))?/);
    if (match) {
      const gid = parseInt(match[1], 10);
      const query = new URLSearchParams(match[2] || "");
      const tab = query.get("tab") || "expenses";
      const pendingExpId = query.get("pending_expense") || query.get("expense_id");
      setSelectedGroupId(gid);
      setGroupInitialTab(tab);
      setPendingFocusExpenseId(pendingExpId ? parseInt(pendingExpId, 10) : null);
      setActivePage("Groups");
      return;
    }
    if (actionUrl.startsWith("/budgets")) setActivePage("Budgets");
    else if (actionUrl.startsWith("/savings")) setActivePage("Savings");
    else if (actionUrl.startsWith("/recurring")) setActivePage("Recurring");
    else if (actionUrl.startsWith("/expenses")) setActivePage("Transactions");
    else if (actionUrl.startsWith("/master-report")) {
      window.location.hash = actionUrl.startsWith("/") ? `#${actionUrl}` : `#/${actionUrl}`;
      setActivePage("MasterReport");
    } else if (actionUrl.startsWith("/reports")) setActivePage("Reports");
    else if (actionUrl.startsWith("/profile")) {
      const qIdx = actionUrl.indexOf("?");
      const query = new URLSearchParams(qIdx >= 0 ? actionUrl.slice(qIdx + 1) : "");
      setActivePage(query.get("tab") === "security" ? "Security" : "Profile");
    } else if (actionUrl.startsWith("/notifications")) setActivePage("Notifications");
    else if (actionUrl.startsWith("/dashboard")) setActivePage("Dashboard");
  };

  return (
    <FinmateProvider api={finmateApi}>
      <Phase4Workspace
        activePage={activePage}
        setActivePage={setActivePage}
        user={user}
        onLogout={handleLogout}
        onRefreshLegacy={loadData}
        isRefreshing={isRefreshing}
        selectedGroupId={selectedGroupId}
        setSelectedGroupId={setSelectedGroupId}
        groupInitialTab={groupInitialTab}
        pendingFocusExpenseId={pendingFocusExpenseId}
        setPendingFocusExpenseId={setPendingFocusExpenseId}
        pendingSummary={pendingSummary}
        guestRecoveryCode={guestRecoveryCode}
        onDismissRecoveryCode={() => {
          setGuestRecoveryCode("");
          sessionStorage.removeItem("budget_buddy_guest_recovery_code");
        }}
        onNotificationAction={handleNotificationAction}
      />

      {pendingInvite && (
        <Suspense fallback={null}>
          <InvitePreviewSheet
            invite={pendingInvite}
            onJoinSuccess={handleInviteJoinSuccess}
            onOpenGroup={handleInviteOpenGroup}
            onClose={handleInviteClose}
          />
        </Suspense>
      )}
    </FinmateProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <MainApp />
      </AuthProvider>
    </ToastProvider>
  );
}
