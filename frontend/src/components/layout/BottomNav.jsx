import React from "react";
import {
  LayoutDashboard,
  Users,
  BarChart3,
  User,
  Bell,
  Plus
} from "lucide-react";

export default function BottomNav({
  activePage,
  isGuest = false,
  inGroupDetail = false,
  onNavigate,
  onQuickAdd
}) {
  if (isGuest) {
    return (
      <nav className="mobile-bottom-nav" aria-label="Guest Bottom Navigation">
        <div className="mobile-bottom-nav-inner">
          <button
            type="button"
            className={`bottom-nav-item ${activePage === "Groups" ? "active" : ""}`}
            onClick={() => onNavigate("Groups")}
            aria-label="Groups"
            aria-current={activePage === "Groups" ? "page" : undefined}
          >
            <div className="bottom-nav-icon-wrapper">
              <Users size={20} strokeWidth={activePage === "Groups" ? 2.3 : 1.8} />
            </div>
            <span className="bottom-nav-label">Groups</span>
            {activePage === "Groups" && <span className="bottom-nav-indicator" />}
          </button>

          {inGroupDetail && (
            <button
              type="button"
              className="bottom-nav-center-action"
              onClick={onQuickAdd}
              aria-label="Add Expense"
              title="Add Group Expense"
            >
              <div className="center-action-btn">
                <Plus size={22} strokeWidth={2.5} />
              </div>
              <span className="bottom-nav-label center-label">Add</span>
            </button>
          )}

          <button
            type="button"
            className={`bottom-nav-item ${activePage === "Notifications" ? "active" : ""}`}
            onClick={() => onNavigate("Notifications")}
            aria-label="Activity"
            aria-current={activePage === "Notifications" ? "page" : undefined}
          >
            <div className="bottom-nav-icon-wrapper">
              <Bell size={20} strokeWidth={activePage === "Notifications" ? 2.3 : 1.8} />
            </div>
            <span className="bottom-nav-label">Activity</span>
            {activePage === "Notifications" && <span className="bottom-nav-indicator" />}
          </button>

          <button
            type="button"
            className={`bottom-nav-item ${activePage === "Profile" ? "active" : ""}`}
            onClick={() => onNavigate("Profile")}
            aria-label="Profile"
            aria-current={activePage === "Profile" ? "page" : undefined}
          >
            <div className="bottom-nav-icon-wrapper">
              <User size={20} strokeWidth={activePage === "Profile" ? 2.3 : 1.8} />
            </div>
            <span className="bottom-nav-label">Profile</span>
            {activePage === "Profile" && <span className="bottom-nav-indicator" />}
          </button>
        </div>
      </nav>
    );
  }

  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile Bottom Navigation">
      <div className="mobile-bottom-nav-inner">
        <button
          type="button"
          className={`bottom-nav-item ${activePage === "Dashboard" ? "active" : ""}`}
          onClick={() => onNavigate("Dashboard")}
          aria-label="Home"
          aria-current={activePage === "Dashboard" ? "page" : undefined}
        >
          <div className="bottom-nav-icon-wrapper">
            <LayoutDashboard size={20} strokeWidth={activePage === "Dashboard" ? 2.3 : 1.8} />
          </div>
          <span className="bottom-nav-label">Home</span>
          {activePage === "Dashboard" && <span className="bottom-nav-indicator" />}
        </button>

        <button
          type="button"
          className={`bottom-nav-item ${activePage === "Groups" ? "active" : ""}`}
          onClick={() => onNavigate("Groups")}
          aria-label="Groups"
          aria-current={activePage === "Groups" ? "page" : undefined}
        >
          <div className="bottom-nav-icon-wrapper">
            <Users size={20} strokeWidth={activePage === "Groups" ? 2.3 : 1.8} />
          </div>
          <span className="bottom-nav-label">Groups</span>
          {activePage === "Groups" && <span className="bottom-nav-indicator" />}
        </button>

        <button
          type="button"
          className="bottom-nav-center-action"
          onClick={onQuickAdd}
          aria-label="Add Expense"
          title="Add Expense"
        >
          <div className="center-action-btn">
            <Plus size={22} strokeWidth={2.5} />
          </div>
          <span className="bottom-nav-label center-label">Add</span>
        </button>

        <button
          type="button"
          className={`bottom-nav-item ${activePage === "Reports" ? "active" : ""}`}
          onClick={() => onNavigate("Reports")}
          aria-label="Reports"
          aria-current={activePage === "Reports" ? "page" : undefined}
        >
          <div className="bottom-nav-icon-wrapper">
            <BarChart3 size={20} strokeWidth={activePage === "Reports" ? 2.3 : 1.8} />
          </div>
          <span className="bottom-nav-label">Reports</span>
          {activePage === "Reports" && <span className="bottom-nav-indicator" />}
        </button>

        <button
          type="button"
          className={`bottom-nav-item ${activePage === "Profile" ? "active" : ""}`}
          onClick={() => onNavigate("Profile")}
          aria-label="Profile"
          aria-current={activePage === "Profile" ? "page" : undefined}
        >
          <div className="bottom-nav-icon-wrapper">
            <User size={20} strokeWidth={activePage === "Profile" ? 2.3 : 1.8} />
          </div>
          <span className="bottom-nav-label">Profile</span>
          {activePage === "Profile" && <span className="bottom-nav-indicator" />}
        </button>
      </div>
    </nav>
  );
}
