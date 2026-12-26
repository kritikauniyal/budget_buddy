import React, { useState } from "react";
import { Users, CheckCircle2, AlertCircle, ArrowRight, Lock, KeyRound, X } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { confirmAction } from "../../utils/swal";
import { Badge, Button, Card, ErrorText, PasswordField, Segmented, Sheet, TextField } from "../../ui";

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

  const [showAuthInline, setShowAuthInline] = useState(false);
  const [authMode, setAuthMode] = useState("guest");
  const [guestName, setGuestName] = useState(invite?.invitee_name || "");
  const [guestPhone, setGuestPhone] = useState(invite?.invitee_phone || "");
  const [authName, setAuthName] = useState(invite?.invitee_name || "");
  const [authEmail, setAuthEmail] = useState(invite?.invitee_email || "");
  const [authPhone, setAuthPhone] = useState(invite?.invitee_phone || "");
  const [authPassword, setAuthPassword] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  if (!invite) return null;

  const isAlreadyMember = Boolean(invite.is_already_member);
  const isAlreadyUsed = Boolean(invite.is_already_used);
  const isExpired = Boolean(invite.is_expired || invite.status === "expired");
  const isCancelled = invite.status === "cancelled";
  const isDeclined = invite.status === "declined" || invite.status === "rejected";
  const isTargetedGuestInvite = Boolean(invite.is_guest_invite && !invite.is_universal_share);

  const handleAccept = async () => {
    setError("");
    if (isTargetedGuestInvite && (!isAuthenticated || user?.is_guest)) {
      setLoading(true);
      try {
        const res = await api.acceptInvitation(invite.token);
        if (res.user) {
          setGuestSession(res.user, res.recovery_code || null);
        }
        localStorage.removeItem("budget_buddy_pending_invite");
        window.history.replaceState({}, document.title, "/");
        if (onJoinSuccess) onJoinSuccess(res);
      } catch (err) {
        setError(err.message || "Failed to accept invitation. Please try again.");
        setLoading(false);
      }
      return;
    }

    if (isTargetedGuestInvite && isAuthenticated && invite.is_inviter_self) {
      setError(
        `You are signed in as the group admin. Open this link in a private browser window to test joining as ${invite.invited_user_name || "your guest"}.`
      );
      return;
    }

    if (!isAuthenticated) {
      localStorage.setItem("budget_buddy_pending_invite", invite.token);
      setAuthMode(invite.is_guest_invite ? "guest" : "login");
      setShowAuthInline(true);
      return;
    }

    setLoading(true);
    try {
      const res = await api.acceptInvitation(invite.token);
      if (res.user && res.is_guest_session) {
        setGuestSession(res.user, res.recovery_code || null);
      }
      localStorage.removeItem("budget_buddy_pending_invite");
      window.history.replaceState({}, document.title, "/");
      if (onJoinSuccess) onJoinSuccess(res);
    } catch (err) {
      setError(err.message || "Failed to join group. Please try again.");
      setLoading(false);
    }
  };

  const handleGuestJoin = async (e) => {
    e.preventDefault();
    setAuthError("");
    if (!guestName.trim()) {
      setAuthError("Please enter your name to join.");
      return;
    }
    setAuthLoading(true);
    try {
      const res = await api.acceptInvitationAsGuest(invite.token, {
        name: guestName.trim(),
        phone: guestPhone.trim() || null,
      });
      if (res.user) {
        setGuestSession(res.user, res.recovery_code || null);
      }
      localStorage.removeItem("budget_buddy_pending_invite");
      window.history.replaceState({}, document.title, "/");
      if (onJoinSuccess) onJoinSuccess(res);
    } catch (err) {
      setAuthError(err.message || "Failed to join group as guest.");
      setAuthLoading(false);
    }
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError("");
    if (authMode === "register" && authPassword.length < 8) {
      setAuthError("Use at least 8 characters for your password.");
      return;
    }
    setAuthLoading(true);
    try {
      if (authMode === "login") {
        await login(authEmail, authPassword, invite.token);
      } else {
        await register(authName, authEmail, authPhone || null, authPassword, invite.token);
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

  const handleDecline = async () => {
    const confirmed = await confirmAction({
      title: `Decline "${invite.group_name}"?`,
      text: "Are you sure you want to decline this invitation? You will not be added to the group.",
      confirmButtonText: "Yes, decline",
      confirmButtonColor: "#B0410E",
      icon: "warning",
    });
    if (!confirmed) return;

    setLoading(true);
    setError("");
    try {
      await api.declineInvitation(invite.token);
      localStorage.removeItem("budget_buddy_pending_invite");
      window.history.replaceState({}, document.title, window.location.pathname.replace(/\/invite\/[a-zA-Z0-9_-]+/, "/"));
      setDeclined(true);
    } catch (err) {
      setError(err.message || "Failed to decline invitation.");
    } finally {
      setLoading(false);
    }
  };

  const sheetTitle =
    declined || isDeclined
      ? "Invitation declined"
      : isExpired || isCancelled
        ? isCancelled
          ? "Invitation cancelled"
          : "Invitation expired"
        : isAlreadyMember
          ? `Already in ${invite.group_name}`
          : isAlreadyUsed
            ? "Link already used"
            : showAuthInline
              ? `Join ${invite.group_name}`
              : invite.group_name;

  return (
    <Sheet
      open={Boolean(invite)}
      onClose={() => {
        if (!loading && !authLoading && onClose) onClose();
      }}
      busy={loading || authLoading}
      title={sheetTitle}
      footer={
        declined || isDeclined || isExpired || isCancelled ? (
          <Button full variant="secondary" onClick={onClose}>
            Close
          </Button>
        ) : isAlreadyMember ? (
          <Button full icon={ArrowRight} onClick={() => onOpenGroup?.(invite.group_id)}>
            Open group
          </Button>
        ) : isAlreadyUsed ? (
          <div className="flex flex-col gap-2">
            {onOpenRestore && (
              <Button full icon={KeyRound} onClick={onOpenRestore}>
                Open with invite code
              </Button>
            )}
            <Button full variant="secondary" onClick={onClose}>
              Close
            </Button>
          </div>
        ) : !showAuthInline ? (
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" disabled={loading} onClick={handleDecline}>
              Decline
            </Button>
            <Button
              className="flex-[1.5]"
              icon={CheckCircle2}
              loading={loading}
              onClick={handleAccept}
            >
              {loading ? "Joining..." : "Accept invitation"}
            </Button>
          </div>
        ) : undefined
      }
    >
      {declined || isDeclined ? (
        <Card className="flex flex-col items-center gap-2 py-6 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-sunk text-muted">
            <X size={24} aria-hidden />
          </span>
          <p className="text-body text-muted">
            You declined the invitation to join <strong>{invite.group_name}</strong>. You have not been added.
          </p>
        </Card>
      ) : isExpired || isCancelled ? (
        <Card className="flex flex-col items-center gap-2 py-6 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-danger-soft text-danger">
            <AlertCircle size={24} aria-hidden />
          </span>
          <p className="text-body text-muted">
            {isCancelled
              ? `This invitation to join "${invite.group_name}" was cancelled by the group admin.`
              : `This invitation link to join "${invite.group_name}" has expired. Ask the group admin for a new link.`}
          </p>
        </Card>
      ) : isAlreadyMember ? (
        <Card className="flex flex-col items-center gap-2 py-6 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-accent-soft text-accent">
            <Users size={24} aria-hidden />
          </span>
          <p className="text-body text-muted">
            You are already an active member of <strong>{invite.group_name}</strong>. Open the group to view bills and balances.
          </p>
        </Card>
      ) : isAlreadyUsed ? (
        <Card className="flex flex-col items-center gap-2 py-6 text-center">
          <span className="grid size-12 place-items-center rounded-full bg-warn-soft text-warn">
            <Lock size={24} aria-hidden />
          </span>
          <p className="text-body text-muted">
            This invitation to <strong>{invite.group_name}</strong> has already been used. Invitation links are single-use.
          </p>
        </Card>
      ) : showAuthInline ? (
        <div className="flex flex-col gap-4">
          <p className="text-body text-muted">
            {authMode === "guest"
              ? "Enter your name to join immediately without creating a password."
              : authMode === "register"
                ? "Create an account to join this group."
                : "Sign in to your account to join this group."}
          </p>

          <Segmented
            label="How to join"
            value={authMode}
            onChange={(m) => {
              setAuthMode(m);
              setAuthError("");
            }}
            options={[
              { value: "guest", label: "Guest" },
              { value: "login", label: "Sign in" },
              { value: "register", label: "Create" },
            ]}
          />

          <ErrorText>{authError}</ErrorText>

          {authMode === "guest" ? (
            <form onSubmit={handleGuestJoin} className="flex flex-col gap-3">
              <TextField
                label="Your name"
                placeholder="Chhotu"
                required
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
              />
              <TextField
                label="Phone (optional)"
                type="tel"
                placeholder="+91 98765 43210"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
              />
              <div className="mt-2 flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={() => setShowAuthInline(false)}>
                  Back
                </Button>
                <Button type="submit" className="flex-[1.5]" loading={authLoading}>
                  {authLoading ? "Joining..." : "Accept & join"}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleAuthSubmit} className="flex flex-col gap-3">
              {authMode === "register" && (
                <TextField
                  label="Your name"
                  placeholder="Rahul Sharma"
                  required
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                />
              )}
              <TextField
                label="Email"
                type="email"
                placeholder="name@example.com"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
              />
              <PasswordField
                label="Password"
                hint={authMode === "register" ? "At least 8 characters" : undefined}
                required
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
              />
              <div className="mt-2 flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={() => setShowAuthInline(false)}>
                  Back
                </Button>
                <Button type="submit" className="flex-[1.5]" loading={authLoading}>
                  {authLoading ? "Joining..." : authMode === "register" ? "Create & join" : "Sign in & join"}
                </Button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4 text-center">
          <span className="grid size-14 place-items-center rounded-xl bg-accent-soft text-accent">
            <Users size={28} aria-hidden />
          </span>
          {invite.invited_user_name && <Badge tone="good">Welcome, {invite.invited_user_name}</Badge>}
          <p className="text-body text-muted">
            You are invited to join <strong className="text-ink">{invite.group_name}</strong> by{" "}
            <strong className="text-ink">{invite.invited_by_name || "Group Admin"}</strong>.
          </p>
          <Card className="w-full text-left">
            <p className="text-label font-bold text-ink">
              {invite.group_type || "Friends"} group • {invite.member_count || 1}{" "}
              {(invite.member_count || 1) === 1 ? "member" : "members"}
            </p>
            <p className="mt-1 text-label text-muted">
              Track shared expenses cleanly, see who paid what, and settle up without confusion.
            </p>
          </Card>
          <ErrorText>{error}</ErrorText>
        </div>
      )}
    </Sheet>
  );
}
