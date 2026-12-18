import React, { useState } from "react";
import { Users, CheckCircle2, AlertCircle, ArrowRight, Lock, Mail, User, Phone, X, Eye, EyeOff, KeyRound } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { confirmAction } from "../../utils/swal";

export default function InvitePreviewSheet({
  invite,
  onJoinSuccess,
  onOpenGroup,
  onClose,
  onOpenRestore,
}) {
  const { user, isAuthenticated, login, register, setGuestSession } = useAuth();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [declined, setDeclined] = useState(false);

  // Inline Auth State (only shown for universal share links or registered-user invites)
  const [showAuthInline, setShowAuthInline] = useState(false);
  const [authMode, setAuthMode] = useState("guest"); // 'guest' | 'login' | 'register'
  const [guestName, setGuestName] = useState(invite?.invitee_name || "");
  const [guestPhone, setGuestPhone] = useState(invite?.invitee_phone || "");
  const [authName, setAuthName] = useState(invite?.invitee_name || "");
  const [authEmail, setAuthEmail] = useState(invite?.invitee_email || "");
  const [authPhone, setAuthPhone] = useState(invite?.invitee_phone || "");
  const [authPassword, setAuthPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  if (!invite) return null;

  const isAlreadyMember = Boolean(invite.is_already_member);
  const isAlreadyUsed = Boolean(invite.is_already_used);
  const isExpired = Boolean(invite.is_expired || invite.status === "expired");
  const isCancelled = invite.status === "cancelled";
  const isDeclined = invite.status === "declined" || invite.status === "rejected";

  // Targeted Guest Invite: backend already identified the guest (e.g. Chhotu, is_guest=1)
  const isTargetedGuestInvite = Boolean(invite.is_guest_invite && !invite.is_universal_share);

  // Handle Accept & Join
  const handleAccept = async () => {
    setError("");

    // Case 1: Targeted Guest Invitation (e.g. Chhotu opens WhatsApp link)
    if (isTargetedGuestInvite && (!isAuthenticated || user?.is_guest)) {
      setLoading(true);
      try {
        const res = await api.acceptInvitation(invite.token);
        if (res.user) {
          setGuestSession(res.user, res.recovery_code || null);
        }
        localStorage.removeItem("budget_buddy_pending_invite");
        window.history.replaceState({}, document.title, "/");
        if (onJoinSuccess) {
          onJoinSuccess(res);
        }
      } catch (err) {
        setError(err.message || "Failed to accept invitation. Please try again.");
        setLoading(false);
      }
      return;
    }

    // If Admin opened their own targeted guest link in the same logged-in browser
    if (isTargetedGuestInvite && isAuthenticated && invite.is_inviter_self) {
      setError("You are currently signed in as the group admin. Open this WhatsApp link in an Incognito/Private browser window to test joining as " + (invite.invited_user_name || "your guest") + ".");
      return;
    }

    // Case 2: Universal share link or registered account invite while not logged in
    if (!isAuthenticated) {
      localStorage.setItem("budget_buddy_pending_invite", invite.token);
      setAuthMode(invite.is_guest_invite ? "guest" : "login");
      setShowAuthInline(true);
      return;
    }

    // Case 3: Already signed-in user accepting invitation
    setLoading(true);
    try {
      const res = await api.acceptInvitation(invite.token);
      if (res.user && res.is_guest_session) {
        setGuestSession(res.user, res.recovery_code || null);
      }
      localStorage.removeItem("budget_buddy_pending_invite");
      window.history.replaceState({}, document.title, "/");
      if (onJoinSuccess) {
        onJoinSuccess(res);
      }
    } catch (err) {
      setError(err.message || "Failed to join group. Please try again.");
      setLoading(false);
    }
  };

  // Handle Guest Join Submit (for universal share links)
  const handleGuestJoin = async (e) => {
    e.preventDefault();
    if (!guestName.trim()) {
      setAuthError("Please enter your name to join.");
      return;
    }
    setAuthLoading(true);
    setAuthError("");
    try {
      const data = await api.joinAsGuest(invite.token, {
        guest_name: guestName.trim(),
        phone: guestPhone.trim() || null,
      });
      setGuestSession(data.user, data.recovery_code || null);
      localStorage.removeItem("budget_buddy_pending_invite");
      window.history.replaceState({}, document.title, "/");
      if (onJoinSuccess) {
        onJoinSuccess({
          group_id: data.group_id,
          group_name: data.group_name,
          recovery_code: data.recovery_code,
          user: data.user,
        });
      }
    } catch (err) {
      setAuthError(err.message || "Failed to join as guest.");
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Decline
  const handleDecline = async () => {
    const isConfirmed = await confirmAction({
      title: "Decline Invitation?",
      text: `Are you sure you want to decline the invitation to join "${invite.group_name}"?`,
      confirmButtonText: "Yes, decline",
      confirmButtonColor: "#ef4444",
      icon: "warning"
    });
    if (!isConfirmed) return;

    setLoading(true);
    setError("");
    try {
      await api.declineInvitation(invite.token);
      localStorage.removeItem("budget_buddy_pending_invite");
      window.history.replaceState({}, document.title, "/");
      setDeclined(true);
      setTimeout(() => {
        if (onClose) onClose();
      }, 1800);
    } catch (err) {
      setError(err.message || "Could not decline invitation.");
    } finally {
      setLoading(false);
    }
  };

  // Handle Inline Registered Auth Submit
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError("");

    if (!authEmail.trim() || !authPassword) {
      setAuthError("Please fill in email and password.");
      return;
    }

    if (authMode === "register" && !authName.trim()) {
      setAuthError("Please enter your full name.");
      return;
    }

    if (authPassword.length < 6) {
      setAuthError("Password must be at least 6 characters.");
      return;
    }

    setAuthLoading(true);
    try {
      if (authMode === "register") {
        await register(
          authName.trim(),
          authEmail.trim().toLowerCase(),
          authPassword,
          authPhone.trim() || null,
          invite.token
        );
      } else {
        await login(authEmail.trim().toLowerCase(), authPassword);
        await api.acceptInvitation(invite.token);
      }

      localStorage.removeItem("budget_buddy_pending_invite");
      window.history.replaceState({}, document.title, "/");

      if (onJoinSuccess) {
        onJoinSuccess({
          group_id: invite.group_id,
          group_name: invite.group_name,
        });
      }
    } catch (err) {
      setAuthError(err.message || "Authentication failed. Please check your credentials.");
      setAuthLoading(false);
    }
  };

  return (
    <div
      className="invite-sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading && !authLoading && isAuthenticated) {
          if (onClose) onClose();
        }
      }}
    >
      <div className="invite-sheet-card">
        {isAuthenticated && (
          <button
            type="button"
            onClick={onClose}
            style={{
              position: "absolute",
              top: "16px",
              right: "16px",
              background: "none",
              border: "none",
              color: "#94a3b8",
              cursor: "pointer",
              padding: "4px"
            }}
            aria-label="Close"
          >
            <X size={20} />
          </button>
        )}

        {/* DECLINED STATE */}
        {declined || isDeclined ? (
          <div style={{ padding: "20px 0" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: "#f1f5f9",
                color: "#64748b",
                display: "grid",
                placeItems: "center",
                margin: "0 auto 16px",
              }}
            >
              <X size={28} />
            </div>
            <h3 style={{ fontSize: "1.2rem", fontWeight: 700, color: "#1e293b", margin: "0 0 8px" }}>
              Invitation Declined
            </h3>
            <p style={{ fontSize: "0.9rem", color: "#64748b", margin: "0 0 20px", lineHeight: 1.5 }}>
              You have declined the invitation to join "{invite.group_name}". You have not been added to the group.
            </p>
            <button
              type="button"
              className="invite-btn-decline"
              style={{ width: "100%", padding: "12px 20px" }}
              onClick={onClose}
            >
              Close
            </button>
          </div>
        ) : isExpired || isCancelled ? (
          /* EXPIRED OR CANCELLED STATE */
          <div style={{ padding: "16px 0" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: "#fef2f2",
                color: "#ef4444",
                display: "grid",
                placeItems: "center",
                margin: "0 auto 16px",
              }}
            >
              <AlertCircle size={28} />
            </div>
            <h3 style={{ fontSize: "1.2rem", fontWeight: 700, color: "#1e293b", margin: "0 0 8px" }}>
              {isCancelled ? "Invitation Cancelled" : "Invitation Expired"}
            </h3>
            <p style={{ fontSize: "0.9rem", color: "#64748b", margin: "0 0 20px" }}>
              {isCancelled
                ? `This invitation to join "${invite.group_name}" has been cancelled by the group admin.`
                : `This invitation link to join "${invite.group_name}" has expired. Please ask the group admin for a new link.`}
            </p>
            <button
              type="button"
              className="invite-btn-decline"
              style={{ width: "100%", padding: "12px 20px" }}
              onClick={onClose}
            >
              Dismiss
            </button>
          </div>
        ) : isAlreadyMember ? (
          /* ALREADY A MEMBER STATE */
          <div style={{ padding: "16px 0" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: "#ede9fe",
                color: "#6366f1",
                display: "grid",
                placeItems: "center",
                margin: "0 auto 16px",
              }}
            >
              <Users size={28} />
            </div>
            <h2 style={{ fontSize: "1.35rem", fontWeight: 800, color: "#0f172a", margin: "0 0 8px" }}>
              Already in "{invite.group_name}"
            </h2>
            <p style={{ fontSize: "0.92rem", color: "#475569", margin: "0 0 24px", lineHeight: 1.5 }}>
              You are already an active member of this group. Tap below to open your shared group inbox.
            </p>
            <button
              type="button"
              className="invite-btn-accept"
              style={{ width: "100%", padding: "14px 20px" }}
              onClick={() => {
                if (onOpenGroup) onOpenGroup(invite.group_id);
              }}
            >
              <ArrowRight size={18} />
              <span>Open Group Inbox</span>
            </button>
          </div>
        ) : isAlreadyUsed ? (
          /* SINGLE-USE TOKEN ALREADY USED STATE */
          <div style={{ padding: "16px 0" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: "#fef3c7",
                color: "#d97706",
                display: "grid",
                placeItems: "center",
                margin: "0 auto 16px",
              }}
            >
              <Lock size={26} />
            </div>
            <h3 style={{ fontSize: "1.2rem", fontWeight: 700, color: "#1e293b", margin: "0 0 8px" }}>
              Invitation Link Already Used
            </h3>
            <p style={{ fontSize: "0.9rem", color: "#64748b", margin: "0 0 20px", lineHeight: 1.5 }}>
              This invitation to "{invite.group_name}" has already been accepted. For security, invitation links are single-use.
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {onOpenRestore && (
                <button
                  type="button"
                  className="invite-btn-accept"
                  style={{ width: "100%", padding: "12px 18px" }}
                  onClick={onOpenRestore}
                >
                  <KeyRound size={16} />
                  <span>Restore My Guest Access</span>
                </button>
              )}
              <button
                type="button"
                className="invite-btn-decline"
                style={{ width: "100%", padding: "12px 18px" }}
                onClick={onClose}
              >
                Close
              </button>
            </div>
          </div>
        ) : showAuthInline ? (
          /* INLINE AUTH FORM FOR UNIVERSAL LINKS OR REGISTERED ACCOUNTS */
          <div style={{ textAlign: "left", padding: "4px 0" }}>
            <div style={{ textAlign: "center", marginBottom: "16px" }}>
              <div
                style={{
                  width: "50px",
                  height: "50px",
                  borderRadius: "50%",
                  background: "#ede9fe",
                  color: "#6366f1",
                  display: "grid",
                  placeItems: "center",
                  margin: "0 auto 10px",
                }}
              >
                <Users size={24} />
              </div>
              <h3 style={{ fontSize: "1.2rem", fontWeight: 700, margin: "0 0 4px", color: "#0f172a" }}>
                Join "{invite.group_name}"
              </h3>
              <p style={{ fontSize: "0.85rem", color: "#64748b", margin: 0 }}>
                {authMode === "guest"
                  ? "Enter your name to join immediately as a guest"
                  : authMode === "register"
                  ? "Create an account to join instantly"
                  : "Sign in to join instantly"}
              </p>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr 1fr",
                background: "#f1f5f9",
                borderRadius: "10px",
                padding: "3px",
                marginBottom: "16px",
              }}
            >
              <button
                type="button"
                onClick={() => { setAuthMode("guest"); setAuthError(""); }}
                style={{
                  padding: "8px 4px",
                  borderRadius: "8px",
                  border: "none",
                  fontWeight: 600,
                  fontSize: "0.8rem",
                  cursor: "pointer",
                  background: authMode === "guest" ? "#ffffff" : "transparent",
                  color: authMode === "guest" ? "#6366f1" : "#64748b",
                  boxShadow: authMode === "guest" ? "0 2px 5px rgba(0,0,0,0.06)" : "none",
                }}
              >
                Join as Guest
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode("login"); setAuthError(""); }}
                style={{
                  padding: "8px 4px",
                  borderRadius: "8px",
                  border: "none",
                  fontWeight: 600,
                  fontSize: "0.8rem",
                  cursor: "pointer",
                  background: authMode === "login" ? "#ffffff" : "transparent",
                  color: authMode === "login" ? "#6366f1" : "#64748b",
                  boxShadow: authMode === "login" ? "0 2px 5px rgba(0,0,0,0.06)" : "none",
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode("register"); setAuthError(""); }}
                style={{
                  padding: "8px 4px",
                  borderRadius: "8px",
                  border: "none",
                  fontWeight: 600,
                  fontSize: "0.8rem",
                  cursor: "pointer",
                  background: authMode === "register" ? "#ffffff" : "transparent",
                  color: authMode === "register" ? "#6366f1" : "#64748b",
                  boxShadow: authMode === "register" ? "0 2px 5px rgba(0,0,0,0.06)" : "none",
                }}
              >
                Register
              </button>
            </div>

            {authError && (
              <div className="auth-alert error" style={{ marginBottom: "12px", fontSize: "0.82rem" }}>
                <span>{authError}</span>
              </div>
            )}

            {authMode === "guest" ? (
              <form onSubmit={handleGuestJoin} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div>
                  <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#475569", display: "block", marginBottom: "4px" }}>
                    Your Name (Required)
                  </label>
                  <div style={{ position: "relative" }}>
                    <User size={16} color="#94a3b8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                    <input
                      type="text"
                      required
                      placeholder="e.g. Chhotu"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: "10px", border: "1px solid #cbd5e1", fontSize: "0.88rem" }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#475569", display: "block", marginBottom: "4px" }}>
                    Phone Number (Optional)
                  </label>
                  <div style={{ position: "relative" }}>
                    <Phone size={16} color="#94a3b8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                    <input
                      type="tel"
                      placeholder="e.g. +91 98765 43210"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: "10px", border: "1px solid #cbd5e1", fontSize: "0.88rem" }}
                    />
                  </div>
                </div>

                <div style={{ display: "flex", gap: "10px", marginTop: "8px" }}>
                  <button type="button" className="invite-btn-decline" onClick={() => setShowAuthInline(false)} style={{ flex: 1, padding: "12px" }}>
                    Back
                  </button>
                  <button type="submit" className="invite-btn-accept" disabled={authLoading} style={{ flex: 2, padding: "12px" }}>
                    {authLoading ? "Joining..." : "Accept & Enter Group"}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleAuthSubmit} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {authMode === "register" && (
                  <div>
                    <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#475569", display: "block", marginBottom: "4px" }}>
                      Your Name
                    </label>
                    <div style={{ position: "relative" }}>
                      <User size={16} color="#94a3b8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                      <input
                        type="text"
                        required
                        placeholder="e.g. Rahul Sharma"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: "10px", border: "1px solid #cbd5e1", fontSize: "0.88rem" }}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#475569", display: "block", marginBottom: "4px" }}>
                    Email Address
                  </label>
                  <div style={{ position: "relative" }}>
                    <Mail size={16} color="#94a3b8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                    <input
                      type="email"
                      required
                      placeholder="you@example.com"
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      style={{ width: "100%", padding: "10px 12px 10px 36px", borderRadius: "10px", border: "1px solid #cbd5e1", fontSize: "0.88rem" }}
                    />
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: "0.78rem", fontWeight: 600, color: "#475569", display: "block", marginBottom: "4px" }}>
                    Password
                  </label>
                  <div style={{ position: "relative" }}>
                    <Lock size={16} color="#94a3b8" style={{ position: "absolute", left: "12px", top: "12px" }} />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      placeholder="••••••••"
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      style={{ width: "100%", padding: "10px 36px 10px 36px", borderRadius: "10px", border: "1px solid #cbd5e1", fontSize: "0.88rem" }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      style={{ position: "absolute", right: "10px", top: "10px", background: "none", border: "none", color: "#94a3b8", cursor: "pointer" }}
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "10px", marginTop: "8px" }}>
                  <button type="button" className="invite-btn-decline" onClick={() => setShowAuthInline(false)} style={{ flex: 1, padding: "12px" }}>
                    Back
                  </button>
                  <button type="submit" className="invite-btn-accept" disabled={authLoading} style={{ flex: 2, padding: "12px" }}>
                    {authLoading ? "Please wait..." : authMode === "register" ? "Join Group" : "Sign In & Join"}
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : (
          /* DIRECT WELCOME PREVIEW SHEET */
          <div>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                background: "#ede9fe",
                color: "#6366f1",
                display: "grid",
                placeItems: "center",
                margin: "0 auto 16px",
              }}
            >
              <Users size={28} />
            </div>

            {invite.invited_user_name && (
              <div
                style={{
                  display: "inline-block",
                  padding: "4px 12px",
                  borderRadius: "20px",
                  background: "#f5f3ff",
                  color: "#6366f1",
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  marginBottom: "10px",
                }}
              >
                Welcome, {invite.invited_user_name}!
              </div>
            )}

            <h2
              style={{
                fontSize: "1.42rem",
                fontWeight: 800,
                color: "#0f172a",
                margin: "0 0 12px",
                letterSpacing: "-0.3px",
              }}
            >
              {invite.group_name}
            </h2>

            <p
              style={{
                fontSize: "0.96rem",
                color: "#475569",
                lineHeight: 1.55,
                margin: "0 0 24px",
              }}
            >
              You are invited to join <strong style={{ color: "#0f172a" }}>{invite.group_name}</strong> by{" "}
              <strong style={{ color: "#0f172a" }}>{invite.invited_by_name || "Group Admin"}</strong>.
              <span style={{ display: "block", fontSize: "0.84rem", color: "#64748b", marginTop: "6px" }}>
                {invite.group_type || "Friends"} group • {invite.member_count || 1}{" "}
                {(invite.member_count || 1) === 1 ? "member" : "members"} • Share expenses & split balances effortlessly
              </span>
            </p>

            {error && (
              <div className="auth-alert error" style={{ marginBottom: "16px", textAlign: "left" }}>
                <span>{error}</span>
              </div>
            )}

            <div style={{ display: "flex", gap: "12px", alignItems: "center" }}>
              <button
                type="button"
                className="invite-btn-decline"
                disabled={loading}
                onClick={handleDecline}
                style={{
                  flex: "1 1 0%",
                  background: "#ffffff",
                  border: "1.5px solid #e2e8f0",
                  color: "#0f172a",
                  borderRadius: "14px",
                  padding: "14px 16px",
                  fontWeight: 600,
                  fontSize: "0.92rem",
                  cursor: "pointer",
                }}
              >
                Decline Invitation
              </button>

              <button
                type="button"
                className="invite-btn-accept"
                disabled={loading}
                onClick={handleAccept}
                style={{
                  flex: "1.5 1 0%",
                  background: "#6366f1",
                  border: "none",
                  color: "#ffffff",
                  borderRadius: "14px",
                  padding: "14px 18px",
                  fontWeight: 600,
                  fontSize: "0.92rem",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "8px",
                  cursor: "pointer",
                  boxShadow: "0 4px 14px rgba(99, 102, 241, 0.35)",
                }}
              >
                <CheckCircle2 size={18} />
                <span>{loading ? "Joining..." : "Accept Invitation"}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
