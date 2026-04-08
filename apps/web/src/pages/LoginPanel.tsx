import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { LegalModal } from '@/components/LegalModal';
import backIcon from '@/assets/img/arrow-left.png';
import emailIcon from '@/assets/img/email.png';
import googleImg from '@/assets/img/google.png';

type View = 'login' | 'register' | 'register-done' | 'forgot' | 'forgot-sent';

const EMAIL_RE =
  /^[a-z0-9]+([._\\-]*[a-z0-9])*@([a-z0-9]+[-a-z0-9]*[a-z0-9]+\.){1,63}[a-z0-9]+$/i;

function getAuthRedirectUrl(): string {
  return `${window.location.origin}/auth/callback`;
}

function cx(...parts: Array<string | false | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function LoginPanel() {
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
  const [cardHidden, setCardHidden] = useState(false);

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

  useEffect(() => {
    const el = document.querySelector('.antbim-home');
    if (!el) return;
    const onScroll = () => {
      setCardHidden(el.scrollTop >= 250);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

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
    if (data.session) navigate('/app', { replace: true });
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

  const onBack = () => {
    setMessage(null);
    if (view === 'register' || view === 'forgot' || view === 'forgot-sent') {
      setView('login');
    }
  };

  return (
    <>
      <div
        className={cx('antbim-login', cardHidden && 'antbim-login-hidden')}
        data-testid="login-card"
      >
        <div className="antbim-login-header">
          <div className="antbim-login-header-title">
            {showBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back"
                style={{
                  border: 'none',
                  background: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <img className="antbim-login-header-back" src={backIcon} alt="" />
              </button>
            )}
            {title}
          </div>
        </div>

        <div className="antbim-login-user">
          <div className="antbim-login-user-form">
            {view === 'register-done' && (
              <div>
                <p style={{ fontSize: 14, color: '#666', lineHeight: 1.6 }}>
                  Account created. Confirm your email using the link we sent to{' '}
                  <strong style={{ color: '#000' }}>{email.trim()}</strong>, then sign in here.
                </p>
                <button
                  type="button"
                  className="antbim-login-user-form-register-btn"
                  style={{ marginTop: 16, background: 'none', border: 'none', padding: 0 }}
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
              <p style={{ fontSize: 14, color: '#666', lineHeight: 1.6 }}>{message?.text}</p>
            )}

            {['login', 'register', 'forgot'].includes(view) && (
              <>
                {message && view !== 'register-done' && (
                  <div
                    className={
                      message.type === 'err'
                        ? 'antbim-login-error-banner'
                        : 'antbim-login-success-banner'
                    }
                  >
                    {message.text}
                  </div>
                )}

                {view !== 'forgot' && (
                  <div className="antbim-login-user-form-phone">
                    <input
                      type="email"
                      autoComplete="email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                )}

                {view === 'forgot' && (
                  <div className="antbim-login-user-form-phone">
                    <input
                      type="email"
                      autoComplete="email"
                      placeholder="Email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                )}

                {view === 'login' && (
                  <div className="antbim-login-user-form-phone" style={{ marginTop: 16 }}>
                    <input
                      type="password"
                      autoComplete="current-password"
                      placeholder="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                  </div>
                )}

                {view === 'register' && (
                  <>
                    <div className="antbim-login-user-form-phone" style={{ marginTop: 16 }}>
                      <input
                        type="password"
                        autoComplete="new-password"
                        placeholder="Password (min. 6 characters)"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                    <div className="antbim-login-user-form-phone" style={{ marginTop: 16 }}>
                      <input
                        type="password"
                        autoComplete="new-password"
                        placeholder="Confirm password"
                        value={password2}
                        onChange={(e) => setPassword2(e.target.value)}
                      />
                    </div>
                  </>
                )}

                {(view === 'login' || view === 'register') && (
                  <div className="antbim-login-user-form-check" style={{ marginTop: 16 }}>
                    <label style={{ display: 'flex', alignItems: 'flex-start', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={agree}
                        onChange={(e) => setAgree(e.target.checked)}
                      />
                      <span>
                        I agree to the{' '}
                        <span className="antbim-login-agree-item" onClick={() => setShowTerms(true)}>
                          Terms of Service
                        </span>{' '}
                        and{' '}
                        <span
                          className="antbim-login-agree-item"
                          onClick={() => setShowPrivacy(true)}
                        >
                          Privacy Policy
                        </span>
                        .
                      </span>
                    </label>
                  </div>
                )}

                {view === 'login' && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="ant-btn ant-btn-primary antbim-login-user-form-submit"
                      disabled={loading}
                      onClick={onLogin}
                    >
                      Sign in
                    </button>
                  </div>
                )}

                {view === 'register' && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="ant-btn ant-btn-primary antbim-login-user-form-submit"
                      disabled={loading}
                      onClick={onRegister}
                    >
                      Create account
                    </button>
                  </div>
                )}

                {view === 'forgot' && (
                  <div style={{ marginTop: 8 }}>
                    <button
                      type="button"
                      className="ant-btn ant-btn-primary antbim-login-user-form-submit"
                      disabled={loading}
                      onClick={onForgotSubmit}
                    >
                      Send reset link
                    </button>
                  </div>
                )}

                {view === 'login' && (
                  <div className="antbim-login-user-form-operate">
                    <div className="antbim-login-user-form-forget" onClick={() => setView('forgot')}>
                      Forgot password?
                    </div>
                    <div className="antbim-login-user-form-register">
                      <span>No account? </span>
                      <span
                        className="antbim-login-user-form-register-btn"
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setMessage(null);
                          setPassword('');
                          setPassword2('');
                          setView('register');
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          setMessage(null);
                          setPassword('');
                          setPassword2('');
                          setView('register');
                        }}
                      >
                        Sign up
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {view === 'login' && (
          <>
            <div className="antbim-login-divider">
              <span className="antbim-login-divider-title">More sign-in options</span>
            </div>
            <div className="antbim-login-platform">
              <div className="antbim-login-platform-item antbim-login-platform-item-active">
                <img
                  className="antbim-login-platform-item-img antbim-login-platform-item-img-standalone"
                  src={emailIcon}
                  alt=""
                />
                <span>Password</span>
              </div>
              <div
                className="antbim-login-platform-item antbim-login-platform-item-active"
                role="button"
                tabIndex={0}
                onClick={onGoogle}
                onKeyDown={(e) => e.key === 'Enter' && void onGoogle()}
              >
                <img className="antbim-login-platform-item-img" src={googleImg} alt="" />
                <span>Google</span>
              </div>
            </div>
          </>
        )}
      </div>

      <div
        className={cx('antbim-login-btn', !cardHidden && 'antbim-login-btn-hidden')}
        onClick={() => setCardHidden(false)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && setCardHidden(false)}
      >
        Sign in
      </div>

      <LegalModal open={showTerms} title="Terms of Service" onClose={() => setShowTerms(false)}>
        <div className="antbim-login-agree-content">
          <p>
            Placeholder terms for aim.link v2. Replace with your legal content before production.
          </p>
        </div>
      </LegalModal>
      <LegalModal open={showPrivacy} title="Privacy Policy" onClose={() => setShowPrivacy(false)}>
        <div className="antbim-login-agree-content">
          <p>
            Placeholder privacy policy. Describe data collection, Supabase processing, and retention
            before production.
          </p>
        </div>
      </LegalModal>
    </>
  );
}
