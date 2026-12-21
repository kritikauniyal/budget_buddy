import React, { useEffect, useState, lazy, Suspense } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Layout from "./components/layout/Layout";
import FinMateLogo from "./components/common/FinMateLogo";
import PageSkeleton from "./components/common/LoadingSkeleton";
import api from "./services/api";
import { confirmAction } from "./utils/swal";
import "./App.css";

const Dashboard = lazy(() => import("./pages/Dashboard/Dashboard"));
const IncomePage = lazy(() => import("./pages/Income/IncomePage"));
const ExpensesPage = lazy(() => import("./pages/Expenses/ExpensesPage"));
const TransactionsPage = lazy(() => import("./pages/Transactions/TransactionsPage"));
const CategoriesPage = lazy(() => import("./pages/Categories/CategoriesPage"));
const BudgetsPage = lazy(() => import("./pages/Budgets/BudgetsPage"));
const SavingsPage = lazy(() => import("./pages/Savings/SavingsPage"));
const RecurringPage = lazy(() => import("./pages/Recurring/RecurringPage"));
const GroupInboxPage = lazy(() => import("./pages/GroupInbox/GroupInboxPage"));
const GroupsPage = lazy(() => import("./pages/Groups/GroupsPage"));
const ReportsPage = lazy(() => import("./pages/Reports/ReportsPage"));
const NotificationsPage = lazy(() => import("./pages/Notifications/NotificationsPage"));
const ProfilePage = lazy(() => import("./pages/Profile/ProfilePage"));
const MorePage = lazy(() => import("./pages/More/MorePage"));
const AuthPage = lazy(() => import("./pages/Auth/AuthPage"));
const OnboardingModal = lazy(() => import("./components/onboarding/OnboardingModal"));
const InvitePreviewSheet = lazy(() => import("./components/invitations/InvitePreviewSheet"));

