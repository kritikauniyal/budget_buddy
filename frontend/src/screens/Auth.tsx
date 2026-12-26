import { Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FinmateApi, GoogleConfig } from '../api/client';
import api from '../services/api';
import { useTheme } from '../lib/hooks';
import { Button, ErrorText, MoreDetails, PasswordField, TextField } from '../ui';
import { Logo } from './Shell';

type Mode = 'signin' | 'signup' | 'reset' | 'guest';

const COPY: Record<Mode, [string, string, string]> = {
  signin: ['Welcome back', 'Sign in to see your money.', 'Sign in'],
  signup: ['Create your account', 'It takes less than a minute.', 'Create account'],
  reset: ['Forgot your password?', "We'll email you a code to set a new one.", 'Send code'],
  guest: ['Open your group', 'Use the code from your invite.', 'Open group'],
};

interface InviteDetails {
  group_name?: string;
  invited_by_name?: string;
  invitee_name?: string;
  invitee_email?: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: { client_id: string; callback: (resp: { credential?: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export function Auth({
  finmateApi,
  initialMode = 'signin',
  sessionExpired = false,
  onDone,
}: {
  finmateApi: FinmateApi;
  initialMode?: 'login' | 'register' | 'guest_restore' | Mode;
  sessionExpired?: boolean;
  onDone?: () => void;
}) {
  const mapInitialMode = (m?: string): Mode => {
    if (m === 'register' || m === 'signup') return 'signup';
    if (m === 'guest_restore' || m === 'guest') return 'guest';
    if (m === 'reset') return 'reset';
    return 'signin';
  };

  const [mode, setMode] = useState<Mode>(() => mapInitialMode(initialMode));
  const [theme] = useTheme();
  const isDark = theme === 'dark';

  const [inviteToken, setInviteToken] = useState('');
  const [inviteDetails, setInviteDetails] = useState<InviteDetails | null>(null);

  const [v, setV] = useState({
    name: '',
    email: '',
    phone: '',
    referralCode: '',
    password: '',
    code: '',
    resetCode: '',
    newPassword: '',
  });
  const [utmMeta, setUtmMeta] = useState<{ utmSource?: string; utmMedium?: string; utmCampaign?: string }>(() => {
    try {
      const saved = sessionStorage.getItem('finmate_utm_meta');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [resetStep, setResetStep] = useState<1 | 2>(1);
  const [resetHint, setResetHint] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const [googleConfig, setGoogleConfig] = useState<GoogleConfig>({ enabled: false, client_id: null });
  const [googleNotice, setGoogleNotice] = useState(false);
  const googleBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMode(mapInitialMode(initialMode));
  }, [initialMode]);

  useEffect(() => {
    finmateApi
      .getGoogleConfig()
      .then((cfg) => {
        if (cfg) setGoogleConfig(cfg);
      })
      .catch(() => {});
  }, [finmateApi]);

  useEffect(() => {
    const match = window.location.pathname.match(/\/invite\/([a-zA-Z0-9_-]+)/);
    const params = new URLSearchParams(window.location.search);
    const utmSource = params.get('utm_source') || undefined;
    const utmMedium = params.get('utm_medium') || undefined;
    const utmCampaign = params.get('utm_campaign') || undefined;
    const ref = params.get('ref') || params.get('referral_code') || undefined;
    if (utmSource || utmMedium || utmCampaign) {
      const meta = { utmSource, utmMedium, utmCampaign };
      setUtmMeta(meta);
      try {
        sessionStorage.setItem('finmate_utm_meta', JSON.stringify(meta));
      } catch {
        /* ignore */
      }
    }
    if (ref) {
      setV((prev) => ({ ...prev, referralCode: prev.referralCode || ref }));
    }
    const token = (match && match[1]) || params.get('invite') || localStorage.getItem('budget_buddy_pending_invite');
    if (token) {
      setInviteToken(token);
      setMode('signup');
      api
        .inspectInvitation(token)
        .then((data: InviteDetails) => {
          setInviteDetails(data);
          setV((prev) => ({
            ...prev,
            email: data.invitee_email || prev.email,
            name: data.invitee_name || prev.name,
          }));
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!googleConfig.enabled || !googleConfig.client_id) return;
    if (mode !== 'signin' && mode !== 'signup') return;

    const initGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      try {
        window.google.accounts.id.initialize({
          client_id: googleConfig.client_id as string,
          callback: async (response) => {
            if (!response?.credential) {
              setErrors({ form: 'Google sign-in was cancelled or returned no credential.' });
              return;
            }
            setErrors({});
            setBusy(true);
            try {
              await finmateApi.signInWithGoogle(response.credential, inviteToken || undefined);
              onDone?.();
            } catch (err) {
              setErrors({ form: err instanceof Error ? err.message : 'Google authentication failed.' });
            } finally {
              setBusy(false);
            }
          },
        });
        googleBtnRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          theme: isDark ? 'filled_black' : 'outline',
          size: 'large',
          width: googleBtnRef.current.offsetWidth || 320,
          text: mode === 'signup' ? 'signup_with' : 'continue_with',
          shape: 'rectangular',
        });
      } catch (err) {
        console.warn('Google Sign-In initialization failed:', err);
      }
    };

    if (window.google?.accounts?.id) {
      initGoogleButton();
      return;
    }

    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', initGoogleButton);
      return () => existing.removeEventListener('load', initGoogleButton);
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGoogleButton;
    script.onerror = () => setErrors({ form: 'Could not load Google Sign-In script.' });
    document.head.appendChild(script);
  }, [googleConfig, mode, isDark, inviteToken, finmateApi, onDone]);

  const setField = (k: keyof typeof v) => (e: { target: { value: string } }) => {
    setV((prev) => ({ ...prev, [k]: e.target.value }));
    setErrors({});
  };

  const swap = (next: Mode) => {
    setMode(next);
    setErrors({});
    setStatusMsg('');
    setGoogleNotice(false);
    if (next === 'reset') {
      setResetStep(1);
      setResetHint('');
    }
  };

  const [title, note, baseCta] = COPY[mode];
  const cta = mode === 'reset' && resetStep === 2 ? 'Set new password' : baseCta;

  const submit = async () => {
    const x: Record<string, string> = {};
    if (mode === 'signup') {
      if (!v.name.trim()) x.name = 'Enter your name.';
      if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) x.email = 'Enter an email like name@example.com.';
      if (v.password.length < 8) x.password = 'Use at least 8 characters.';
    } else if (mode === 'signin') {
      if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) x.email = 'Enter an email like name@example.com.';
      if (!v.password) x.password = 'Enter your password.';
    } else if (mode === 'reset') {
      if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) x.email = 'Enter an email like name@example.com.';
      if (resetStep === 2) {
        if (!v.resetCode.trim()) x.resetCode = 'Enter the verification code.';
        if (v.newPassword.length < 8) x.newPassword = 'Use at least 8 characters.';
      }
    } else if (mode === 'guest') {
      if (!v.code.trim()) x.code = 'Enter the code from your invite.';
    }

    setErrors(x);
    if (Object.keys(x).length > 0) return;

    setBusy(true);
    setStatusMsg('');
    try {
      if (mode === 'signin') {
        await finmateApi.signIn(v.email, v.password, inviteToken || undefined);
        onDone?.();
      } else if (mode === 'signup') {
        await finmateApi.signUp({
          name: v.name,
          email: v.email,
          password: v.password,
          phone: v.phone || undefined,
          inviteToken: inviteToken || undefined,
          utmSource: utmMeta.utmSource,
          utmMedium: utmMeta.utmMedium,
          utmCampaign: utmMeta.utmCampaign,
          referralCode: v.referralCode.trim() || undefined,
        });
        onDone?.();
      } else if (mode === 'reset') {
        if (resetStep === 1) {
          const res = await finmateApi.sendResetCode(v.email);
          setStatusMsg(res.message || 'Code sent. Check your email.');
          if (res.reset_code) {
            setResetHint(res.reset_code);
            setV((prev) => ({ ...prev, resetCode: res.reset_code || '' }));
          }
          setResetStep(2);
        } else {
          const res = await finmateApi.resetPassword(v.email, v.resetCode, v.newPassword);
          setStatusMsg(res.message || 'Password updated. Sign in with your new password.');
          setMode('signin');
          setResetStep(1);
          setV((prev) => ({ ...prev, password: '', resetCode: '', newPassword: '' }));
        }
      } else if (mode === 'guest') {
        await finmateApi.restoreGuest(v.code, v.phone || undefined);
        onDone?.();
      }
    } catch (err) {
      setErrors({
        form:
          err instanceof Error
            ? err.message
            : mode === 'signin'
              ? "That didn't work. Check your email and password."
              : "That didn't work. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-[max(2.5rem,env(safe-area-inset-top))]">
      <Logo size={56} />

      {sessionExpired && (
        <div role="status" className="rounded-lg bg-warn-soft px-4 py-3 text-label font-semibold text-warn">
          Your session expired. Sign in or open your group below.
        </div>
      )}

      {inviteDetails && (
        <div className="flex items-start gap-3 rounded-lg bg-accent-soft px-4 py-3 text-label text-ink">
          <Users size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden />
          <div>
            <strong>{inviteDetails.invited_by_name || 'A friend'}</strong> invited you to join{' '}
            <strong>{inviteDetails.group_name || 'a FinMate group'}</strong>.
          </div>
        </div>
      )}

      <div>
        <h1 className="text-[1.875rem] font-extrabold leading-tight tracking-tight">{title}</h1>
        <p className="mt-2 text-body text-muted">{note}</p>
      </div>

      <form
        key={`${mode}-${resetStep}`}
        noValidate
        className="fm-enter flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {mode === 'signup' && (
          <TextField label="Name" autoComplete="name" value={v.name} error={errors.name} onChange={setField('name')} />
        )}

        {mode !== 'guest' && (
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            disabled={mode === 'reset' && resetStep === 2}
            value={v.email}
            error={errors.email}
            onChange={setField('email')}
          />
        )}

        {mode === 'guest' && (
          <>
            <TextField
              label="Code"
              autoCapitalize="characters"
              placeholder="CHHO-A1B2C3"
              value={v.code}
              error={errors.code}
              onChange={setField('code')}
            />
            <MoreDetails summary="Phone number (optional)">
              <TextField
                label="Phone"
                type="tel"
                autoComplete="tel"
                placeholder="If linked to your invite"
                value={v.phone}
                error={errors.phone}
                onChange={setField('phone')}
              />
            </MoreDetails>
          </>
        )}

        {mode === 'signin' && (
          <PasswordField
            label="Password"
            autoComplete="current-password"
            value={v.password}
            error={errors.password}
            onChange={setField('password')}
          />
        )}

        {mode === 'signup' && (
          <>
            <PasswordField
              label="Password"
              autoComplete="new-password"
              hint="At least 8 characters"
              value={v.password}
              error={errors.password}
              onChange={setField('password')}
            />
            <MoreDetails summary="Phone & referral code (optional)">
              <TextField
                label="Phone"
                type="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                value={v.phone}
                error={errors.phone}
                onChange={setField('phone')}
              />
              <TextField
                label="Referral code"
                autoCapitalize="characters"
                placeholder="Optional friend or campus code"
                value={v.referralCode}
                onChange={setField('referralCode')}
              />
            </MoreDetails>
          </>
        )}

        {mode === 'reset' && resetStep === 2 && (
          <>
            <TextField
              label="Code"
              autoCapitalize="characters"
              placeholder="Enter reset code"
              hint={resetHint ? `Code: ${resetHint}` : undefined}
              value={v.resetCode}
              error={errors.resetCode}
              onChange={setField('resetCode')}
            />
            <PasswordField
              label="New password"
              autoComplete="new-password"
              hint="At least 8 characters"
              value={v.newPassword}
              error={errors.newPassword}
              onChange={setField('newPassword')}
            />
          </>
        )}

        {mode === 'signin' && (
          <Button variant="link" size="md" className="-my-2 self-end" onClick={() => swap('reset')}>
            Forgot password?
          </Button>
        )}

        {statusMsg && (
          <p role="status" className="rounded-lg bg-good-soft px-4 py-3 text-body font-semibold text-good">
            {statusMsg}
          </p>
        )}
        <ErrorText>{errors.form}</ErrorText>

        <Button type="submit" full loading={busy}>
          {busy ? 'One moment' : cta}
        </Button>

        {(mode === 'signin' || mode === 'signup') && (
          <>
            {googleConfig.enabled ? (
              <div ref={googleBtnRef} className="flex min-h-11 justify-center" />
            ) : (
              <Button variant="secondary" full onClick={() => setGoogleNotice(true)}>
                Continue with Google
              </Button>
            )}
            {googleNotice && (
              <p role="status" className="rounded-lg bg-sunk px-3.5 py-2.5 text-label text-muted">
                Google Sign-In requires <code>GOOGLE_CLIENT_ID</code> to be set on the backend.
              </p>
            )}
          </>
        )}
      </form>

      <div className="flex flex-col items-center text-body text-muted">
        {mode === 'signin' ? (
          <>
            <p>
              New here?
              <Button variant="link" size="md" onClick={() => swap('signup')}>
                Create account
              </Button>
            </p>
            <p>
              Joined by a link?
              <Button variant="link" size="md" onClick={() => swap('guest')}>
                Open your group
              </Button>
            </p>
          </>
        ) : (
          <Button variant="link" size="md" onClick={() => swap('signin')}>
            Back to sign in
          </Button>
        )}
      </div>
    </main>
  );
}
