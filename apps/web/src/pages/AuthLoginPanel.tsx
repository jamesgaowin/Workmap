import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  Checkbox,
  Divider,
  Form,
  Input,
  Spin,
} from 'antd';
import { ArrowRightOutlined, LoadingOutlined } from '@ant-design/icons';
import cn from 'classnames';
import { authCallbackUrl, resendSignupConfirmation, resetPasswordUrl } from '@/lib/auth-helpers';
import { supabase } from '@/lib/supabase';
import { LegalModal } from '@/components/LegalModal';
import signinTopMarkUrl from '@/assets/home/login-new-top-mark.svg';
import googleImg from '@/assets/img/google.png';
import registerUserImg from '@/assets/en/register_user.svg';
import arrow from '@/assets/home/arrow.svg';
import blueLeft from '@/assets/home/blueLeft.svg';

/** BEM prefix for auth panel styles (`login-panel.scss`). */
const loginPanelPrefix = 'aimlink-login-panel';

type View = 'login' | 'register' | 'register-done' | 'forgot' | 'forgot-sent';

export type AuthLoginPanelProps = {
  /** Route-driven entry (retained weblogin paths). */
  initialNav?: 'login' | 'register' | 'forgot';
};

const spinIndicator = (
  <LoadingOutlined style={{ fontSize: 'calc(36px * var(--aimlink-ui-scale, 1))' }} spin />
);

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export function AuthLoginPanel({ initialNav = 'login' }: AuthLoginPanelProps) {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [view, setView] = useState<View>(() =>
    initialNav === 'forgot' ? 'forgot' : initialNav === 'register' ? 'register' : 'login',
  );
  const [loading, setLoading] = useState(false);
  const [iconType, setIconType] = useState<'next' | 'wait'>('next');
  const [errText, setErrText] = useState<string | null>(null);
  const [sentHint, setSentHint] = useState('');
  const [showTerms, setShowTerms] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [resendTargetEmail, setResendTargetEmail] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [win, setWin] = useState({ w: window.innerWidth, h: window.innerHeight });

  useEffect(() => {
    const onR = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onR);
    return () => window.removeEventListener('resize', onR);
  }, []);

  useEffect(() => {
    setErrText(null);
    setIconType('next');
    setResendTargetEmail(null);
    setResendNotice(null);
  }, [view]);

  const userStyle = useMemo((): CSSProperties => {
    const isReg = view === 'register';
    const ih = win.h;
    const iw = win.w;
    return {
      marginTop: isReg
        ? ih > 874
          ? '216px'
          : ih > 810
            ? '176px'
            : ih > 570
              ? `${116 - (750 - ih) / 5}px`
              : '82.4px'
        : '80px',
      marginRight: isReg ? '80px' : '0px',
      position: isReg ? 'absolute' : 'relative',
      transform: isReg ? 'none' : 'translate(-50%)',
      left: isReg ? '250px' : iw < 730 ? '200px' : '50%',
      width: isReg ? 'calc(400px * var(--aimlink-ui-scale, 1))' : 'calc(360px * var(--aimlink-ui-scale, 1))',
      marginBottom: isReg ? '200px' : '0px',
    };
  }, [view, win.h, win.w]);

  const headerTitleStyle = useMemo((): CSSProperties => {
    const ih = win.h;
    if (view === 'register-done') {
      return {
        paddingBottom: 'calc(16px * var(--aimlink-ui-scale, 1))',
        fontSize: 'calc(24px * var(--aimlink-ui-scale, 1))',
      };
    }
    const compactTitle = view === 'register' || view === 'forgot' || view === 'forgot-sent';
    return {
      paddingBottom: compactTitle ? '10px' : ih > 750 ? '20px' : ih > 585 ? `${20 - (750 - ih) / 10}px` : '3.5px',
      fontSize: 'calc(40px * var(--aimlink-ui-scale, 1))',
    };
  }, [view, win.h]);

  const headerStyle = useMemo(() => ({ alignItems: 'center' as const }), []);

  const brandMarkStyle = useMemo((): CSSProperties => {
    const base = win.h < 500 ? 50 : 65;
    return { height: `calc(${base}px * var(--aimlink-ui-scale, 1))` };
  }, [win.h]);

  const formStyle = useMemo(
    () => ({ padding: '0px', overflow: 'visible' as const }),
    [],
  );

  const rightStyle = useMemo(
    (): CSSProperties => ({
      display: view === 'register' && win.w < 1280 ? 'none' : 'block',
    }),
    [view, win.w],
  );

  const formCorpDivStyle = useMemo(
    () => ({ top: win.h > 584 ? '90.5vh' : '529.425px' }),
    [win.h],
  );

  const backBottomStyle = useMemo(
    () => ({ marginBottom: win.h < 1200 ? '72px' : '0px' } satisfies CSSProperties),
    [win.h],
  );

  const bottomStyle = useMemo(
    () => ({ top: win.h < 585 ? '535.275px' : '91.5vh' } satisfies CSSProperties),
    [win.h],
  );

  const logInStyle = useMemo(
    () => ({ marginBottom: win.h < 1200 ? '72px' : '0px' } satisfies CSSProperties),
    [win.h],
  );

  const emailRules = useMemo(
    () => [
      { required: true, message: 'Required' },
      {
        validator: async (_: unknown, value: string) => {
          if (!value) return Promise.resolve();
          if (!EMAIL_RE.test(value.trim())) {
            return Promise.reject(new Error('Format error'));
          }
          return Promise.resolve();
        },
      },
    ],
    [],
  );

  const pwdRules = useMemo(
    () => [
      { required: true, message: 'Required' },
      {
        validator: async (_: unknown, value: string) => {
          if (!value) return Promise.resolve();
          if (value.length < 8 || value.length > 16) {
            return Promise.reject(new Error('Password must be 8–16 characters'));
          }
          return Promise.resolve();
        },
      },
    ],
    [],
  );

  const goLogin = useCallback(() => {
    setView('login');
    setErrText(null);
    form.resetFields();
  }, [form]);

  const onResendConfirmation = async (email: string) => {
    setResendBusy(true);
    setErrText(null);
    try {
      const { error } = await resendSignupConfirmation(email);
      if (error) setErrText(error.message);
      else setResendNotice('Check your inbox for the confirmation link.');
    } finally {
      setResendBusy(false);
    }
  };

  const onResendFromRegisterDone = async () => {
    const email = String(form.getFieldValue('email') ?? '').trim();
    if (!email) {
      setErrText('Email not available. Please sign up again.');
      return;
    }
    setResendBusy(true);
    setErrText(null);
    try {
      const { error } = await resendSignupConfirmation(email);
      if (error) setErrText(error.message);
      else setResendNotice('Check your inbox for the confirmation link.');
    } finally {
      setResendBusy(false);
    }
  };

  const onLogin = async () => {
    setErrText(null);
    setResendNotice(null);
    setResendTargetEmail(null);
    let values: { email?: string; pwd?: string };
    try {
      values = await form.validateFields(['email', 'pwd']);
    } catch {
      return;
    }
    setIconType('wait');
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: (values.email ?? '').trim(),
        password: values.pwd ?? '',
      });
      if (error) {
        if (error.message.toLowerCase().includes('email not confirmed')) {
          setErrText('Please confirm your email first.');
          setResendTargetEmail((values.email ?? '').trim());
          return;
        }
        setResendTargetEmail(null);
        setErrText(error.message);
        return;
      }
      setResendTargetEmail(null);
      navigate('/app', { replace: true });
    } finally {
      setIconType('next');
      setLoading(false);
    }
  };

  const onRegister = async () => {
    setErrText(null);
    let values: { email?: string; regPwd?: string; agree?: boolean };
    try {
      values = await form.validateFields(['email', 'regPwd', 'regPwd2', 'agree']);
    } catch {
      return;
    }
    setIconType('wait');
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: (values.email ?? '').trim(),
        password: values.regPwd ?? '',
        options: { emailRedirectTo: authCallbackUrl() },
      });
      if (error) {
        setErrText(error.message);
        return;
      }
      if (data.user && !data.session) {
        setView('register-done');
        return;
      }
      if (data.session) navigate('/app', { replace: true });
    } finally {
      setIconType('next');
      setLoading(false);
    }
  };

  const onForgot = async () => {
    setErrText(null);
    let values: { email?: string };
    try {
      values = await form.validateFields(['email']);
    } catch {
      return;
    }
    setIconType('wait');
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail((values.email ?? '').trim(), {
        redirectTo: resetPasswordUrl(),
      });
      if (error) {
        setErrText(error.message);
        return;
      }
      setSentHint(
        'If an account exists for this email, you will receive a reset link shortly.',
      );
      setView('forgot-sent');
    } finally {
      setIconType('next');
      setLoading(false);
    }
  };

  const onGoogle = async () => {
    setErrText(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: authCallbackUrl(),
        queryParams: { prompt: 'consent', access_type: 'offline' },
      },
    });
    if (error) setErrText(error.message);
  };

  const showTopLogo = ['login', 'forgot', 'forgot-sent', 'register-done'].includes(view);

  return (
    <>
      <Spin spinning={loading} style={{ height: '100vh', maxHeight: '100vh' }} indicator={spinIndicator} size="large">
        <div style={{ height: '100vh', maxHeight: '100vh' }}>
          {showTopLogo && (
            <div className={`${loginPanelPrefix}-brand-mark`} style={brandMarkStyle}>
              <img src={signinTopMarkUrl} alt="aim.link" className={`${loginPanelPrefix}-brand-logo`} />
            </div>
          )}
          {errText && <div className={`${loginPanelPrefix}-error`}>{errText}</div>}
          {resendNotice && (view === 'login' || view === 'register-done') && (
            <div className={`${loginPanelPrefix}-error`} style={{ color: '#0d9488' }}>
              {resendNotice}
            </div>
          )}

          <div className={`${loginPanelPrefix}-user`} style={userStyle}>
            <div className={`${loginPanelPrefix}-header`} style={headerStyle}>
              {view === 'login' && (
                <div className={`${loginPanelPrefix}-header-title`} style={headerTitleStyle}>
                  Sign in
                </div>
              )}

              {view === 'forgot' && (
                <>
                  <div className={`${loginPanelPrefix}-header-title`} style={headerTitleStyle}>
                    Forgot your password?
                  </div>
                  <div className={`${loginPanelPrefix}-register`}>
                    We&apos;ll email you instructions on how to reset your password
                  </div>
                </>
              )}

              {view === 'register' && (
                <>
                  <div className={`${loginPanelPrefix}-header-title`} style={headerTitleStyle}>
                    Welcome to aim.link
                  </div>
                  <div className={`${loginPanelPrefix}-register`}>
                    Get started - it&apos;s free. No credit card needed.
                  </div>
                  <div className={`${loginPanelPrefix}-registerPlatform`}>
                    <div className={`${loginPanelPrefix}-registerPlatform-item`} role="button" tabIndex={0} onClick={onGoogle}>
                      <img className={`${loginPanelPrefix}-registerPlatform-item-img`} src={googleImg} alt="" />
                      <span>Continue with Google</span>
                    </div>
                  </div>
                  <div className={`${loginPanelPrefix}-registerDivider`}>
                    <span className={`${loginPanelPrefix}-registerDivider-title`}>Or</span>
                  </div>
                </>
              )}

              {view === 'register-done' && (
                <div className={`${loginPanelPrefix}-header-title`} style={headerTitleStyle}>
                  Check your email
                </div>
              )}

              {view === 'forgot-sent' && (
                <div className={`${loginPanelPrefix}-header-title`} style={headerTitleStyle}>
                  Check your email
                </div>
              )}
            </div>

            <div className={`${loginPanelPrefix}-user-form`} style={formStyle}>
              <Spin spinning={false}>
                {(view === 'login' || view === 'forgot' || view === 'register') && (
                  <Form form={form} layout="vertical">
                    {view === 'login' && (
                      <>
                        <div className={`${loginPanelPrefix}-user-field`}>
                          <div className={`${loginPanelPrefix}-user-label`}>Email</div>
                          <Form.Item name="email" rules={emailRules} validateTrigger={['onBlur']}>
                            <Input placeholder="Example@company.com" autoComplete="username" />
                          </Form.Item>
                        </div>
                        <div className={`${loginPanelPrefix}-user-field`}>
                          <div className={`${loginPanelPrefix}-user-label`}>Password</div>
                          <Form.Item name="pwd" rules={pwdRules} validateTrigger={['onBlur']}>
                            <Input.Password minLength={8} maxLength={16} autoComplete="current-password" />
                          </Form.Item>
                        </div>
                        <Form.Item style={{ marginBottom: '20px', height: '20px', lineHeight: '20px', marginTop: '-10px' }}>
                          <div className={`${loginPanelPrefix}-tips`}>
                            <Button
                              ghost
                              className={`${loginPanelPrefix}-header-tips-resend`}
                              style={{ float: 'left', height: '20px' }}
                              onClick={() => {
                                setView('forgot');
                                setErrText(null);
                              }}
                            >
                              Forgot your password?
                            </Button>
                          </div>
                        </Form.Item>
                        <Form.Item>
                          <Button className={`${loginPanelPrefix}-user-form-submit`} type="primary" onClick={onLogin}>
                            {iconType === 'next' && (
                              <span>
                                Next <ArrowRightOutlined />
                              </span>
                            )}
                            {iconType === 'wait' && <LoadingOutlined />}
                          </Button>
                        </Form.Item>
                        {resendTargetEmail && (
                          <Form.Item style={{ marginBottom: 0, textAlign: 'center' }}>
                            <Button
                              type="link"
                              className={`${loginPanelPrefix}-header-tips-resend`}
                              loading={resendBusy}
                              onClick={() => onResendConfirmation(resendTargetEmail)}
                            >
                              Resend confirmation email
                            </Button>
                          </Form.Item>
                        )}
                      </>
                    )}

                    {view === 'forgot' && (
                      <>
                        <Form.Item name="email" style={{ marginBottom: '20px', marginTop: '10px' }} rules={emailRules} validateTrigger={['onBlur']}>
                          <Input placeholder="Example@company.com" autoComplete="username" />
                        </Form.Item>
                        <Form.Item style={{ marginTop: '36px' }}>
                          <Button className={`${loginPanelPrefix}-user-form-submit`} type="primary" onClick={onForgot}>
                            {iconType === 'next' && (
                              <span>
                                Next <ArrowRightOutlined />
                              </span>
                            )}
                            {iconType === 'wait' && <LoadingOutlined />}
                          </Button>
                        </Form.Item>
                        <div className={`${loginPanelPrefix}-tips`}>
                          <Button ghost className={`${loginPanelPrefix}-header-tips-resend`} onClick={goLogin}>
                            Back to Sign in
                          </Button>
                        </div>
                      </>
                    )}

                    {view === 'register' && (
                      <>
                        <Form.Item name="email" style={{ marginBottom: '20px', marginTop: '10px' }} rules={emailRules} validateTrigger={['onBlur']}>
                          <Input placeholder="Example@company.com" autoComplete="username" />
                        </Form.Item>
                        <Form.Item name="regPwd" style={{ marginBottom: '20px' }} rules={pwdRules} validateTrigger={['onBlur']}>
                          <Input.Password minLength={8} maxLength={16} autoComplete="new-password" placeholder="Password (8–16 characters)" />
                        </Form.Item>
                        <Form.Item
                          name="regPwd2"
                          style={{ marginBottom: '20px' }}
                          dependencies={['regPwd']}
                          validateTrigger={['onBlur']}
                          rules={[
                            ...pwdRules,
                            {
                              validator: async (_, value) => {
                                if (value === form.getFieldValue('regPwd')) return Promise.resolve();
                                return Promise.reject(new Error('Passwords do not match'));
                              },
                            },
                          ]}
                        >
                          <Input.Password minLength={8} maxLength={16} autoComplete="new-password" placeholder="Confirm password" />
                        </Form.Item>
                        <Form.Item
                          name="agree"
                          valuePropName="checked"
                          rules={[
                            {
                              validator: async (_, v) => {
                                if (v) return Promise.resolve();
                                return Promise.reject(new Error('Please accept the Terms and Privacy Policy.'));
                              },
                            },
                          ]}
                        >
                          <Checkbox className={`${loginPanelPrefix}-register-check`}>
                            I agree to the{' '}
                            <Button
                              type="link"
                              className={`${loginPanelPrefix}-header-tips-resend`}
                              style={{ padding: 0, height: 'auto' }}
                              onClick={(e) => {
                                e.preventDefault();
                                setShowTerms(true);
                              }}
                            >
                              Terms
                            </Button>{' '}
                            and{' '}
                            <Button
                              type="link"
                              className={`${loginPanelPrefix}-header-tips-resend`}
                              style={{ padding: 0, height: 'auto' }}
                              onClick={(e) => {
                                e.preventDefault();
                                setShowPrivacy(true);
                              }}
                            >
                              Privacy Policy
                            </Button>
                          </Checkbox>
                        </Form.Item>
                        <Form.Item>
                          <Button className={`${loginPanelPrefix}-user-form-submit`} type="primary" onClick={onRegister}>
                            {iconType === 'next' && <span>Continue</span>}
                            {iconType === 'wait' && <LoadingOutlined />}
                          </Button>
                        </Form.Item>
                      </>
                    )}
                  </Form>
                )}

                {view === 'register-done' && (
                  <>
                    <p
                      style={{
                        fontSize: 'calc(16px * var(--aimlink-ui-scale, 1))',
                        color: '#666',
                        lineHeight: 1.6,
                        marginBottom: 24,
                      }}
                    >
                      We sent a confirmation link to <strong>{form.getFieldValue('email') ?? ''}</strong>. After confirming, you can sign in
                      here.
                    </p>
                    <Button
                      type="default"
                      className={`${loginPanelPrefix}-user-form-submit`}
                      style={{ marginBottom: 12 }}
                      loading={resendBusy}
                      onClick={onResendFromRegisterDone}
                    >
                      Resend confirmation email
                    </Button>
                    <Button type="primary" className={`${loginPanelPrefix}-user-form-submit`} onClick={goLogin}>
                      Back to Sign in
                    </Button>
                  </>
                )}

                {view === 'forgot-sent' && (
                  <>
                    <p
                      style={{
                        fontSize: 'calc(16px * var(--aimlink-ui-scale, 1))',
                        color: '#666',
                        lineHeight: 1.6,
                        marginBottom: 24,
                      }}
                    >
                      {sentHint}
                    </p>
                    <Button type="primary" className={`${loginPanelPrefix}-user-form-submit`} onClick={goLogin}>
                      Back to Sign in
                    </Button>
                  </>
                )}
              </Spin>
            </div>

            {view === 'login' && (
              <>
                <div className={`${loginPanelPrefix}-divider`}>
                  <span className={`${loginPanelPrefix}-divider-title`}>Or Sign in with</span>
                </div>
                <div className={`${loginPanelPrefix}-platform`}>
                  <div
                    className={cn(`${loginPanelPrefix}-platform-item`, `${loginPanelPrefix}-platform-item-active`)}
                    role="button"
                    tabIndex={0}
                    onClick={onGoogle}
                  >
                    <img className={`${loginPanelPrefix}-platform-item-img`} src={googleImg} alt="" />
                    <span>Google</span>
                  </div>
                </div>
                <div className={`${loginPanelPrefix}-tips`}>
                  Don&apos;t have an account yet?
                  <Button
                    ghost
                    className={`${loginPanelPrefix}-header-tips-resend`}
                    onClick={() => {
                      setView('register');
                      setErrText(null);
                      form.resetFields();
                    }}
                  >
                    Sign up
                  </Button>
                </div>
              </>
            )}
          </div>

          {view === 'register' && (
            <>
              <div className={`${loginPanelPrefix}-right`} style={rightStyle}>
                <img src={registerUserImg} alt="register" />
                <div className="bottom-divider">
                  <Divider style={{ background: 'rgba(255,255,255,0.3)', height: '4px' }} />
                </div>
              </div>
              <div className={`${loginPanelPrefix}-btn-back-bottom`} style={formCorpDivStyle}>
                <div
                  className={`${loginPanelPrefix}-btn-back-bottom-div`}
                  role="button"
                  tabIndex={0}
                  style={backBottomStyle}
                  onClick={goLogin}
                >
                  <img
                    src={arrow}
                    alt=""
                    className={`${loginPanelPrefix}-btn-back-bottom-div-arrow`}
                    style={{ transform: 'rotateY(180deg)', width: 20, height: 20, marginRight: 5 }}
                  />
                  <img
                    src={blueLeft}
                    alt=""
                    className={`${loginPanelPrefix}-btn-back-bottom-div-blueLeft`}
                    style={{ width: 20, height: 10, marginRight: 5 }}
                  />
                  Back
                </div>
              </div>
              <div className={`${loginPanelPrefix}-bottom`} style={bottomStyle}>
                Already have an account?
                <Button ghost className={`${loginPanelPrefix}-bottom-resend`} style={logInStyle} onClick={goLogin}>
                  Sign in
                </Button>
              </div>
            </>
          )}
        </div>
      </Spin>

      <LegalModal open={showTerms} title="Terms of Service" onClose={() => setShowTerms(false)}>
        <div className={`${loginPanelPrefix}-agree-content`}>
          <p>Placeholder terms for aim.link v2.</p>
        </div>
      </LegalModal>
      <LegalModal open={showPrivacy} title="Privacy Policy" onClose={() => setShowPrivacy(false)}>
        <div className={`${loginPanelPrefix}-agree-content`}>
          <p>Placeholder privacy policy.</p>
        </div>
      </LegalModal>
    </>
  );
}
