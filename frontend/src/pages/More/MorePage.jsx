import React, { useState, useEffect } from "react";
import {
  Inbox,
  TrendingUp,
  ArrowLeftRight,
  Tags,
  Target,
  Repeat,
  BarChart3,
  Bell,
  UserCheck,
  ShieldCheck,
  LogOut,
  ChevronRight,
  Moon,
  Sun,
  Users,
  PiggyBank
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { confirmAction } from "../../utils/swal";

export default function MorePage({ onNavigate, onLogout }) {
  const { user } = useAuth();
  const [isDark, setIsDark] = useState(() => localStorage.getItem("budget_buddy_theme") === "dark");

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
    if (next) {
      document.body.classList.add("dark-mode");
    } else {
      document.body.classList.remove("dark-mode");
    }
    window.dispatchEvent(new Event("finmate-theme-change"));
  };

  const handleSignOutClick = async () => {
    const confirmed = await confirmAction({
      title: "Sign out of FinMate?",
      text: "You can sign back in anytime to view your synced finances.",
      confirmButtonText: "Sign Out",
      icon: "question"
    });
    if (confirmed && onLogout) {
      onLogout();
    }
  };

  const isGuest = Boolean(user?.is_guest);

  const financeTools = isGuest
    ? [
        { id: "Groups", label: "My Groups", sub: "View shared expenses & balances", icon: Users, color: "#4f46e5" },
        { id: "Group Inbox", label: "Group Inbox", sub: "Review group activity & shares", icon: Inbox, color: "#0d9488" }
      ]
    : [
        { id: "Group Inbox", label: "Group Inbox", sub: "Shared expenses across all groups", icon: Inbox, color: "#4f46e5" },
        { id: "Savings", label: "Savings Goals", sub: "Targets, deposits & progress", icon: PiggyBank, color: "#0d9488" },
        { id: "Income", label: "Income", sub: "Salary, freelance & cash inflows", icon: TrendingUp, color: "#16a34a" },
        { id: "Transactions", label: "Transactions", sub: "Full searchable money ledger", icon: ArrowLeftRight, color: "#0284c7" },
        { id: "Budgets", label: "Budgets & Limits", sub: "Monthly targets & alerts", icon: Target, color: "#d97706" },
        { id: "Recurring", label: "Recurring Bills", sub: "Rent, Wi-Fi & scheduled bills", icon: Repeat, color: "#7c3aed" },
        { id: "Categories", label: "Categories", sub: "Customize spending labels", icon: Tags, color: "#0d9488" },
        { id: "Reports", label: "Financial Reports", sub: "Analytics, trends & exports", icon: BarChart3, color: "#172554" }
      ];

  const accountItems = [
    { id: "Notifications", label: "Activity & Alerts", sub: "Budget alerts & group updates", icon: Bell, color: "#f59e0b" },
    { id: "Profile", label: "Profile & Security", sub: "Currency, password & details", icon: UserCheck, color: "#4f46e5" }
  ];

  const displayEmail =
    isGuest && user?.email?.endsWith("@guest.budgetbuddy.local")
      ? "Guest Group Member"
      : user?.email || "";

  return (
    <div className="module-page more-page-wrapper">
      {/* Account Summary Header Card */}
      <div className="more-profile-card">
        <div className="more-profile-left">
          <div className="more-avatar-lg">
            {user?.full_name ? user.full_name.charAt(0).toUpperCase() : "F"}
          </div>
          <div className="more-profile-meta">
            <h3>{user?.full_name || "FinMate User"}</h3>
            <p>{displayEmail}</p>
            <span className="more-verified-pill">
              <ShieldCheck size={12} />
              {isGuest ? "Guest Access" : user?.auth_provider === "google" ? "Google Account" : "Verified Member"}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="outline-button more-edit-profile-btn"
          onClick={() => onNavigate("Profile")}
        >
          Manage
        </button>
      </div>

      {/* Appearance Toggle Row */}
      <div className="more-section-group">
        <div className="more-section-title">Appearance</div>
        <div className="more-menu-card">
          <button
            type="button"
            className="more-menu-row"
            onClick={toggleTheme}
            role="switch"
            aria-checked={isDark}
          >
            <div className="more-row-left">
              <div className="more-row-icon" style={{ background: isDark ? "rgba(79,70,229,0.18)" : "#eef2ff", color: "#4f46e5" }}>
                {isDark ? <Moon size={18} /> : <Sun size={18} />}
              </div>
              <div className="more-row-text">
                <strong>Dark Mode</strong>
                <span>{isDark ? "Enabled — Easy on the eyes" : "Disabled — Clean daylight view"}</span>
              </div>
            </div>
            <div className={`finmate-switch ${isDark ? "on" : ""}`}>
              <span className="finmate-switch-thumb" />
            </div>
          </button>
        </div>
      </div>

      {/* Finance Tools List */}
      <div className="more-section-group">
        <div className="more-section-title">{isGuest ? "Shared Access" : "Finance & Tools"}</div>
        <div className="more-menu-card">
          {financeTools.map((item) => {
            const IconComp = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className="more-menu-row"
                onClick={() => onNavigate(item.id)}
              >
                <div className="more-row-left">
                  <div
                    className="more-row-icon"
                    style={{ background: `${item.color}16`, color: item.color }}
                  >
                    <IconComp size={18} />
                  </div>
                  <div className="more-row-text">
                    <strong>{item.label}</strong>
                    <span>{item.sub}</span>
                  </div>
                </div>
                <ChevronRight size={17} className="more-row-chevron" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Account & Activity */}
      <div className="more-section-group">
        <div className="more-section-title">Account &amp; Notifications</div>
        <div className="more-menu-card">
          {accountItems.map((item) => {
            const IconComp = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className="more-menu-row"
                onClick={() => onNavigate(item.id)}
              >
                <div className="more-row-left">
                  <div
                    className="more-row-icon"
                    style={{ background: `${item.color}16`, color: item.color }}
                  >
                    <IconComp size={18} />
                  </div>
                  <div className="more-row-text">
                    <strong>{item.label}</strong>
                    <span>{item.sub}</span>
                  </div>
                </div>
                <ChevronRight size={17} className="more-row-chevron" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Sign Out Button */}
      <button
        type="button"
        className="more-signout-btn"
        onClick={handleSignOutClick}
      >
        <LogOut size={17} />
        <span>Sign Out</span>
      </button>
    </div>
  );
}
