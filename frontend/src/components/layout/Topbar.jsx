import React, { useState, useRef, useEffect } from "react";
import {
  RefreshCw,
  Bell,
  LogIn,
  LogOut,
  User,
  Users,
  PieChart,
  ChevronDown,
  ShieldCheck,
  Sun,
  Moon,
  Plus,
  LayoutDashboard,
  Receipt,
  BarChart3,
  Inbox,
  TrendingUp,
  ArrowLeftRight,
  Tags,
  Repeat,
  MoreHorizontal,
  PiggyBank
} from "lucide-react";
import FinMateLogo from "../common/FinMateLogo";
import api from "../../services/api";

export default function Topbar({
  activePage,
  backend,
  onRefresh,
  isRefreshing,
  user,
  onOpenAuth,
  onLogout,
  onNavigate,
  onQuickAdd,
  pendingCount = 0,
  inGroupDetail = false
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isDark, setIsDark] = useState(() => localStorage.getItem("budget_buddy_theme") === "dark");
  const dropdownRef = useRef(null);
  const moreRef = useRef(null);

  const isGuest = Boolean(user?.is_guest);

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      return;
    }
    let mounted = true;
    const fetchUnread = () => {
      api.getUnreadNotificationCount()
        .then((res) => {
          if (mounted) setUnreadCount(Number(res?.unread_count || 0));
        })
        .catch(() => {});
    };
    fetchUnread();
    window.addEventListener("finmate-notifications-updated", fetchUnread);
    return () => {
      mounted = false;
      window.removeEventListener("finmate-notifications-updated", fetchUnread);
    };
  }, [user, activePage, pendingCount]);

  useEffect(() => {
    if (isDark) {
      document.body.classList.add("dark-mode");
    } else {
      document.body.classList.remove("dark-mode");
    }
  }, [isDark]);

  useEffect(() => {
    const syncTheme = () => {
      setIsDark(localStorage.getItem("budget_buddy_theme") === "dark");
    };
    window.addEventListener("finmate-theme-change", syncTheme);
    return () => window.removeEventListener("finmate-theme-change", syncTheme);
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    localStorage.setItem("budget_buddy_theme", next ? "dark" : "light");
    window.dispatchEvent(new Event("finmate-theme-change"));
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setDropdownOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(event.target)) {
        setMoreOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setDropdownOpen(false);
        setMoreOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleNav = (pageName) => {
    setDropdownOpen(false);
    setMoreOpen(false);
    if (onNavigate) {
      onNavigate(pageName);
    }
  };

  const handleSignOut = () => {
    setDropdownOpen(false);
    setMoreOpen(false);
    if (onLogout) {
      onLogout();
    }
  };

  const primaryNavItems = isGuest
    ? [
        { id: "Groups", label: "Groups", icon: Users },
        { id: "Group Inbox", label: "Group Inbox", icon: Inbox },
        { id: "Notifications", label: "Activity", icon: Bell }
      ]
    : [
        { id: "Dashboard", label: "Home", icon: LayoutDashboard },
        { id: "Groups", label: "Groups", icon: Users },
        { id: "Group Inbox", label: "Inbox", icon: Inbox },
        { id: "Expenses", label: "Expenses", icon: Receipt },
        { id: "Reports", label: "Reports", icon: BarChart3 },
        { id: "Budgets", label: "Budgets", icon: PieChart }
      ];

  const secondaryNavItems = [
    { id: "Savings", label: "Savings Goals", sub: "Targets, deposits & progress", icon: PiggyBank },
    { id: "Income", label: "Income", sub: "Track cash inflows", icon: TrendingUp },
    { id: "Transactions", label: "Transactions", sub: "Complete searchable ledger", icon: ArrowLeftRight },
    { id: "Recurring", label: "Recurring Bills", sub: "Monthly bills & subscriptions", icon: Repeat },
    { id: "Categories", label: "Categories", sub: "Manage spending tags", icon: Tags },
    { id: "Notifications", label: "Activity", sub: "Alerts & updates", icon: Bell },
    { id: "Profile", label: "Profile", sub: "Settings & security", icon: User }
  ];

  const secondaryPageIds = new Set(secondaryNavItems.map((i) => i.id));
  const isSecondaryActive = secondaryPageIds.has(activePage) || activePage === "More";

  const isOnline = backend?.status === "success";
  const displayEmail =
    isGuest && user?.email?.endsWith("@guest.budgetbuddy.local")
      ? "Guest Access"
      : user?.email || "";

  const mobilePageTitle =
    activePage === "Dashboard"
      ? "FinMate"
      : activePage === "Notifications"
      ? "Activity"
      : activePage;

  return (
    <header className="topbar topbar-unified">
      <div className="topbar-left">
        {/* Desktop & Tablet Brand Logo */}
        <button
          type="button"
          className="topbar-brand-btn"
          onClick={() => handleNav(isGuest ? "Groups" : "Dashboard")}
          aria-label="FinMate Home"
        >
          <FinMateLogo variant="full" size={30} theme={isDark ? "dark" : "light"} />
        </button>

        {/* Mobile Compact Brand + Title */}
        <div className="topbar-mobile-brand-group">
          <FinMateLogo variant="icon" size={28} theme={isDark ? "dark" : "light"} />
          <div className="topbar-mobile-title-wrap">
            <h1>{mobilePageTitle}</h1>
          </div>
        </div>
      </div>

      {/* Desktop & Tablet Horizontal Top Navigation */}
      <nav className="topbar-desktop-nav" aria-label="Primary Navigation">
        {primaryNavItems.map((item) => {
          const IconComp = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={`topbar-nav-link ${isActive ? "active" : ""}`}
              onClick={() => handleNav(item.id)}
              aria-current={isActive ? "page" : undefined}
            >
              <IconComp size={15} strokeWidth={isActive ? 2.3 : 1.9} />
              <span>{item.label}</span>
              {item.id === "Group Inbox" && pendingCount > 0 && (
                <span className="topbar-pending-pill">{pendingCount}</span>
              )}
            </button>
          );
        })}

        {!isGuest && (
          <div className="topbar-more-wrapper" ref={moreRef}>
            <button
              type="button"
              className={`topbar-nav-link ${moreOpen || isSecondaryActive ? "active" : ""}`}
              onClick={() => setMoreOpen((o) => !o)}
              aria-expanded={moreOpen}
              aria-haspopup="true"
            >
              <MoreHorizontal size={15} />
              <span>More</span>
              <ChevronDown size={13} className={moreOpen ? "rotate" : ""} />
            </button>

            {moreOpen && (
              <div className="topbar-more-dropdown" role="menu">
                {secondaryNavItems.map((sec) => {
                  const IconComp = sec.icon;
                  const active = activePage === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      className={`dropdown-menu-item ${active ? "active-item" : ""}`}
                      onClick={() => handleNav(sec.id)}
                      role="menuitem"
                    >
                      <div className="item-icon-box">
                        <IconComp size={15} />
                      </div>
                      <div className="item-text-box">
                        <strong>{sec.label}</strong>
                        <span>{sec.sub}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* Right Utility Actions */}
      <div className="topbar-actions">
        {(!isGuest || inGroupDetail) && onQuickAdd && (
          <button
            type="button"
            className="primary-button topbar-quick-add-btn desktop-only-action"
            onClick={onQuickAdd}
            aria-label="Add Expense"
          >
            <Plus size={15} strokeWidth={2.5} />
            <span>Add Expense</span>
          </button>
        )}

        <button
          type="button"
          className="icon-button topbar-action-btn desktop-only-action"
          title="Refresh Data"
          onClick={onRefresh}
          aria-label="Refresh Data"
        >
          <RefreshCw size={16} className={isRefreshing ? "spin-icon" : ""} />
        </button>

        <button
          type="button"
          className="icon-button topbar-action-btn"
          title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
          aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
          onClick={toggleTheme}
        >
          {isDark ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <button
          type="button"
          className="icon-button topbar-action-btn notification"
          title={unreadCount > 0 ? `${unreadCount} unread notifications` : "Activity & Notifications"}
          aria-label="Activity & Notifications"
          onClick={() => handleNav("Notifications")}
        >
          <Bell size={16} />
          {unreadCount > 0 && (
            <span className="topbar-unread-badge">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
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
                      {isGuest ? "Guest Member" : user?.auth_provider === "google" ? "Google Account" : "Verified Account"}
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
                      <span>Account preferences &amp; security</span>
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
                      <span>Shared expenses &amp; balances</span>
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
                        <strong>Budgets &amp; Limits</strong>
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
                      <span>Alerts &amp; group updates</span>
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
