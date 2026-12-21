import React, { useState, useCallback, useEffect } from "react";
import Topbar from "./Topbar";
import BottomNav from "./BottomNav";
import AddPersonalExpenseModal from "../expenses/AddPersonalExpenseModal";
import FinMateLogo from "../common/FinMateLogo";

export default function Layout({
  activePage,
  setActivePage,
  backend,
  onRefresh,
  isRefreshing,
  user,
  onLogout,
  onOpenAuth,
  selectedGroupId,
  pendingSummary,
  onTriggerGroupExpense,
  children
}) {
  const [showPersonalExpenseModal, setShowPersonalExpenseModal] = useState(false);
  const [isDark, setIsDark] = useState(() => localStorage.getItem("budget_buddy_theme") === "dark");

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(localStorage.getItem("budget_buddy_theme") === "dark");
    };
    window.addEventListener("finmate-theme-change", syncTheme);
    return () => window.removeEventListener("finmate-theme-change", syncTheme);
  }, []);

  const navigateTo = useCallback((page) => {
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [setActivePage]);

  const handleQuickAddClick = () => {
    if (activePage === "Groups" && selectedGroupId) {
      if (onTriggerGroupExpense) {
        onTriggerGroupExpense();
      }
    } else if (user?.is_guest) {
      navigateTo("Groups");
    } else {
      setShowPersonalExpenseModal(true);
    }
  };

  return (
    <div className="app-container app-no-sidebar">
      <main className="main-content full-width-main">
        <Topbar
          activePage={activePage}
          backend={backend}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          user={user}
          onOpenAuth={onOpenAuth}
          onLogout={onLogout}
          onNavigate={navigateTo}
          onQuickAdd={handleQuickAddClick}
          pendingCount={pendingSummary?.total_pending || 0}
          inGroupDetail={activePage === "Groups" && Boolean(selectedGroupId)}
        />

        <div className="page-content">
          {children}

          <footer className="bottom-note">
            <FinMateLogo variant="full" size={24} theme={isDark ? "dark" : "light"} />
            <span>Smart Finance. Better Living.</span>
          </footer>
        </div>

        <BottomNav
          activePage={activePage}
          isGuest={Boolean(user?.is_guest)}
          inGroupDetail={activePage === "Groups" && Boolean(selectedGroupId)}
          onNavigate={navigateTo}
          onQuickAdd={handleQuickAddClick}
        />

        {!user?.is_guest && (
          <AddPersonalExpenseModal
            isOpen={showPersonalExpenseModal}
            onClose={() => setShowPersonalExpenseModal(false)}
            onExpenseAdded={onRefresh}
          />
        )}
      </main>
    </div>
  );
}
