import type { CapacitorConfig } from '@capacitor/cli';

const targetServerUrl = (
  process.env.VITE_API_BASE_URL ||
  process.env.FINMATE_APP_URL ||
  'https://budget-buddy-6b2y.onrender.com'
).replace(/\/+$/, '');

let targetHost = 'budget-buddy-6b2y.onrender.com';
try {
  targetHost = new URL(targetServerUrl).hostname;
} catch {
  // Keep default host when env is empty/relative
}

const config: CapacitorConfig = {
  appId: 'com.finmate.app',
  appName: 'FinMate',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    iosScheme: 'capacitor',
    allowNavigation: Array.from(new Set([targetHost, '*.onrender.com'])),
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      launchShowDuration: 1500,
      launchFadeOutDuration: 250,
      backgroundColor: '#172554',
      androidScaleType: 'CENTER_CROP',
      splashFullScreen: false,
      splashImmersive: false,
      showSpinner: false,
    },
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#172554',
      overlaysWebView: false,
    },
  },
};

export default config;
