import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { LegalModal } from '@/components/LegalModal';
import antLoge from '@/assets/home/antLoge.svg';
import googleImg from '@/assets/img/google.png';
import registerUserImg from '@/assets/en/register_user.svg';
import arrow from '@/assets/home/arrow.svg';
import blueLeft from '@/assets/home/blueLeft.svg';

const P = 'antbim-login1';

type View = 'login' | 'register' | 'register-done' | 'forgot' | 'forgot-sent';

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

function authCallbackUrl() {
  return `${window.location.origin}/auth/callback`;
}

export function OverseasLoginPanel() {
  const navigate = useNavigate();
  const [view, setView] = useState<View>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [agree, setAgree] = useState(false);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ kind: 'err' | 'ok'; text: string } | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [win, setWin] = useState({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => {
    const onR = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onR);
    return () => window.removeEventListener('resize', onR);
  }, []);

  const registerUserStyle = useMemo(() => {
    const ih = win.h;
    const mt =
      ih > 874 ? '216px' : ih > 810 ? '176px' : ih > 570 ? `${116 - (750 - ih) / 5}px` : '82.4px';
    return {
      marginTop: mt,
      marginRight: '80px',
      position: 'absolute' as const,
      transform: 'none',
      left: '250px',
      width: '400px',
      marginBottom: '200px',
    };
  }, [win.h]);

  const rightPanelStyle = useMemo((): CSSProperties => {
    return {
      background: 'linear-gradient(180deg, #D7E7FF 0%, #9BC2FF 100%)',
      display: win.w >= 1280 ? 'block' : 'none',
    };
  }, [win.w]);

  const backBottomTop = win.h < 585 ? '535.275px' : '91.5vh';

  const validateEmail = useCallback((): boolean => {
    if (!email.trim()) {
      setBanner({ kind: 'err', text: 'Required' });
      return false;
    }
    if (!EMAIL_RE.test(email.trim())) {
      setBanner({ kind: 'err', text: 'Format error' });
      return false;
    }
    return true;
  }, [email]);

  const onLogin = async () => {
    setBanner(null);
    if (!validateEmail()) return;
    if (!password) {
      setBanner({ kind: 'err', text: 'Required' });
      return;
    }
    if (password.length < 8) {
      setBanner({ kind: 'err', text: 'Enter at least 8-16 characters' });
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);
    if (error) {
      if (error.message.toLowerCase().includes('email not confirmed')) {
        setBanner({ kind: 'err', text: 'Please confirm your email first.' });
        return;
      }
      setBanner({ kind: 'err', text: error.message });
      return;
    }
    navigate('/app', { replace: true });
  };

  const onRegister = async () => {
    setBanner(null);
    if (!validateEmail()) return;
    if (password.length < 8 || password.length > 16) {
      setBanner({ kind: 'err', text: 'Enter at least 8-16 characters' });
      return;
    }
    if (password !== password2) {
      setBanner({ kind: 'err', text: 'Passwords do not match' });
      return;
    }
    if (!agree) {
      setBanner({ kind: 'err', text: 'Please accept the Terms and Privacy Policy.' });
      return;
    }
    setLoading(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: authCallbackUrl() },
    });
    setLoading(false);
    if (error) {
      setBanner({ kind: 'err', text: error.message });
      return;
    }
    if (data.user && !data.session) {
      setView('register-done');
      return;
    }
    if (data.session) navigate('/app', { replace: true });
  };

  const onForgot = async () => {
    setBanner(null);
    if (!validateEmail()) return;
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/reset-password`,
    });
    setLoading(false);
    if (error) {
      setBanner({ kind: 'err', text: error.message });
      return;
    }
    setView('forgot-sent');
    setBanner({
      kind: 'ok',
      text: 'If an account exists for this email, you will receive a reset link shortly.',
    });
  };

  const onGoogle = async () => {
    setBanner(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: authCallbackUrl(),
        queryParams: { prompt: 'consent', access_type: 'offline' },
      },
    });
    if (error) setBanner({ kind: 'err', text: error.message });
  };

  return (
    <div style={{ height: '100vh', maxHeight: '100vh', position: 'relative' }}>
      {['login', 'forgot', 'forgot-sent', 'register-done'].includes(view) && (
        <div className={`${P}-antLoge`} style={{ height: win.h < 500 ? '50px' : '65px' }}>
          <img src={antLoge} alt="" />
        </div>
      )}

      {view === 'register' && (
        <div className={`${P}-loge`} style={{ top: win.h > 750 ? '-100px' : `${-(100 - (750 - win.h) / 3)}px` }}>
          <img src={antLoge} alt="" />
        </div>
      )}

      <div
        className={`${P}-user`}
        style={view === 'register' ? registerUserStyle : undefined}
      >
        <div
          className={`${P}-header`}
          style={
            view === 'register'
              ? { alignItems: 'baseline' as const }
              : undefined
          }
        >
          {view === 'login' && (
            <div
              className={`${P}-header-title`}
              style={{
                paddingBottom: win.h > 750 ? '20px' : win.h > 585 ? `${20 - (750 - win.h) / 10}px` : '3.5px',
              }}
            >
              Log <span className={`${P}-header-title-span`}>In</span>
            </div>
          )}

          {view === 'register' && (
            <>
              <div className={`${P}-register`}>Get started - it&apos;s free. No credit card needed.</div>
              <div className={`${P}-registerPlatform`}>
                <div className={`${P}-registerPlatform-item`} role="button" tabIndex={0} onClick={onGoogle}>
                  <img className={`${P}-registerPlatform-item-img`} src={googleImg} alt="" />
                  <span>Continue with Google</span>
                </div>
              </div>
              <div className={`${P}-registerDivider`}>
                <span className={`${P}-registerDivider-title`}>Or</span>
              </div>
            </>
          )}

          {view === 'forgot' && (
            <>
              <button
                type="button"
                className={`${P}-header-tips-resend`}
                style={{ marginBottom: 16, float: 'none' }}
                onClick={() => {
                  setView('login');
                  setBanner(null);
                }}
              >
                ← Back to log in
              </button>
              <div className={`${P}-register`} style={{ width: '400px' }}>
                We&apos;ll email you instructions on how to reset your password
              </div>
            </>
          )}

          {view === 'register-done' && (
            <div className={`${P}-header-title`} style={{ fontSize: '24px', paddingBottom: '16px' }}>
              Check your email
            </div>
          )}
        </div>

        <div className={`${P}-user-form`}>
          {banner && (
            <div className={banner.kind === 'err' ? `${P}-banner-error` : `${P}-banner-ok`}>
              {banner.text}
            </div>
          )}

          {view === 'register-done' && (
            <p style={{ fontSize: 16, color: '#666', lineHeight: 1.6 }}>
              We sent a confirmation link to <strong>{email.trim()}</strong>. After confirming, you can log in
              here.
            </p>
          )}

          {view === 'forgot-sent' && (
            <p style={{ fontSize: 16, color: '#666' }}>{banner?.text}</p>
          )}

          {(view === 'login' || view === 'forgot') && (
            <>
              {view === 'login' && <div className={`${P}-user-label`}>Email</div>}
              <input
                type="email"
                autoComplete="email"
                placeholder="Example@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </>
          )}

          {view === 'register' && (
            <input
              type="email"
              autoComplete="email"
              placeholder="Example@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}

          {view === 'login' && (
            <>
              <div className={`${P}-user-label`} style={{ left: '-80px', top: '67px' }}>
                Password
              </div>
              <input
                type="password"
                autoComplete="current-password"
                placeholder=""
                value={password}
                minLength={8}
                maxLength={16}
                onChange={(e) => setPassword(e.target.value)}
              />
              <div className={`${P}-tips`} style={{ marginBottom: 20, height: 20, lineHeight: '20px', marginTop: -10 }}>
                <button type="button" className={`${P}-header-tips-resend`} onClick={() => setView('forgot')}>
                  Forgot your password?
                </button>
              </div>
            </>
          )}

          {view === 'register' && (
            <>
              <input
                type="password"
                autoComplete="new-password"
                placeholder="Password (8–16 characters)"
                value={password}
                minLength={8}
                maxLength={16}
                onChange={(e) => setPassword(e.target.value)}
              />
              <input
                type="password"
                autoComplete="new-password"
                placeholder="Confirm password"
                value={password2}
                minLength={8}
                maxLength={16}
                onChange={(e) => setPassword2(e.target.value)}
              />
              <label className={`${P}-register-check`}>
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                <span>
                  I agree to the{' '}
                  <button type="button" className={`${P}-header-tips-resend`} style={{ float: 'none', height: 'auto' }} onClick={() => setShowTerms(true)}>
                    Terms
                  </button>{' '}
                  and{' '}
                  <button type="button" className={`${P}-header-tips-resend`} style={{ float: 'none', height: 'auto' }} onClick={() => setShowPrivacy(true)}>
                    Privacy Policy
                  </button>
                </span>
              </label>
            </>
          )}

          {view === 'login' && (
            <button
              type="button"
              className={`${P}-user-form-submit`}
              disabled={loading}
              onClick={onLogin}
            >
              Next →
            </button>
          )}

          {view === 'forgot' && (
            <button type="button" className={`${P}-user-form-submit`} disabled={loading} onClick={onForgot}>
              Next →
            </button>
          )}

          {view === 'register' && (
            <button type="button" className={`${P}-user-form-submit`} disabled={loading} onClick={onRegister}>
              Continue
            </button>
          )}

          {(view === 'register-done' || view === 'forgot-sent') && (
            <button
              type="button"
              className={`${P}-user-form-submit`}
              onClick={() => {
                setView('login');
                setBanner(null);
                setPassword('');
                setPassword2('');
              }}
            >
              Back to log in
            </button>
          )}

          {view === 'login' && (
            <>
              <div className={`${P}-divider`}>
                <span className={`${P}-divider-title`}>Or Sign in with</span>
              </div>
              <div className={`${P}-platform`}>
                <div
                  className={`${P}-platform-item ${P}-platform-item-active`}
                  role="button"
                  tabIndex={0}
                  onClick={onGoogle}
                >
                  <img className={`${P}-platform-item-img`} src={googleImg} alt="" />
                  <span>Google</span>
                </div>
              </div>
              <div className={`${P}-tips`}>
                Don&apos;t have an account yet?
                <button
                  type="button"
                  className={`${P}-header-tips-resend`}
                  style={{ marginLeft: 8, float: 'none' }}
                  onClick={() => {
                    setView('register');
                    setBanner(null);
                  }}
                >
                  Sign up
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {view === 'register' && (
        <>
          <div className={`${P}-right`} style={rightPanelStyle}>
            <img src={registerUserImg} alt="" />
            <div className="bottom-divider">
              <div
                style={{
                  background: 'rgba(255,255,255,0.3)',
                  height: 4,
                  width: '100%',
                }}
              />
            </div>
          </div>
          <div className={`${P}-btn-back-bottom`} style={{ top: win.h > 584 ? '90.5vh' : '529.425px' }}>
            <div
              className={`${P}-btn-back-bottom-div`}
              role="button"
              tabIndex={0}
              style={{ marginBottom: win.h < 1200 ? '72px' : '0px' }}
              onClick={() => {
                setView('login');
                setBanner(null);
              }}
            >
              <img src={arrow} alt="" className={`${P}-btn-back-bottom-div-arrow`} style={{ transform: 'rotateY(180deg)', width: 20, height: 20, marginRight: 5 }} />
              <img src={blueLeft} alt="" className={`${P}-btn-back-bottom-div-blueLeft`} style={{ width: 20, height: 10, marginRight: 5 }} />
              Back
            </div>
          </div>
          <div className={`${P}-bottom`} style={{ top: backBottomTop }}>
            Already have an account?
            <button type="button" className={`${P}-bottom-resend`} onClick={() => setView('login')}>
              Log in
            </button>
          </div>
        </>
      )}

      <LegalModal open={showTerms} title="Terms of Service" onClose={() => setShowTerms(false)}>
        <div className={`${P}-agree-content`}>
          <p>Placeholder terms for aim.link v2.</p>
        </div>
      </LegalModal>
      <LegalModal open={showPrivacy} title="Privacy Policy" onClose={() => setShowPrivacy(false)}>
        <div className={`${P}-agree-content`}>
          <p>Placeholder privacy policy.</p>
        </div>
      </LegalModal>

    </div>
  );
}