function MainApp() {
  const { user, logout, isAuthenticated, loading: authLoading, sessionExpired } = useAuth();
  const [activePage, setActivePage] = useState("Dashboard");
  const [backend, setBackend] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // First-time onboarding popup
  const [showOnboarding, setShowOnboarding] = useState(false);

  // Dashboard Filters & State
  const [period, setPeriod] = useState("this_month");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [groupInitialTab, setGroupInitialTab] = useState("expenses");
  const [groupExpenseTrigger, setGroupExpenseTrigger] = useState(0);

  const [dashboardSummary, setDashboardSummary] = useState({});
  const [stats, setStats] = useState([]);
  const [spendingData, setSpendingData] = useState([]);
  const [categoryData, setCategoryData] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [recurringBills, setRecurringBills] = useState([]);
  const [userGroups, setUserGroups] = useState([]);
  const [savingsGoals, setSavingsGoals] = useState(null);
  const [pendingSummary, setPendingSummary] = useState({ total_pending: 0, overdue_count: 0, awaiting_confirmation_count: 0 });
  const [pendingFocusExpenseId, setPendingFocusExpenseId] = useState(null);

  // Invitation Flow State
  const [pendingInvite, setPendingInvite] = useState(null);
  const [inviteError, setInviteError] = useState("");
  const [forceAuthMode, setForceAuthMode] = useState(null);
  const [guestRecoveryCode, setGuestRecoveryCode] = useState(() =>
    sessionStorage.getItem("budget_buddy_guest_recovery_code") || ""
  );

  // Check URL invitation token or stored pending invitation
  useEffect(() => {
    const match = window.location.pathname.match(/\/invite\/([a-zA-Z0-9_-]+)/);
    const searchParam = new URLSearchParams(window.location.search).get("invite");
    const token = (match && match[1]) || searchParam || localStorage.getItem("budget_buddy_pending_invite");

    if (token) {
      api.inspectInvitation(token)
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
        // Guests go straight to their Groups dashboard, never onboarding or personal finance
        setShowOnboarding(false);
        setActivePage((prev) =>
          ["Groups", "Notifications", "Profile"].includes(prev) ? prev : "Groups"
        );
      } else {
        const seen = localStorage.getItem("budget_buddy_onboarding_done");
        if (!seen) {
          setShowOnboarding(true);
        }
      }
    }
  }, [isAuthenticated, user]);

  // If a returning guest opens the site directly with a valid cookie session, open their joined group(s) directly
  useEffect(() => {
    if (isAuthenticated && user?.is_guest && !selectedGroupId && !pendingInvite) {
      api.getGroups()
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
      const health = await api.checkHealth();
      setBackend(health);

      if (isAuthenticated) {
        const [dash, grps, rec, pend, sav] = await Promise.all([
          user?.is_guest ? Promise.resolve(null) : api.getDashboard(period, startDate, endDate),
          api.getGroups().catch(() => []),
          user?.is_guest ? Promise.resolve([]) : api.getRecurringExpenses().catch(() => []),
          api.getPendingExpensesSummary().catch(() => ({ total_pending: 0, overdue_count: 0, awaiting_confirmation_count: 0 })),
          user?.is_guest ? Promise.resolve(null) : api.getSavingsGoals().catch(() => null),
        ]);
        if (dash) {
          setDashboardSummary(dash.summary || {});
          setStats(dash.stats || []);
          setSpendingData(dash.spendingData || []);
          setCategoryData(dash.categoryData || []);
          setTransactions(dash.transactions || []);
        }
        setUserGroups(grps || []);
        setRecurringBills(rec || []);
        if (pend) setPendingSummary(pend);
        setSavingsGoals(sav || null);
      }
    } catch (err) {
      console.warn("API request failed:", err);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      loadData();
    }
  }, [isAuthenticated, user, period, startDate, endDate]);

  const handleAddExpense = async (formData) => {
    await api.addExpense({
      name: formData.name,
      amount: parseFloat(formData.amount),
      category: formData.category,
      payment_method: formData.payment_method,
      transaction_date: formData.date,
      description: formData.description,
    });
    await loadData();
  };

  const handleLogout = async () => {
    const isConfirmed = await confirmAction({
      title: "Sign Out?",
      text: "Are you sure you want to sign out of FinMate?",
      confirmButtonText: "Yes, sign out",
      confirmButtonColor: "#172554",
      icon: "question"
    });
    if (isConfirmed) {
      await logout();
      setSelectedGroupId(null);
      setActivePage("Dashboard");
    }
  };

  const handleSelectOnboardingPersonal = () => {
    localStorage.setItem("budget_buddy_onboarding_done", "true");
    setShowOnboarding(false);
    setActivePage("Dashboard");
  };

  const handleSelectOnboardingGroup = () => {
    localStorage.setItem("budget_buddy_onboarding_done", "true");
    setShowOnboarding(false);
    setActivePage("Groups");
  };

  // If session is verifying on startup, show clean loader
  if (authLoading) {
    return (
      <div className="auth-page-container">
        <div style={{ textAlign: "center" }}>
          <div style={{ margin: "0 auto 12px", display: "inline-flex" }}>
            <FinMateLogo variant="stacked" size={56} theme="dark" subtitle="Smart Finance. Better Living." />
          </div>
          <p style={{ color: "#CBD5E1", margin: "6px 0 0", fontSize: "0.86rem" }}>
            Verifying your session...
          </p>
        </div>
      </div>
    );
  }

  const handleInviteJoinSuccess = (res) => {
    setPendingInvite(null);
    if (res.recovery_code) {
      setGuestRecoveryCode(res.recovery_code);
    }
    setSelectedGroupId(res.group_id);
    setGroupInitialTab("expenses");
    setActivePage("Groups");
    window.history.replaceState({}, document.title, "/");
    loadData();
  };

  const handleInviteOpenGroup = (groupId) => {
    setPendingInvite(null);
    setSelectedGroupId(groupId);
    setGroupInitialTab("expenses");
    setActivePage("Groups");
    window.history.replaceState({}, document.title, "/");
  };

  const handleInviteClose = () => {
    setPendingInvite(null);
    setInviteError("");
    localStorage.removeItem("budget_buddy_pending_invite");
    window.history.replaceState({}, document.title, window.location.pathname.replace(/\/invite\/[a-zA-Z0-9_-]+/, "/"));
  };

  // Unauthenticated state with an invalid/expired invitation URL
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

  // Unauthenticated guest viewing direct invitation welcome screen (no login/registration wall!)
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

  // If not logged in and no pending invite to preview, show AuthPage (with Guest Restore option)
  if (!isAuthenticated && !pendingInvite) {
    return (
      <Suspense fallback={
        <div className="auth-page-container">
          <FinMateLogo variant="stacked" size={56} theme="dark" subtitle="Smart Finance. Better Living." />
        </div>
      }>
        <AuthPage
          initialMode={forceAuthMode || (sessionExpired ? "guest_restore" : "login")}
          sessionExpired={sessionExpired}
        />
      </Suspense>
    );
  }

  const handleNotificationAction = (actionUrl) => {
    if (!actionUrl) return;
    const match = actionUrl.match(/\/groups\/(\d+)(?:\?(.*))?/);
    if (match) {
      const gid = parseInt(match[1], 10);
      const query = new URLSearchParams(match[2] || "");
      const tab = query.get("tab") || "expenses";
      const pendingExpId = query.get("pending_expense");
      setSelectedGroupId(gid);
      setGroupInitialTab(tab);
      setPendingFocusExpenseId(pendingExpId ? parseInt(pendingExpId, 10) : null);
      setActivePage("Groups");
      return;
    }
    if (actionUrl.startsWith("/budgets")) {
      setActivePage("Budgets");
    } else if (actionUrl.startsWith("/savings")) {
      setActivePage("Savings");
    } else if (actionUrl.startsWith("/recurring")) {
      setActivePage("Recurring");
    } else if (actionUrl.startsWith("/expenses")) {
      setActivePage("Expenses");
    } else if (actionUrl.startsWith("/reports")) {
      setActivePage("Reports");
    }
  };

  const renderActiveModule = () => {
    // Strictly restrict guest users to their joined Groups, Activity, and Profile
    if (user?.is_guest) {
      switch (activePage) {
        case "Notifications":
          return <NotificationsPage onOpenAction={handleNotificationAction} />;
        case "Group Inbox":
          return (
            <GroupInboxPage
              currentUser={user}
              onOpenGroup={handleInviteOpenGroup}
            />
          );
        case "Profile":
          return <ProfilePage />;
        case "More":
          return <MorePage onNavigate={setActivePage} onLogout={handleLogout} />;
        case "Groups":
        default:
          return (
            <GroupsPage
              currentUser={user}
              selectedGroupId={selectedGroupId}
              onSelectGroup={setSelectedGroupId}
              initialTab={groupInitialTab}
              initialPendingExpenseId={pendingFocusExpenseId}
              onPendingHandled={() => setPendingFocusExpenseId(null)}
              externalAddTrigger={groupExpenseTrigger}
            />
          );
      }
    }

    const dashProps = {
      summary: dashboardSummary,
      stats,
      spendingData,
      categoryData,
      transactions,
      recurringBills,
      userGroups,
      savingsData: savingsGoals,
      pendingSummary,
      period,
      onPeriodChange: setPeriod,
      startDate,
      endDate,
      onDateChange: (s, e) => {
        setStartDate(s);
        setEndDate(e);
      },
      onAddExpense: handleAddExpense,
      onRefresh: loadData,
      onNavigate: setActivePage,
      onOpenGroup: handleInviteOpenGroup,
    };

    switch (activePage) {
      case "Dashboard":
        return <Dashboard {...dashProps} />;
      case "Groups":
        return (
          <GroupsPage
            currentUser={user}
            selectedGroupId={selectedGroupId}
            onSelectGroup={setSelectedGroupId}
            initialTab={groupInitialTab}
            initialPendingExpenseId={pendingFocusExpenseId}
            onPendingHandled={() => setPendingFocusExpenseId(null)}
            externalAddTrigger={groupExpenseTrigger}
          />
        );
      case "Income":
        return <IncomePage />;
      case "Expenses":
        return <ExpensesPage />;
      case "Transactions":
        return <TransactionsPage />;
      case "Categories":
        return <CategoriesPage />;
      case "Budgets":
        return <BudgetsPage />;
      case "Savings":
        return <SavingsPage />;
      case "Recurring":
        return <RecurringPage />;
      case "Reports":
        return <ReportsPage />;
      case "Group Inbox":
        return <GroupInboxPage currentUser={user} onOpenGroup={handleInviteOpenGroup} />;
      case "Notifications":
        return <NotificationsPage onOpenAction={handleNotificationAction} />;
      case "Profile":
        return <ProfilePage />;
      case "More":
        return <MorePage onNavigate={setActivePage} onLogout={handleLogout} />;
      default:
        return <Dashboard {...dashProps} />;
    }
  };

  return (
    <>
      <Layout
        activePage={activePage}
        setActivePage={setActivePage}
        backend={backend}
        onRefresh={loadData}
        isRefreshing={isRefreshing}
        user={user}
        onLogout={handleLogout}
        onOpenAuth={() => {}}
        selectedGroupId={selectedGroupId}
        onSelectGroup={setSelectedGroupId}
        pendingSummary={pendingSummary}
        onTriggerGroupExpense={() => setGroupExpenseTrigger((prev) => prev + 1)}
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
              <code style={{ background: "#ffffff", padding: "2px 8px", borderRadius: "6px", fontWeight: 800, color: "#4f46e5" }}>
                {guestRecoveryCode}
              </code>{" "}
              to restore access if your browser session expires later.
            </div>
            <button
              type="button"
              onClick={() => {
                setGuestRecoveryCode("");
                sessionStorage.removeItem("budget_buddy_guest_recovery_code");
              }}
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
        <Suspense fallback={<PageSkeleton />}>
          {renderActiveModule()}
        </Suspense>
      </Layout>

      {/* Dedicated Join Group Invitation Sheet matching reference screenshot */}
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

      {/* Onboarding Modal for New Sessions */}
      {showOnboarding && (
        <Suspense fallback={null}>
          <OnboardingModal
            onSelectPersonal={handleSelectOnboardingPersonal}
            onSelectGroup={handleSelectOnboardingGroup}
            onClose={() => {
              localStorage.setItem("budget_buddy_onboarding_done", "true");
              setShowOnboarding(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <MainApp />
    </AuthProvider>
  );
}
