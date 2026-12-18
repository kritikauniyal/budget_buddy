import React, { useState, useEffect, useCallback } from "react";
import Sidebar from "./Sidebar";
import Topbar from "./Topbar";
import BottomNav from "./BottomNav";
import AddPersonalExpenseModal from "../expenses/AddPersonalExpenseModal";
import BudgetBuddyLogo from "../common/BudgetBuddyLogo";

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
  onSelectGroup,
  onTriggerGroupExpense,
  children
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [showPersonalExpenseModal, setShowPersonalExpenseModal] = useState(false);

  // Unified navigation handler: always closes mobile sidebar & keeps bottom nav in sync
  const navigateTo = useCallback((page) => {
    setActivePage(page);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [setActivePage]);

  // Safety sync: whenever activePage changes from anywhere, ensure mobile drawer closes
  useEffect(() => {
    setSidebarOpen(false);
  }, [activePage]);

  // Escape key & background scroll lock while mobile sidebar drawer is open
  useEffect(() => {
    if (!sidebarOpen) {
      document.body.style.overflow = "";
      return;
    }

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        setSidebarOpen(false);
      }
    };

    if (window.innerWidth <= 991) {
      document.body.style.overflow = "hidden";
    }
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [sidebarOpen]);

  const handleQuickAddClick = () => {
    setSidebarOpen(false);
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
    <div className={`app-container ${sidebarCollapsed ? "sidebar-is-collapsed" : ""}`}>
      <Sidebar
        activePage={activePage}
        onNavigate={navigateTo}
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        user={user}
        onLogout={() => {
          setSidebarOpen(false);
          if (onLogout) onLogout();
        }}
        onOpenAuth={() => {
          setSidebarOpen(false);
          if (onOpenAuth) onOpenAuth();
        }}
        selectedGroupId={selectedGroupId}
        onSelectGroup={onSelectGroup}
      />

      <main className="main-content">
        <Topbar
          activePage={activePage}
          backend={backend}
          onRefresh={onRefresh}
          isRefreshing={isRefreshing}
          onOpenSidebar={() => setSidebarOpen(true)}
          user={user}
          onOpenAuth={onOpenAuth}
          onLogout={onLogout}
          onNavigate={navigateTo}
        />

        <div className="page-content">
          {children}

          <footer className="bottom-note">
            <BudgetBuddyLogo variant="full" size={22} theme="light" />
            <span>Personal Finance & Shared Group Expense Management</span>
          </footer>
        </div>

        {/* Synchronized Mobile Bottom Navigation Bar */}
        <BottomNav
          activePage={activePage}
          isGuest={Boolean(user?.is_guest)}
          inGroupDetail={activePage === "Groups" && Boolean(selectedGroupId)}
          onNavigate={navigateTo}
          onQuickAdd={handleQuickAddClick}
        />

        {/* Dedicated Personal Add Expense Modal (for registered users) */}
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
