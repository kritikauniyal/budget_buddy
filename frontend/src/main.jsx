import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/plus-jakarta-sans";
import "./styles/index.css";
import "./styles/modals.css";
import { App as CapApp } from "@capacitor/app";
import { SplashScreen } from "@capacitor/splash-screen";
import { isCapacitorNative } from "./lib/appConfig";
import { applyTheme } from "./lib/hooks";
import App from "./App.jsx";

const savedTheme = localStorage.getItem("budget_buddy_theme") === "dark" ? "dark" : "light";
applyTheme(savedTheme);

if (isCapacitorNative()) {
  void CapApp.addListener("backButton", ({ canGoBack }) => {
    const openDialog = document.querySelector("dialog[open]");
    if (openDialog) {
      const closeBtn = openDialog.querySelector('button[aria-label="Close"]');
      if (closeBtn instanceof HTMLElement) {
        closeBtn.click();
        return;
      }
    }
    if (canGoBack || (window.location.hash && window.location.hash !== "#/home")) {
      window.history.back();
    } else {
      void CapApp.exitApp();
    }
  });

  void CapApp.addListener("appUrlOpen", ({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.hash) {
        window.location.hash = parsed.hash;
      } else if (parsed.pathname && parsed.pathname !== "/") {
        window.location.hash = `#${parsed.pathname}${parsed.search || ""}`;
      }
    } catch {
      // Ignore malformed external URLs
    }
  });
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if (isCapacitorNative()) {
  requestAnimationFrame(() => {
    void SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {});
  });
}
