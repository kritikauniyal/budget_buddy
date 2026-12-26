import { useState } from 'react';
import type { FinmateApi } from '../api/client';
import { Button, ErrorText, PasswordField, TextField } from '../ui';
import { Logo } from './Shell';

type Mode = 'signin' | 'signup' | 'reset' | 'guest';
const COPY: Record<Mode, [string, string, string]> = {
  signin: ['Welcome back', 'Sign in to see your money.', 'Sign in'], signup: ['Create your account', 'It takes less than a minute.', 'Create account'],
  reset: ['Forgot your password?', "We'll email you a code to set a new one.", 'Send code'], guest: ['Open your group', 'Use the code from your invite.', 'Open group'],
};

export function Auth({ api, onDone }: { api: FinmateApi; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('signin');
  const [v, setV] = useState({ name: '', email: '', password: '', code: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [title, note, cta] = COPY[mode];
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => { setV({ ...v, [k]: e.target.value }); setErrors({}); };
  const swap = (m: Mode) => { setMode(m); setErrors({}); setSent(false); };
  const attempt = async (work: () => Promise<void>, then: () => void) => { setBusy(true); try { await work(); then(); } catch { setErrors({ form: mode === 'signin' ? "That didn't work. Check your email and password." : "That didn't work. Please try again." }); } finally { setBusy(false); } };
  const submit = () => {
    const x: Record<string, string> = {};
    if (mode === 'signup' && !v.name.trim()) x.name = 'Enter your name.';
    if (mode !== 'guest' && !/^\S+@\S+\.\S+$/.test(v.email)) x.email = 'Enter an email like name@example.com.';
    if (mode === 'signin' && !v.password) x.password = 'Enter your password.';
    if (mode === 'signup' && v.password.length < 8) x.password = 'Use at least 8 characters.';
    if (mode === 'guest' && !v.code.trim()) x.code = 'Enter the code from your invite.';
    setErrors(x);
    if (Object.keys(x).length) return;
    void attempt(() => ({ signin: () => api.signIn(v.email, v.password), signup: () => api.signUp(v), reset: () => api.sendResetCode(v.email), guest: () => api.restoreGuest(v.code) })[mode](), mode === 'reset' ? () => setSent(true) : onDone);
  };
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-6 py-10">
      <Logo size={56} />
      <div><h1 className="text-[1.875rem] font-extrabold leading-tight tracking-tight">{title}</h1><p className="mt-2 text-body text-muted">{note}</p></div>
      <form key={mode} noValidate className="fm-enter flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {mode === 'signup' && <TextField label="Name" autoComplete="name" value={v.name} error={errors.name} onChange={set('name')} />}
        {mode !== 'guest' && <TextField label="Email" type="email" autoComplete="email" placeholder="name@example.com" value={v.email} error={errors.email} onChange={set('email')} />}
        {mode === 'guest' && <TextField label="Code" autoCapitalize="characters" placeholder="CHHO-A1B2C3" value={v.code} error={errors.code} onChange={set('code')} />}
        {(mode === 'signin' || mode === 'signup') && <PasswordField label="Password" autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} hint={mode === 'signup' ? 'At least 8 characters' : undefined} value={v.password} error={errors.password} onChange={set('password')} />}
        {mode === 'signin' && <Button variant="link" size="md" className="-my-2 self-end" onClick={() => swap('reset')}>Forgot password?</Button>}
        <ErrorText>{errors.form}</ErrorText>
        {sent ? <p role="status" className="rounded-lg bg-good-soft px-4 py-3 text-body font-semibold text-good">Code sent. Check your email.</p> : <Button type="submit" full loading={busy}>{busy ? 'One moment' : cta}</Button>}
        {(mode === 'signin' || mode === 'signup') && <Button variant="secondary" full onClick={() => attempt(() => api.signInWithGoogle(), onDone)}>Continue with Google</Button>}
        {mode === 'signup' && <p className="text-label font-medium text-muted">By creating an account you agree to our Terms and Privacy Policy.</p>}
      </form>
      <div className="flex flex-col items-center text-body text-muted">{mode === 'signin' ? <><p>New here?<Button variant="link" size="md" onClick={() => swap('signup')}>Create account</Button></p><p>Joined by a link?<Button variant="link" size="md" onClick={() => swap('guest')}>Open your group</Button></p></> : <Button variant="link" size="md" onClick={() => swap('signin')}>Back to sign in</Button>}</div>
    </main>
  );
}
