import React, { useState, useEffect } from "react";
import {
  LayoutDashboard,
  TrendingUp,
  Receipt,
  ArrowLeftRight,
  Tags,
  PieChart,
  BarChart3,
  Users,
  Bell,
  User,
  LogOut,
  LogIn,
  X,
  ChevronDown,
  ChevronRight,
  Repeat,
  Inbox,
  PanelLeftClose,
  PanelLeftOpen
} from "lucide-react";
import api from "../../services/api";
import BudgetBuddyLogo from "../common/BudgetBuddyLogo";

export default function Sidebar({
  activePage,
  onNavigate,
  sidebarOpen,
  setSidebarOpen,
  collapsed = false,
  onToggleCollapse,
  user,
  onLogout,
  onOpenAuth,
  selectedGroupId = null,
  onSelectGroup
}) {
  const [groups, setGroups] = useState([]);
  const [groupsDropdownOpen, setGroupsDropdownOpen] = useState(false);

  const isGuest = Boolean(user?.is_guest);

  useEffect(() => {
    if (user) {
      api.getGroups()
        .then((data) => setGroups(data || []))
        .catch((err) => console.warn("Sidebar could not load groups:", err));
    } else {
      setGroups([]);
    }
  }, [user, activePage]);

  const fullMenuItems = [
    { id: "Dashboard", title: "Dashboard", icon: LayoutDashboard },
    { id: "Groups", title: "Groups", icon: Users, hasDropdown: true },
    { id: "Income", title: "Income", icon: TrendingUp },
    { id: "Expenses", title: "Expenses", icon: Receipt },
    { id: "Transactions", title: "Transactions", icon: ArrowLeftRight },
    { id: "Categories", title: "Categories", icon: Tags },
    { id: "Budgets", title: "Budgets", icon: PieChart },
    { id: "Recurring", title: "Recurring Bills", icon: Repeat },
    { id: "Reports", title: "Reports", icon: BarChart3 },
    { id: "Group Inbox", title: "Group Inbox", icon: Inbox },
    { id: "Notifications", title: "Activity", icon: Bell },
    { id: "Profile", title: "Profile", icon: User },
  ];

  const guestMenuItems = [
    { id: "Groups", title: "My Groups", icon: Users, hasDropdown: true },
    { id: "Group Inbox", title: "Group Inbox", icon: Inbox },
    { id: "Notifications", title: "Activity", icon: Bell },
    { id: "Profile", title: "Guest Profile", icon: User },
  ];

  const menuItems = isGuest ? guestMenuItems : fullMenuItems;

  const handleGroupsMenuClick = () => {
    if (collapsed && onToggleCollapse) {
      onToggleCollapse();
    }
    onNavigate("Groups");
    if (onSelectGroup) {
      onSelectGroup(null);
    }
    setGroupsDropdownOpen((prev) => !prev);
  };

  const handleSelectGroupItem = (grpId) => {
    if (onSelectGroup) {
      onSelectGroup(grpId);
    }
    onNavigate("Groups");
    setSidebarOpen(false);
  };

  const displayEmail =
    isGuest && user?.email?.endsWith("@guest.budgetbuddy.local")
      ? "Guest Access"
      : user?.email || "";

  return (
    <>
      {sidebarOpen && (
        <div
          className="mobile-overlay"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`sidebar ${sidebarOpen ? "sidebar-open" : ""} ${collapsed ? "collapsed" : ""}`}
        aria-label="Primary Navigation"
      >
        <div className="brand">
          {collapsed ? (
            <BudgetBuddyLogo variant="icon" size={36} theme="dark" />
          ) : (
            <BudgetBuddyLogo
              variant="full"
              size={36}
              theme="dark"
              subtitle={isGuest ? "Guest Workspace" : "FinTech Manager"}
            />
          )}

          {onToggleCollapse && (
            <button
              type="button"
              className="desktop-collapse-btn"
              onClick={onToggleCollapse}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>
          )}

          <button
            type="button"
            className="mobile-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close Navigation"
          >
            <X size={20} />
          </button>
        </div>

        {!collapsed && (
          <div className="nav-label">
            {isGuest ? "GUEST ACCESS" : "WORKSPACE"}
          </div>
        )}

        <nav className="navigation">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;

            if (item.hasDropdown) {
              return (
                <div key={item.id} className="sidebar-dropdown-wrapper">
                  <button
                    type="button"
                    className={`nav-item ${isActive ? "active" : ""}`}
                    onClick={handleGroupsMenuClick}
                    title={collapsed ? item.title : undefined}
                  >
                    <Icon size={18} strokeWidth={isActive ? 2.2 : 1.9} />
                    {!collapsed && (
                      <>
                        <span style={{ flex: 1, textAlign: "left" }}>{item.title}</span>
                        {groupsDropdownOpen ? (
                          <ChevronDown size={15} />
                        ) : (
                          <ChevronRight size={15} />
                        )}
                      </>
                    )}
                  </button>

                  {!collapsed && groupsDropdownOpen && (
                    <div className="sidebar-submenu">
                      <button
                        type="button"
                        className={`sidebar-subitem ${isActive && selectedGroupId === null ? "active" : ""}`}
                        onClick={() => handleSelectGroupItem(null)}
                      >
                        <div className="sidebar-subitem-label">
                          <span className="sidebar-subitem-dot" />
                          <span>All Groups</span>
                        </div>
                        <span className="sidebar-subitem-count">{groups.length}</span>
                      </button>

                      {groups.map((grp) => (
                        <button
                          key={grp.id}
                          type="button"
                          className={`sidebar-subitem ${isActive && selectedGroupId === grp.id ? "active" : ""}`}
                          onClick={() => handleSelectGroupItem(grp.id)}
                          title={grp.name}
                        >
                          <div className="sidebar-subitem-label">
                            <span className="sidebar-subitem-dot" />
                            <span>{grp.name}</span>
                          </div>
                          <span className="sidebar-subitem-count">{grp.group_type}</span>
                        </button>
                      ))}

                      {groups.length === 0 && (
                        <div className="sidebar-submenu-empty">No groups joined yet</div>
                      )}
                    </div>
                  )}
                </div>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${isActive ? "active" : ""}`}
                onClick={() => {
                  onNavigate(item.id);
                  setSidebarOpen(false);
                }}
                title={collapsed ? item.title : undefined}
              >
                <Icon size={18} strokeWidth={isActive ? 2.2 : 1.9} />
                {!collapsed && <span>{item.title}</span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          {user ? (
            <>
              <button
                type="button"
                className="nav-item logout-btn"
                onClick={() => {
                  setSidebarOpen(false);
                  onLogout();
                }}
                title={collapsed ? "Sign Out" : undefined}
              >
                <LogOut size={18} strokeWidth={1.9} />
                {!collapsed && <span>Sign Out</span>}
              </button>

              <div className="profile" title={user.full_name || "User"}>
                <div className="avatar">
                  {user.full_name ? user.full_name.charAt(0).toUpperCase() : "U"}
                </div>
                {!collapsed && (
                  <div className="profile-info">
                    <strong>{user.full_name || "User"}</strong>
                    <span>{displayEmail}</span>
                  </div>
                )}
              </div>
            </>
          ) : (
            <button
              type="button"
              className="primary-button sidebar-signin-btn"
              onClick={() => {
                setSidebarOpen(false);
                onOpenAuth();
              }}
            >
              <LogIn size={18} />
              {!collapsed && <span>Sign In</span>}
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
