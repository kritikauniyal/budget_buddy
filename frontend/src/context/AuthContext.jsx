import React, { createContext, useContext, useState, useEffect } from "react";
import api from "../services/api";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem("budget_buddy_token"));
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);

  // Validate session on startup (supports BOTH Bearer JWT and HTTP-only Guest Session Cookie)
  useEffect(() => {
    let active = true;
    async function verifySession() {
      try {
        const currentUser = await api.getMe();
        if (active) {
          localStorage.setItem("budget_buddy_user", JSON.stringify(currentUser));
          setUser(currentUser);
          setSessionExpired(false);
        }
      } catch (err) {
        if (!active) return;
        const msg = (err?.message || "").toLowerCase();
        const isNet =
          Boolean(err?.isNetwork) ||
          (typeof navigator !== "undefined" && navigator.onLine === false) ||
          msg.includes("unable to connect") ||
          msg.includes("backend server is not running") ||
          msg.includes("failed to fetch");
        if (isNet) {
          try {
            const cachedRaw = localStorage.getItem("budget_buddy_user");
            if (cachedRaw) {
              setUser(JSON.parse(cachedRaw));
              setSessionExpired(false);
              return;
            }
          } catch {
            // Fall through to normal sign-out reset if cache is corrupt
          }
        }
        if (msg.includes("guest session expired")) {
          setSessionExpired(true);
        }
        if (token) {
          console.warn("Session expired or invalid, clearing token:", err);
          localStorage.removeItem("budget_buddy_token");
          setToken(null);
        }
        localStorage.removeItem("budget_buddy_user");
        setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    verifySession();
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    const handleSessionRevoked = () => {
      localStorage.removeItem("budget_buddy_token");
      localStorage.removeItem("budget_buddy_user");
      setToken(null);
      setUser(null);
    };
    window.addEventListener("finmate-session-revoked", handleSessionRevoked);
    return () => window.removeEventListener("finmate-session-revoked", handleSessionRevoked);
  }, []);

  const login = async (email, password) => {
    const data = await api.login({ email, password });
    localStorage.setItem("budget_buddy_token", data.access_token);
    localStorage.setItem("budget_buddy_user", JSON.stringify(data.user));
    setToken(data.access_token);
    setUser(data.user);
    setSessionExpired(false);
    return data;
  };

  const register = async (fullName, email, password, phone = null, invitationToken = null) => {
    const data = await api.register({
      full_name: fullName,
      email,
      password,
      ...(phone ? { phone } : {}),
      ...(invitationToken ? { invitation_token: invitationToken } : {}),
    });
    localStorage.setItem("budget_buddy_token", data.access_token);
    localStorage.setItem("budget_buddy_user", JSON.stringify(data.user));
    setToken(data.access_token);
    setUser(data.user);
    setSessionExpired(false);
    return data;
  };

  const googleLogin = async (idToken, invitationToken = null) => {
    const data = await api.googleLogin(idToken, invitationToken);
    localStorage.setItem("budget_buddy_token", data.access_token);
    localStorage.setItem("budget_buddy_user", JSON.stringify(data.user));
    setToken(data.access_token);
    setUser(data.user);
    setSessionExpired(false);
    return data;
  };

  const logout = async () => {
    try {
      await api.logout();
    } catch (e) {
      // Ignore network errors on logout
    }
    localStorage.removeItem("budget_buddy_token");
    localStorage.removeItem("budget_buddy_user");
    localStorage.removeItem("finmate_cached_data_v1");
    localStorage.removeItem("finmate_sync_outbox_v1");
    sessionStorage.removeItem("budget_buddy_guest_recovery_code");
    setToken(null);
    setUser(null);
    setSessionExpired(false);
  };

  const setAuthSession = (newToken, newUser) => {
    if (newToken) {
      localStorage.setItem("budget_buddy_token", newToken);
      setToken(newToken);
    } else {
      localStorage.removeItem("budget_buddy_token");
      setToken(null);
    }
    if (newUser) {
      localStorage.setItem("budget_buddy_user", JSON.stringify(newUser));
    } else {
      localStorage.removeItem("budget_buddy_user");
    }
    setUser(newUser);
    setSessionExpired(false);
  };

  // HTTP-only cookie-backed guest session (no JWT stored in localStorage)
  const setGuestSession = (guestUser, recoveryCode = null) => {
    localStorage.removeItem("budget_buddy_token");
    setToken(null);
    setUser(guestUser);
    setSessionExpired(false);
    if (recoveryCode) {
      sessionStorage.setItem("budget_buddy_guest_recovery_code", recoveryCode);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!user,
        loading,
        sessionExpired,
        login,
        register,
        googleLogin,
        logout,
        setUser,
        setAuthSession,
        setGuestSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
