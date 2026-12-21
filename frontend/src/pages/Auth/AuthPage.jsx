import React, { useState, useEffect, useRef } from "react";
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
  ShieldCheck,
  Receipt,
  BarChart3,
  Sun,
  Moon
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";
import FinMateLogo from "../../components/common/FinMateLogo";

function GoogleIconSvg() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export default function AuthPage({ initialMode = "login", sessionExpired = false }) {
  const { login, register, googleLogin, setGuestSession } = useAuth();
  const [authMode, setAuthMode] = useState(initialMode || "login");
  const [showPassword, setShowPassword] = useState(false);
  const [isDark, setIsDark] = useState(() => localStorage.getItem("budget_buddy_theme") === "dark");

  const [inviteToken, setInviteToken] = useState("");
  const [inviteDetails, setInviteDetails] = useState(null);

  const [rememberMe, setRememberMe] = useState(() => Boolean(localStorage.getItem("finmate_remember_email")));
  const [acceptedTerms, setAcceptedTerms] = useState(true);

  const [formData, setFormData] = useState({
    fullName: "",
    email: localStorage.getItem("finmate_remember_email") || "",
    phone: "",
    password: "",
    confirmPassword: "",
  });

  // Google OAuth state
  const [googleConfig, setGoogleConfig] = useState({ enabled: false, client_id: null });
  const [googleSetupNotice, setGoogleSetupNotice] = useState(false);
  const googleBtnRef = useRef(null);

  // Guest Restore state
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryPhone, setRecoveryPhone] = useState("");

  // Forgot Password state
  const [forgotStep, setForgotStep] = useState(1);
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [resetHint, setResetHint] = useState("");

  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isDark) document.body.classList.add("dark-mode");
    else document.body.classList.remove("dark-mode");
  }, [isDark]);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    localStorage.setItem("budget_buddy_theme", next ? "dark" : "light");
  };

  useEffect(() => {
    if (initialMode) setAuthMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    api.getGoogleConfig()
      .then((cfg) => {
        if (cfg) setGoogleConfig(cfg);
      })
      .catch(() => {});
  }, []);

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
          if (data.invitee_email) setFormData((prev) => ({ ...prev, email: data.invitee_email }));
          if (data.invitee_name) setFormData((prev) => ({ ...prev, fullName: data.invitee_name }));
          if (data.invitee_phone) setFormData((prev) => ({ ...prev, phone: data.invitee_phone }));
        })
        .catch(() => {});
    }
  }, []);

  // Load Google Identity Services SDK when GOOGLE_CLIENT_ID is configured
  useEffect(() => {
    if (!googleConfig.enabled || !googleConfig.client_id) return;
    if (authMode !== "login" && authMode !== "register") return;

    const initGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      try {
        window.google.accounts.id.initialize({
          client_id: googleConfig.client_id,
          callback: async (response) => {
            if (!response?.credential) {
              setError("Google sign-in was cancelled or returned no credential.");
              return;
            }
            setError("");
            setLoading(true);
            try {
              await googleLogin(response.credential, inviteToken || null);
            } catch (err) {
              setError(err.message || "Google authentication failed. Please try again.");
            } finally {
              setLoading(false);
            }
          },
        });
        googleBtnRef.current.innerHTML = "";
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: isDark ? "filled_black" : "outline",
          size: "large",
          width: googleBtnRef.current.offsetWidth || 320,
          text: authMode === "register" ? "signup_with" : "continue_with",
          shape: "rectangular",
        });
      } catch (err) {
        console.warn("Google Identity Services init failed:", err);
      }
    };

    if (window.google?.accounts?.id) {
      initGoogleButton();
      return;
    }

    const existingScript = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existingScript) {
      existingScript.addEventListener("load", initGoogleButton);
      return () => existingScript.removeEventListener("load", initGoogleButton);
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = initGoogleButton;
    script.onerror = () => setError("Could not reach Google Sign-In service. Check your internet connection.");
    document.head.appendChild(script);
  }, [googleConfig, authMode, isDark, inviteToken, googleLogin]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccessMsg("");
    setGoogleSetupNotice(false);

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
      if (!acceptedTerms) {
        setError("Please accept the Terms & Privacy Policy to create an account.");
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
        if (rememberMe && formData.email.trim()) {
          localStorage.setItem("finmate_remember_email", formData.email.trim());
        } else {
          localStorage.removeItem("finmate_remember_email");
        }
        await login(formData.email, formData.password);
        if (inviteToken) {
          try {
            await api.acceptInvitation(inviteToken);
          } catch (err) {
            console.warn("Could not auto-accept invite on login:", err);
          }
        }
      }
    } catch (err) {
      setError(err.message || "Authentication failed. Please verify your credentials.");
    } finally {
      setLoading(false);
    }
  };

  const handleFallbackGoogleClick = () => {
    setError("");
    setGoogleSetupNotice(true);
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
    <div className="auth-split-shell">
      {/* LEFT SECTION: DESKTOP FINTECH PROMO & BRANDING BANNER */}
      <aside className="auth-promo-panel" aria-label="FinMate Overview">
        <div className="auth-promo-bg-shapes" aria-hidden="true">
          <svg viewBox="0 0 600 600" fill="none" className="auth-bg-svg">
            <circle cx="490" cy="110" r="190" fill="url(#tealGlow)" opacity="0.22" />
            <circle cx="110" cy="500" r="220" fill="url(#indigoGlow)" opacity="0.22" />
            <path
              d="M-20 420 C 120 330, 260 470, 410 350 C 500 280, 560 310, 640 240"
              stroke="rgba(13, 148, 136, 0.35)"
              strokeWidth="2"
            />
            <path
              d="M-20 460 C 140 370, 280 510, 430 390 C 520 320, 580 350, 640 280"
              stroke="rgba(79, 70, 229, 0.25)"
              strokeWidth="1.5"
            />
            <defs>
              <radialGradient id="tealGlow" cx="0.5" cy="0.5" r="0.5">
                <stop offset="0%" stopColor="#0D9488" />
                <stop offset="100%" stopColor="#0D9488" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="indigoGlow" cx="0.5" cy="0.5" r="0.5">
                <stop offset="0%" stopColor="#4F46E5" />
                <stop offset="100%" stopColor="#4F46E5" stopOpacity="0" />
              </radialGradient>
            </defs>
          </svg>
        </div>

        <div className="auth-promo-inner">
          <FinMateLogo variant="full" size={42} theme="dark" subtitle="Smart Finance. Better Living." />

          <div className="auth-promo-copy">
            <h1>Take control of your money.</h1>
            <p>
              Manage your expenses, track your savings and share group expenses with friends — all in one place.
            </p>
          </div>

          <div className="auth-feature-list">
            <div className="auth-feature-card">
              <div className="auth-feature-icon teal">
                <Receipt size={19} />
              </div>
              <div>
                <strong>Smart Expense Tracking</strong>
                <span>Log income and expenses in seconds with receipts and categories.</span>
              </div>
            </div>

            <div className="auth-feature-card">
              <div className="auth-feature-icon indigo">
                <Users size={19} />
              </div>
              <div>
                <strong>Group Expense Sharing</strong>
                <span>Split bills equally, by percentage, or exact shares with live Group Inbox.</span>
              </div>
            </div>

            <div className="auth-feature-card">
              <div className="auth-feature-icon slate">
                <BarChart3 size={19} />
              </div>
              <div>
                <strong>Financial Reports and Insights</strong>
                <span>Real-time monthly cash flow analytics, budgets, and PDF/CSV exports.</span>
              </div>
            </div>
          </div>

          {/* Geometric CSS Fintech Balance Strip */}
          <div className="auth-promo-preview-strip" aria-hidden="true">
            <div className="preview-metric">
              <span>PERSONAL + GROUP</span>
              <strong>Real-Time Sync</strong>
            </div>
            <div className="preview-divider" />
            <div className="preview-metric">
              <span>SECURITY</span>
              <strong>Encrypted &amp; Private</strong>
            </div>
          </div>
        </div>
      </aside>

      {/* RIGHT SECTION: AUTHENTICATION FORM */}
      <main className="auth-form-panel">
        <div className="auth-top-utility">
          <div className="auth-mobile-logo">
            <FinMateLogo variant="full" size={34} theme={isDark ? "dark" : "light"} subtitle="Smart Finance. Better Living." />
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={toggleTheme}
            title={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
            aria-label={isDark ? "Switch to Light Mode" : "Switch to Dark Mode"}
          >
            {isDark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>

        {/* Compact Mobile Promo Strip */}
        <div className="auth-mobile-banner">
          <strong>Take control of your money.</strong>
          <span>Track spending, manage budgets &amp; split bills with friends.</span>
        </div>

        <div className="auth-card auth-card-clean">
          <div className="auth-card-heading">
            <h2>
              {authMode === "register"
                ? "Create your account"
                : authMode === "forgot"
                ? "Reset Password"
                : authMode === "guest_restore"
                ? "Restore Guest Access"
                : "Welcome Back"}
            </h2>
            <p className="auth-subtitle" style={{ margin: "4px 0 0" }}>
              {inviteDetails
                ? `You are invited to join "${inviteDetails.group_name}"`
                : authMode === "guest_restore"
                ? "Re-open your invited group workspace using your recovery code."
                : authMode === "register"
                ? "Start managing personal finances and shared group expenses."
                : authMode === "forgot"
                ? "Recover access to your FinMate account securely."
                : "Sign in to view your balances, budgets, and shared groups."}
            </p>
          </div>

          {sessionExpired && authMode === "guest_restore" && (
            <div className="auth-notice warning">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
              <span>
                Your guest session expired. Enter your Recovery Code below or open a fresh WhatsApp link from your group admin.
              </span>
            </div>
          )}

          {inviteDetails && (
            <div className="auth-notice indigo">
              <Users size={18} style={{ flexShrink: 0 }} />
              <div>
                <strong>{inviteDetails.invited_by_name}</strong> invited you to join <strong>{inviteDetails.group_name}</strong>.
              </div>
            </div>
          )}

          {error && (
            <div className="auth-alert error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="auth-notice success">
              <CheckCircle2 size={16} />
              <span>{successMsg}</span>
            </div>
          )}

          {googleSetupNotice && (
            <div className="auth-notice warning">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: "2px" }} />
              <div>
                <strong>Google Sign-In configuration required</strong>
                <div style={{ marginTop: "3px", fontSize: "0.78rem" }}>
                  Set <code>GOOGLE_CLIENT_ID</code> in your backend environment variables using an OAuth 2.0 Web Client ID from Google Cloud Console (authorized origin: <code>{window.location.origin}</code>).
                </div>
              </div>
            </div>
          )}

          {authMode === "guest_restore" ? (
            <div>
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
                  <label>Phone Number (Optional)</label>
                  <div className="input-with-icon">
                    <Phone size={18} className="input-icon" />
                    <input
                      type="tel"
                      placeholder="Verification phone if provided"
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
                  onClick={() => { setAuthMode("login"); setError(""); setSuccessMsg(""); }}
                >
                  <ArrowLeft size={15} /> Back to Sign In
                </button>
              </div>
            </div>
          ) : authMode === "forgot" ? (
            <div>
              {forgotStep === 1 ? (
                <form onSubmit={handleRequestResetCode} className="auth-form">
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
                    <div className="auth-notice indigo">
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
                  onClick={() => { setAuthMode("login"); setError(""); setSuccessMsg(""); }}
                >
                  <ArrowLeft size={15} /> Back to Sign In
                </button>
              </div>
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="auth-form">
                {authMode === "register" && (
                  <div className="responsive-grid-2">
                    <div className="form-group">
                      <label>Full Name</label>
                      <div className="input-with-icon">
                        <User size={17} className="input-icon" />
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
                      <label>Phone (Optional)</label>
                      <div className="input-with-icon">
                        <Phone size={17} className="input-icon" />
                        <input
                          type="tel"
                          placeholder="+91 9876543210"
                          value={formData.phone}
                          onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <label>Email Address</label>
                  <div className="input-with-icon">
                    <Mail size={17} className="input-icon" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label>Password</label>
                  <div className="input-with-icon">
                    <Lock size={17} className="input-icon" />
                    <input
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete={authMode === "register" ? "new-password" : "current-password"}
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

                {authMode === "register" ? (
                  <>
                    <div className="form-group">
                      <label>Confirm Password</label>
                      <div className="input-with-icon">
                        <Lock size={17} className="input-icon" />
                        <input
                          type={showPassword ? "text" : "password"}
                          required
                          autoComplete="new-password"
                          placeholder="Confirm password"
                          value={formData.confirmPassword}
                          onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                        />
                      </div>
                    </div>

                    <label className="auth-checkbox-row">
                      <input
                        type="checkbox"
                        checked={acceptedTerms}
                        onChange={(e) => setAcceptedTerms(e.target.checked)}
                      />
                      <span>I agree to FinMate&apos;s Terms of Service &amp; Privacy Policy</span>
                    </label>
                  </>
                ) : (
                  <div className="auth-options-row">
                    <label className="auth-checkbox-row">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                      />
                      <span>Remember me</span>
                    </label>

                    <button
                      type="button"
                      className="auth-text-link"
                      onClick={() => {
                        setAuthMode("forgot");
                        setForgotStep(1);
                        setError("");
                        setSuccessMsg("");
                        setGoogleSetupNotice(false);
                      }}
                    >
                      Forgot Password?
                    </button>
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
                    ? inviteDetails
                      ? `Join ${inviteDetails.group_name}`
                      : "Create Account"
                    : "Sign In"}
                  <ArrowRight size={17} />
                </button>
              </form>

              <div className="auth-divider">
                <span>OR CONTINUE WITH</span>
              </div>

              {googleConfig.enabled && googleConfig.client_id ? (
                <div ref={googleBtnRef} className="google-gsi-slot" />
              ) : (
                <button
                  type="button"
                  className="google-auth-btn"
                  onClick={handleFallbackGoogleClick}
                  disabled={loading}
                >
                  <GoogleIconSvg />
                  <span>{authMode === "register" ? "Sign up with Google" : "Continue with Google"}</span>
                </button>
              )}

              <div className="auth-footer" style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "18px" }}>
                {authMode === "register" ? (
                  <p>
                    Already have an account?{" "}
                    <button
                      type="button"
                      className="auth-switch-btn"
                      onClick={() => { setAuthMode("login"); setError(""); setSuccessMsg(""); setGoogleSetupNotice(false); }}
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
                      onClick={() => { setAuthMode("register"); setError(""); setSuccessMsg(""); setGoogleSetupNotice(false); }}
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
                    onClick={() => { setAuthMode("guest_restore"); setError(""); setSuccessMsg(""); setGoogleSetupNotice(false); }}
                  >
                    Restore Guest Session
                  </button>
                </p>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
