import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { GoogleIcon } from '@/components/GoogleIcon';
import { LegalModal } from '@/components/LegalModal';

type View = 'login' | 'register' | 'register-done' | 'forgot' | 'forgot-sent';

const EMAIL_RE =
  /^[a-z0-9]+([._\\-]*[a-z0-9])*@([a-z0-9]+[-a-z0-9]*[a-z0-9]+\.){1,63}[a-z0-9]+$/i;

function getAuthRedirectUrl(): string {
  return `${window.location.origin}/auth/callback`;
}

export function SignInPage() {
  const navigate = useNavigate();
  const [view, setView] = useState<View>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [agree, setAgree] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'err' | 'ok'; text: string } | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);

  const title = useMemo(() => {
    switch (view) {
      case 'login':
        return 'Sign in';
      case 'register':
      case 'register-done':
        return 'Create account';
      case 'forgot':
      case 'forgot-sent':
        return 'Forgot password';
      default:
        return '';
    }
  }, [view]);

  const validateEmail = useCallback((): boolean => {
    if (!email.trim()) {
      setMessage({ type: 'err', text: 'Please enter your email.' });
      return false;
    }
    if (!EMAIL_RE.test(email.trim())) {
      setMessage({ type: 'err', text: 'Please enter a valid email address.' });
      return false;
    }
    return true;
  }, [email]);

  const validateAgree = useCallback((): boolean => {
    if (!agree) {
      setMessage({ type: 'err', text: 'Please accept the Terms and Privacy Policy.' });
      return false;
    }
    return true;
  }, [agree]);

  const onLogin = async () => {
    setMessage(null);
    if (!validateEmail()) return;
    if (!password) {
      setMessage({ type: 'err', text: 'Please enter your password.' });
      return;
    }
    if (!validateAgree()) return;
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);
    if (error) {
      if (error.message.toLowerCase().includes('email not confirmed')) {
        setMessage({
          type: 'err',
          text: 'Please confirm your email. Check your inbox for the confirmation link.',
        });
        return;
      }
      setMessage({ type: 'err', text: error.message });
      return;
    }
    navigate('/app', { replace: true });
  };

  const onRegister = async () => {
    setMessage(null);
    if (!validateEmail()) return;
    if (password.length < 6) {
      setMessage({ type: 'err', text: 'Password must be at least 6 characters.' });
      return;
    }
    if (password !== password2) {
      setMessage({ type: 'err', text: 'Passwords do not match.' });
      return;
    }
    if (!validateAgree()) return;
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: getAuthRedirectUrl() },
    });
    setLoading(false);
    if (error) {
      setMessage({ type: 'err', text: error.message });
      return;
    }
    if (data.user && !data.session) {
      setView('register-done');
      return;
    }
    if (data.session) {
      navigate('/app', { replace: true });
    }
  };

  const onForgotSubmit = async () => {
    setMessage(null);
    if (!validateEmail()) return;
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/reset-password`,
    });
    setLoading(false);
    if (error) {
      setMessage({ type: 'err', text: error.message });
      return;
    }
    setView('forgot-sent');
    setMessage({
      type: 'ok',
      text: 'If an account exists for this email, you will receive a reset link shortly.',
    });
  };

  const onGoogle = async () => {
    setMessage(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: getAuthRedirectUrl(),
        queryParams: { prompt: 'consent', access_type: 'offline' },
      },
    });
    if (error) setMessage({ type: 'err', text: error.message });
  };

  const showBack = view !== 'login' && view !== 'register-done';

  return (
    <div className="min-h-screen bg-neutral-100 pb-10 pt-6 md:flex md:justify-end md:pr-[50px] md:pt-[50px]">
      <div className="mx-4 mt-6 flex max-w-[380px] flex-col rounded-xl bg-white shadow-card md:mx-0 md:mt-0 md:w-[380px] md:max-w-none">
        <header className="flex items-center justify-between px-8 pt-6">
          <div className="flex min-h-[34px] items-center text-2xl font-medium text-black">
            {showBack && (
              <button
                type="button"
                aria-label="Back"
                className="mr-4 flex h-5 w-5 shrink-0 items-center justify-center text-neutral-600 hover:text-brand"
                onClick={() => {
                  setMessage(null);
                  if (view === 'register' || view === 'forgot' || view === 'forgot-sent') {
                    setView('login');
                  }
                }}
              >
                ←
              </button>
            )}
            {title}
          </div>
        </header>

        <div className="flex-1 px-8 pb-4 pt-7">
          {view === 'register-done' && (
            <div className="flex flex-col gap-4">
              <p className="text-sm leading-relaxed text-neutral-600">
                Account created. Confirm your email using the link we sent to{' '}
                <span className="font-medium text-neutral-900">{email.trim()}</span>, then sign in
                here.
              </p>
              <button
                type="button"
                className="text-sm font-medium text-brand hover:underline"
                onClick={() => {
                  setView('login');
                  setMessage(null);
                  setPassword('');
                  setPassword2('');
                }}
              >
                Back to sign in
              </button>
            </div>
          )}

          {view === 'forgot-sent' && (
            <p className="text-sm leading-relaxed text-neutral-600">{message?.text}</p>
          )}

          {['login', 'register', 'forgot'].includes(view) && (
            <div className="flex flex-col gap-4">
              {view !== 'forgot-sent' && message && view !== 'register-done' && (
                <p
                  className={`text-sm ${message.type === 'err' ? 'text-red-600' : 'text-green-700'}`}
                >
                  {message.text}
                </p>
              )}

              {view !== 'forgot' && view !== 'forgot-sent' && (
                <label className="block">
                  <span className="sr-only">Email</span>
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-[42px] w-full rounded border border-neutral-300 px-3 text-sm outline-none ring-brand focus:border-brand focus:ring-1"
                  />
                </label>
              )}

              {view === 'forgot' && (
                <label className="block">
                  <span className="sr-only">Email</span>
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="h-[42px] w-full rounded border border-neutral-300 px-3 text-sm outline-none ring-brand focus:border-brand focus:ring-1"
                  />
                </label>
              )}

              {view === 'login' && (
                <label className="block">
                  <span className="sr-only">Password</span>
                  <input
                    type="password"
                    autoComplete="current-password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="h-[42px] w-full rounded border border-neutral-300 px-3 text-sm outline-none ring-brand focus:border-brand focus:ring-1"
                  />
                </label>
              )}

              {view === 'register' && (
                <>
                  <label className="block">
                    <span className="sr-only">Password</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      placeholder="Password (min. 6 characters)"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-[42px] w-full rounded border border-neutral-300 px-3 text-sm outline-none ring-brand focus:border-brand focus:ring-1"
                    />
                  </label>
                  <label className="block">
                    <span className="sr-only">Confirm password</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      placeholder="Confirm password"
                      value={password2}
                      onChange={(e) => setPassword2(e.target.value)}
                      className="h-[42px] w-full rounded border border-neutral-300 px-3 text-sm outline-none ring-brand focus:border-brand focus:ring-1"
                    />
                  </label>
                </>
              )}

              {(view === 'login' || view === 'register') && (
                <label className="flex cursor-pointer items-start gap-2 text-sm text-neutral-800">
                  <input
                    type="checkbox"
                    checked={agree}
                    onChange={(e) => setAgree(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-neutral-300 text-brand focus:ring-brand"
                  />
                  <span>
                    I agree to the{' '}
                    <button
                      type="button"
                      className="text-brand hover:underline"
                      onClick={() => setShowTerms(true)}
                    >
                      Terms of Service
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      className="text-brand hover:underline"
                      onClick={() => setShowPrivacy(true)}
                    >
                      Privacy Policy
                    </button>
                    .
                  </span>
                </label>
              )}

              {view === 'login' && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={onLogin}
                  className="h-[42px] w-full rounded bg-brand text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-50"
                >
                  {loading ? 'Signing in…' : 'Sign in'}
                </button>
              )}

              {view === 'register' && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={onRegister}
                  className="h-[42px] w-full rounded bg-brand text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-50"
                >
                  {loading ? 'Creating account…' : 'Create account'}
                </button>
              )}

              {view === 'forgot' && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={onForgotSubmit}
                  className="h-[42px] w-full rounded bg-brand text-sm font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-50"
                >
                  {loading ? 'Sending…' : 'Send reset link'}
                </button>
              )}

              {view === 'login' && (
                <div className="flex items-center justify-between text-sm">
                  <button
                    type="button"
                    className="text-neutral-600 hover:text-brand"
                    onClick={() => {
                      setMessage(null);
                      setView('forgot');
                    }}
                  >
                    Forgot password?
                  </button>
                  <span className="text-neutral-600">
                    No account?{' '}
                    <button
                      type="button"
                      className="text-brand hover:underline"
                      onClick={() => {
                        setMessage(null);
                        setPassword('');
                        setPassword2('');
                        setView('register');
                      }}
                    >
                      Sign up
                    </button>
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {view === 'login' && (
          <>
            <div className="relative mx-8 my-0 flex h-[17px] items-center justify-center">
              <div className="absolute inset-x-0 top-1/2 h-px bg-neutral-200" />
              <span className="relative z-[1] bg-white px-5 text-xs text-neutral-600">
                More sign-in options
              </span>
            </div>
            <div className="flex justify-center gap-10 px-8 pb-4 pt-6">
              <button
                type="button"
                onClick={onGoogle}
                className="flex min-h-[30px] min-w-[110px] items-center justify-center gap-2 rounded-full bg-white px-4 py-1 text-sm shadow-platform hover:bg-neutral-50"
              >
                <GoogleIcon className="h-6 w-6" />
                Google
              </button>
            </div>
          </>
        )}
      </div>

      <LegalModal open={showTerms} title="Terms of Service" onClose={() => setShowTerms(false)}>
        <p>
          Placeholder terms for aim.link v2. Replace with your legal content before production. By
          using this service you agree to the rules that will be published here.
        </p>
      </LegalModal>
      <LegalModal open={showPrivacy} title="Privacy Policy" onClose={() => setShowPrivacy(false)}>
        <p>
          Placeholder privacy policy for aim.link v2. Describe data collection, Supabase processing,
          and retention before production.
        </p>
      </LegalModal>
    </div>
  );
}
