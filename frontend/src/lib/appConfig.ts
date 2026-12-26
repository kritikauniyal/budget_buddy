import { Capacitor } from '@capacitor/core';

/**
 * Default live backend URL for native Android/iOS builds.
 * Override at build time with VITE_API_BASE_URL (or at runtime when migrating domains)
 * without touching application code.
 */
export const DEFAULT_PRODUCTION_URL = 'https://budget-buddy-6b2y.onrender.com';

const SERVER_OVERRIDE_KEY = 'finmate_server_url';

function cleanUrl(raw?: string | null): string {
  return (raw || '').trim().replace(/\/+$/, '');
}

export function isCapacitorNative(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return true;
  } catch {
    // Fallback below for non-Capacitor browser contexts
  }
  if (typeof window === 'undefined') return false;
  return (
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'ionic:'
  );
}

export function getApiBaseUrl(): string {
  const envUrl = cleanUrl(import.meta.env.VITE_API_BASE_URL as string | undefined);
  if (envUrl) return envUrl;

  if (isCapacitorNative()) {
    try {
      const override = cleanUrl(localStorage.getItem(SERVER_OVERRIDE_KEY));
      if (override) return override;
    } catch {
      // Ignore storage access errors
    }
    return DEFAULT_PRODUCTION_URL;
  }

  // On web hosting (Render / future custom domain / Vite dev proxy), use same-origin relative '/api/*'
  return '';
}

export function getPublicAppUrl(): string {
  const envPublic = cleanUrl(import.meta.env.VITE_PUBLIC_APP_URL as string | undefined);
  if (envPublic) return envPublic;

  const apiBase = getApiBaseUrl();
  if (apiBase) return apiBase;

  if (typeof window !== 'undefined' && !isCapacitorNative()) {
    return cleanUrl(window.location.origin);
  }
  return DEFAULT_PRODUCTION_URL;
}
