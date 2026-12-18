import React, { useState, useRef, useEffect } from "react";
import {
  Menu,
  RefreshCw,
  Search,
  Bell,
  LogIn,
  LogOut,
  User,
  Users,
  PieChart,
  ChevronDown,
  ShieldCheck,
  Sun,
  Moon
} from "lucide-react";
import BudgetBuddyLogo from "../common/BudgetBuddyLogo";

export default function Topbar({
  activePage,
  backend,
  onRefresh,
  isRefreshing,
  onOpenSidebar,
  user,
  onOpenAuth,
  onLogout,
  onNavigate
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [isDark, setIsDark] = useState(() => localStorage.getItem("budget_buddy_theme") === "dark");
  const dropdownRef = useRef(null);

  const isGuest = Boolean(user?.is_guest);

  useEffect(() => {
    if (isDark) {
      document.body.classList.add("dark-mode");
    } else {
      document.body.classList.remove("dark-mode");
    }
  }, [isDark]);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    localStorage.setItem("budget_buddy_theme", next ? "dark" : "light");
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const getPageSubtitle = (page) => {
    if (isGuest && page === "Groups") {
      return "View shared expenses, member balances, and settlements for your groups.";
    }
    switch (page) {
      case "Dashboard":
        return "Real-time overview of balances, cash flow, budgets, and shared groups.";
      case "Groups":
        return "Split shared expenses, track who owes whom, and settle balances.";
      case "Income":
        return "Track salary, freelance earnings, and incoming cash flows.";
      case "Expenses":
        return "Log daily spending with categories and receipt attachments.";
      case "Transactions":
        return "Complete ledger of personal inflows and outflows.";
      case "Categories":
        return "Manage custom expense and income categories.";
      case "Budgets":
        return "Set monthly limits and track budget utilization.";
      case "Recurring":
        return "Stay ahead of upcoming recurring bills and subscriptions.";
      case "Reports":
        return "Export spending statements and category breakdowns.";
      case "Group Inbox":
        return "Review and approve shared expense submissions.";
      case "Notifications":
        return "Budget alerts, invitations, and group expense activity.";
      case "Profile":
        return "Manage your account, appearance, and security settings.";
      default:
        return "Personal finance and shared group expense management.";
    }
  };

  const handleNav = (pageName) => {
    setDropdownOpen(false);
    if (onNavigate) {
      onNavigate(pageName);
    }
  };

  const handleSignOut = () => {
    setDropdownOpen(false);
    if (onLogout) {
      onLogout();
    }
  };

  const isOnline = backend?.status === "success";
  const displayEmail =
    isGuest && user?.email?.endsWith("@guest.budgetbuddy.local")
      ? "Guest Access"
      : user?.email || "";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button
          type="button"
          className="mobile-menu"
          onClick={onOpenSidebar}
          aria-label="Open Navigation Menu"
        >
          <Menu size={21} />
        </button>

        <div className="topbar-mobile-brand">
          <BudgetBuddyLogo variant="icon" size={28} theme={isDark ? "dark" : "light"} />
        </div>

        <div className="topbar-title-group">
          <div className="topbar-tagline-row">
            <span className="topbar-brand-tag">Budget Buddy</span>
            <span className="topbar-slash">/</span>
            <span className="topbar-current-tag">{activePage === "Notifications" ? "Activity" : activePage}</span>
          </div>
          <h1>{activePage === "Notifications" ? "Activity" : activePage}</h1>
          <p>{getPageSubtitle(activePage)}</p>
        </div>
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className="icon-button topbar-action-btn desktop-only-action"
          title="Refresh Data"
          onClick={onRefresh}
          aria-label="Refresh Data"
        >
          <RefreshCw size={17} className={isRefreshing ? "spin-icon" : ""} />
        </button>

        {!isGuest && (
          <button
            type="button"
            className="icon-button topbar-action-btn desktop-only-action"
            title="Search Transactions"
            aria-label="Search Transactions"
            onClick={() => handleNav("Transactions")}
          >
            <Search size={17} />
          </button>
        )}

        <button
          type="button"
          className="icon-button topbar-action-btn"
          title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
          aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
          onClick={toggleTheme}
        >
          {isDark ? <Sun size={17} /> : <Moon size={17} />}
        </button>

        <button
          type="button"
          className="icon-button topbar-action-btn notification"
          title="Activity & Notifications"
          aria-label="Activity & Notifications"
          onClick={() => handleNav("Notifications")}
        >
          <Bell size={17} />
          <span className="notification-dot" />
        </button>

        {user ? (
          <div className="user-dropdown-wrapper" ref={dropdownRef}>
            <button
              type="button"
              className={`user-profile-trigger ${dropdownOpen ? "active" : ""}`}
              onClick={() => setDropdownOpen(!dropdownOpen)}
              aria-expanded={dropdownOpen}
              aria-haspopup="true"
              title="Account Menu"
            >
              <div className="avatar top-avatar">
                {user.full_name ? user.full_name.charAt(0).toUpperCase() : "U"}
              </div>

              <div className="user-trigger-info">
                <span className="user-trigger-name">{user.full_name || "User"}</span>
                <span className="user-trigger-sub">{isGuest ? "Guest Access" : "Personal"}</span>
              </div>

              <ChevronDown
                size={14}
                className={`user-trigger-chevron ${dropdownOpen ? "rotate" : ""}`}
              />
            </button>

            {dropdownOpen && (
              <div className="topbar-user-dropdown" role="menu">
                <div className="dropdown-user-header">
                  <div className="avatar dropdown-avatar-lg">
                    {user.full_name ? user.full_name.charAt(0).toUpperCase() : "U"}
                  </div>
                  <div className="dropdown-user-meta">
                    <strong>{user.full_name || "User"}</strong>
                    <span className="dropdown-user-email">{displayEmail}</span>
                    <span className="dropdown-badge-verified">
                      <ShieldCheck size={12} />
                      {isGuest ? "Guest Member" : "Verified Account"}
                    </span>
                  </div>
                </div>

                <div className="dropdown-divider" />

                <div className="dropdown-items-group">
                  <button
                    type="button"
                    className="dropdown-menu-item"
                    onClick={() => handleNav("Profile")}
                    role="menuitem"
                  >
                    <div className="item-icon-box">
                      <User size={16} />
                    </div>
                    <div className="item-text-box">
                      <strong>{isGuest ? "Guest Profile" : "My Profile"}</strong>
                      <span>Account preferences & security</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className="dropdown-menu-item"
                    onClick={() => handleNav("Groups")}
                    role="menuitem"
                  >
                    <div className="item-icon-box">
                      <Users size={16} />
                    </div>
                    <div className="item-text-box">
                      <strong>{isGuest ? "My Groups" : "Group Expenses"}</strong>
                      <span>Shared expenses & balances</span>
                    </div>
                  </button>

                  {!isGuest && (
                    <button
                      type="button"
                      className="dropdown-menu-item"
                      onClick={() => handleNav("Budgets")}
                      role="menuitem"
                    >
                      <div className="item-icon-box">
                        <PieChart size={16} />
                      </div>
                      <div className="item-text-box">
                        <strong>Budgets & Limits</strong>
                        <span>Monthly spending controls</span>
                      </div>
                    </button>
                  )}

                  <button
                    type="button"
                    className="dropdown-menu-item"
                    onClick={() => handleNav("Notifications")}
                    role="menuitem"
                  >
                    <div className="item-icon-box">
                      <Bell size={16} />
                    </div>
                    <div className="item-text-box">
                      <strong>Activity</strong>
                      <span>Alerts & group updates</span>
                    </div>
                  </button>
                </div>

                <div className="dropdown-divider" />

                <div className="dropdown-footer">
                  <button
                    type="button"
                    className="dropdown-logout-btn"
                    onClick={handleSignOut}
                    role="menuitem"
                  >
                    <LogOut size={16} />
                    <span>Sign Out</span>
                  </button>

                  <div className="dropdown-sync-status">
                    <span className={`status-dot ${isOnline ? "pulsing" : ""}`} />
                    <span>{isOnline ? "Connected" : "Connecting..."}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            className="primary-button topbar-login-btn"
            onClick={onOpenAuth}
          >
            <LogIn size={16} />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
}
