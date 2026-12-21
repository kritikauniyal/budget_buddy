import React, { useState, useEffect } from "react";
import {
  Mail,
  Lock,
  User,
  Phone,
  Eye,
  EyeOff,
  AlertCircle,
  Users,
  CheckCircle2,
  ArrowRight,
  KeyRound,
  ArrowLeft,
  ShieldCheck
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import FinMateLogo from "../../components/common/FinMateLogo";

export default function AuthPage({ initialMode = "login", sessionExpired = false }) {
  const { login, register, setGuestSession } = useAuth();
  const [authMode, setAuthMode] = useState(initialMode || "login"); // 'login' | 'register' | 'forgot' | 'guest_restore'
  const [showPassword, setShowPassword] = useState(false);

  // Invitation info if invited via link
  const [inviteToken, setInviteToken] = useState("");
  const [inviteDetails, setInviteDetails] = useState(null);

  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });

  // Guest Restore state
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryPhone, setRecoveryPhone] = useState("");

  // Forgot Password specific state
  const [forgotStep, setForgotStep] = useState(1);
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [resetHint, setResetHint] = useState("");

  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialMode) {
      setAuthMode(initialMode);
    }
  }, [initialMode]);

  useEffect(() => {
    const match = window.location.pathname.match(/\/invite\/([a-zA-Z0-9_-]+)/);
    const params = new URLSearchParams(window.location.search);
    const token = (match && match[1]) || params.get("invite") || localStorage.getItem("budget_buddy_pending_invite");
    if (token) {
      setInviteToken(token);
      setAuthMode("register");
      api.inspectInvitation(token)
        .then((data) => {
          setInviteDetails(data);
          if (data.invitee_email) {
            setFormData((prev) => ({ ...prev, email: data.invitee_email }));
          }
          if (data.invitee_name) {
            setFormData((prev) => ({ ...prev, fullName: data.invitee_name }));
          }
          if (data.invitee_phone) {
            setFormData((prev) => ({ ...prev, phone: data.invitee_phone }));
          }
        })
        .catch((err) => {
          console.warn("Could not inspect invitation:", err);
        });
    }
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    if (authMode === "register") {
      if (!formData.fullName.trim()) {
        setError("Please enter your full name.");
        return;
      }
      if (formData.password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }
      if (formData.password !== formData.confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

    setLoading(true);
    try {
      if (authMode === "register") {
        await register(
          formData.fullName,
          formData.email,
          formData.password,
          formData.phone || null,
          inviteToken || null
        );
      } else if (authMode === "login") {
        await login(formData.email, formData.password);
        if (inviteToken) {
          try {
            await api.acceptInvitation(inviteToken);
          } catch (e) {
            console.warn("Could not auto-accept invite on login:", e);
          }
        }
      }
    } catch (err) {
      setError(err.message || "Authentication failed. Please verify your credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleGuestRestore = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");

    if (!recoveryCode.trim()) {
      setError("Please enter your Guest Recovery Code.");
      return;
    }

    setLoading(true);
    try {
      const res = await api.restoreGuestAccess({
        recovery_code: recoveryCode.trim().toUpperCase(),
        phone: recoveryPhone.trim() || null,
      });
      setGuestSession(res.user, res.recovery_code || null);
    } catch (err) {
      setError(err.message || "Invalid recovery code. Ask your group admin for a fresh invite link.");
    } finally {
      setLoading(false);
    }
  };

  const handleRequestResetCode = async (e) => {
    e.preventDefault();
    if (!formData.email.trim()) {
      setError("Please enter your registered email address.");
      return;
    }
    setError("");
    setLoading(true);
    try {
      const res = await api.forgotPassword(formData.email.trim());
      setSuccessMsg(res.message || "Reset instructions prepared.");
      if (res.reset_code) {
        setResetCode(res.reset_code);
        setResetHint(res.reset_code);
      }
      setForgotStep(2);
    } catch (err) {
      setError(err.message || "Failed to find account or generate reset code.");
    } finally {
      setLoading(false);
    }
  };

  const handleResetPasswordSubmit = async (e) => {
    e.preventDefault();
    if (!resetCode.trim()) {
      setError("Please enter the verification code.");
      return;
    }
    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("Passwords do not match.");
      return;
    }

    setError("");
    setLoading(true);
    try {
      const res = await api.resetPassword(formData.email.trim(), resetCode.trim(), newPassword);
      setSuccessMsg(res.message || "Password successfully reset! Please sign in.");
      setAuthMode("login");
      setForgotStep(1);
      setResetCode("");
      setNewPassword("");
      setConfirmNewPassword("");
      setFormData((prev) => ({ ...prev, password: "" }));
    } catch (err) {
      setError(err.message || "Failed to reset password. Please check the reset code.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page-container">
      <div className="auth-card">
        <div className="auth-header" style={{ textAlign: "center", marginBottom: "22px" }}>
          <div style={{ display: "flex", justifyContent: "center", marginBottom: "10px" }}>
            <FinMateLogo variant="stacked" size={58} theme="light" subtitle="Smart Finance. Better Living." />
          </div>
          <p className="auth-subtitle" style={{ marginTop: "6px" }}>
            {inviteDetails
              ? `You are invited to join "${inviteDetails.group_name}"`
              : authMode === "guest_restore"
              ? "Restore Guest Access to Your Groups"
              : authMode === "register"
              ? "Create your personal & group finance workspace"
              : authMode === "forgot"
              ? "Account Recovery & Password Reset"
              : "Sign in to manage balances, budgets & shared groups"}
          </p>
        </div>

        {sessionExpired && authMode === "guest_restore" && (
          <div
            style={{
              background: "#FFFBEB",
              border: "1px solid #FDE68A",
              color: "#92400E",
              borderRadius: "10px",
              padding: "10px 12px",
              marginBottom: "14px",
              fontSize: "0.84rem",
              display: "flex",
              alignItems: "flex-start",
              gap: "8px",
            }}
          >
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
            <span>
              Your guest session expired. Enter your Recovery Code below or open a fresh WhatsApp link from your group admin.
            </span>
          </div>
        )}

        {inviteDetails && (
          <div
            style={{
              background: "#EEF2FF",
              border: "1px solid #C7D2FE",
              borderRadius: "12px",
              padding: "12px 14px",
              marginBottom: "16px",
              display: "flex",
              alignItems: "center",
              gap: "10px",
              fontSize: "0.86rem",
              color: "#172554",
            }}
          >
            <Users size={20} color="#4F46E5" style={{ flexShrink: 0 }} />
            <div>
              <strong>{inviteDetails.invited_by_name}</strong> invited you to join <strong>{inviteDetails.group_name}</strong>.
            </div>
          </div>
        )}

        {error && (
          <div className="auth-alert error">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div
            className="auth-alert"
            style={{
              background: "#F0FDF4",
              color: "#166534",
              border: "1px solid #BBF7D0",
              padding: "10px 14px",
              borderRadius: "10px",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              marginBottom: "14px",
              fontSize: "0.86rem"
            }}
          >
            <CheckCircle2 size={16} />
            <span>{successMsg}</span>
          </div>
        )}

        {/* GUEST ACCESS / RESTORE FORM */}
        {authMode === "guest_restore" ? (
          <div>
            <div
              style={{
                background: "#F8FAFC",
                border: "1px solid #E2E8F0",
                borderRadius: "12px",
                padding: "12px 14px",
                marginBottom: "16px",
                fontSize: "0.83rem",
                color: "#475569",
                lineHeight: 1.5,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 700, color: "#0F172A", marginBottom: "4px" }}>
                <ShieldCheck size={15} color="#0D9488" />
                <span>How Guest Access Works</span>
              </div>
              Invited friends enter directly via their WhatsApp link without registering. If your browser session expired, enter your saved Recovery Code below.
            </div>

            <form onSubmit={handleGuestRestore} className="auth-form">
              <div className="form-group">
                <label>Guest Recovery Code</label>
                <div className="input-with-icon">
                  <KeyRound size={18} className="input-icon" />
                  <input
                    type="text"
                    required
                    placeholder="e.g. CHHO-A1B2C3"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Phone Number (If provided on invite)</label>
                <div className="input-with-icon">
                  <Phone size={18} className="input-icon" />
                  <input
                    type="tel"
                    placeholder="Optional verification phone"
                    value={recoveryPhone}
                    onChange={(e) => setRecoveryPhone(e.target.value)}
                  />
                </div>
              </div>

              <button type="submit" className="primary-button auth-submit-btn" disabled={loading}>
                {loading ? "Restoring..." : "Restore Guest Access"}
                <ArrowRight size={17} />
              </button>
            </form>

            <div style={{ textAlign: "center", marginTop: "16px" }}>
              <button
                type="button"
                className="auth-switch-btn"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                onClick={() => {
                  setAuthMode("login");
                  setError("");
                  setSuccessMsg("");
                }}
              >
                <ArrowLeft size={15} /> Back to Sign In
              </button>
            </div>
          </div>
        ) : authMode === "forgot" ? (
          /* FORGOT PASSWORD FORM */
          <div>
            {forgotStep === 1 ? (
              <form onSubmit={handleRequestResetCode} className="auth-form">
                <p style={{ fontSize: "0.86rem", color: "#64748B", marginBottom: "14px" }}>
                  Enter your registered email address to generate a verification code.
                </p>
                <div className="form-group">
                  <label>Email Address</label>
                  <div className="input-with-icon">
                    <Mail size={18} className="input-icon" />
                    <input
                      type="email"
                      required
                      placeholder="you@example.com"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    />
                  </div>
                </div>

                <button type="submit" className="primary-button auth-submit-btn" disabled={loading}>
                  {loading ? "Generating code..." : "Send Verification Code"}
                  <ArrowRight size={17} />
                </button>
              </form>
            ) : (
              <form onSubmit={handleResetPasswordSubmit} className="auth-form">
                {resetHint && (
                  <div style={{ background: "#EFF6FF", border: "1px solid #BFDBFE", padding: "10px 12px", borderRadius: "10px", color: "#1E40AF", fontSize: "0.85rem", marginBottom: "12px" }}>
                    Verification code: <strong>{resetHint}</strong>
                  </div>
                )}

                <div className="form-group">
                  <label>Verification Code</label>
                  <div className="input-with-icon">
                    <KeyRound size={18} className="input-icon" />
                    <input
                      type="text"
                      required
                      placeholder="e.g. 018B6A"
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>New Password (min 6 characters)</label>
                  <div className="input-with-icon">
                    <Lock size={18} className="input-icon" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      placeholder="Enter new password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="toggle-password"
                      onClick={() => setShowPassword(!showPassword)}
                      tabIndex={-1}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label>Confirm New Password</label>
                  <div className="input-with-icon">
                    <Lock size={18} className="input-icon" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      placeholder="Confirm new password"
                      value={confirmNewPassword}
                      onChange={(e) => setConfirmNewPassword(e.target.value)}
                    />
                  </div>
                </div>

                <button type="submit" className="primary-button auth-submit-btn" disabled={loading}>
                  {loading ? "Resetting..." : "Save New Password"}
                  <CheckCircle2 size={17} />
                </button>
              </form>
            )}

            <div style={{ textAlign: "center", marginTop: "16px" }}>
              <button
                type="button"
                className="auth-switch-btn"
                style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
                onClick={() => {
                  setAuthMode("login");
                  setError("");
                  setSuccessMsg("");
                }}
              >
                <ArrowLeft size={15} /> Back to Sign In
              </button>
            </div>
          </div>
        ) : (
          /* LOGIN & REGISTRATION FORMS */
          <form onSubmit={handleSubmit} className="auth-form">
            {authMode === "register" && (
              <>
                <div className="form-group">
                  <label>Full Name</label>
                  <div className="input-with-icon">
                    <User size={18} className="input-icon" />
                    <input
                      type="text"
                      required
                      placeholder="e.g. Kritika Uniyal"
                      value={formData.fullName}
                      onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>Phone Number (Optional)</label>
                  <div className="input-with-icon">
                    <Phone size={18} className="input-icon" />
                    <input
                      type="tel"
                      placeholder="e.g. +91 9876543210"
                      value={formData.phone}
                      onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="form-group">
              <label>Email Address</label>
              <div className="input-with-icon">
                <Mail size={18} className="input-icon" />
                <input
                  type="email"
                  required
                  placeholder="you@example.com"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>
            </div>

            <div className="form-group">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label style={{ margin: 0 }}>Password</label>
                {authMode === "login" && (
                  <button
                    type="button"
                    style={{
                      background: "none",
                      border: "none",
                      color: "#4F46E5",
                      fontSize: "0.82rem",
                      fontWeight: "600",
                      cursor: "pointer",
                      padding: 0
                    }}
                    onClick={() => {
                      setAuthMode("forgot");
                      setForgotStep(1);
                      setError("");
                      setSuccessMsg("");
                    }}
                  >
                    Forgot Password?
                  </button>
                )}
              </div>
              <div className="input-with-icon" style={{ marginTop: "6px" }}>
                <Lock size={18} className="input-icon" />
                <input
                  type={showPassword ? "text" : "password"}
                  required
                  placeholder="Enter password"
                  value={formData.password}
                  onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                />
                <button
                  type="button"
                  className="toggle-password"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            {authMode === "register" && (
              <div className="form-group">
                <label>Confirm Password</label>
                <div className="input-with-icon">
                  <Lock size={18} className="input-icon" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    placeholder="Confirm password"
                    value={formData.confirmPassword}
                    onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              className="primary-button auth-submit-btn"
              disabled={loading}
            >
              {loading
                ? "Authenticating..."
                : authMode === "register"
                ? (inviteDetails ? `Join ${inviteDetails.group_name}` : "Create Account")
                : "Sign In"}
              <ArrowRight size={17} />
            </button>
          </form>
        )}

        {authMode !== "forgot" && authMode !== "guest_restore" && (
          <>
            <div className="auth-divider">
              <span>OR</span>
            </div>

            <div className="auth-footer" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {authMode === "register" ? (
                <p>
                  Already have an account?{" "}
                  <button
                    type="button"
                    className="auth-switch-btn"
                    onClick={() => {
                      setAuthMode("login");
                      setError("");
                      setSuccessMsg("");
                    }}
                  >
                    Sign In
                  </button>
                </p>
              ) : (
                <p>
                  New to FinMate?{" "}
                  <button
                    type="button"
                    className="auth-switch-btn"
                    onClick={() => {
                      setAuthMode("register");
                      setError("");
                      setSuccessMsg("");
                    }}
                  >
                    Create Account
                  </button>
                </p>
              )}

              <p style={{ fontSize: "0.82rem", color: "#64748B" }}>
                Invited as a guest?{" "}
                <button
                  type="button"
                  className="auth-switch-btn"
                  style={{ color: "#0D9488" }}
                  onClick={() => {
                    setAuthMode("guest_restore");
                    setError("");
                    setSuccessMsg("");
                  }}
                >
                  Restore Guest Session
                </button>
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
