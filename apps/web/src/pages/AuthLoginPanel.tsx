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
import {
  authCallbackUrl,
  describeAuthError,
  resendSignupConfirmation,
  resetPasswordUrl,
  SIGNUP_EMAIL_OTP_LENGTH,
  verifySignupEmailOtp,
} from '@/lib/auth-helpers';
import { navigateToPostAuthLanding } from '@/lib/workspace-gate';
import { supabase } from '@/lib/supabase';
import { LegalModal } from '@/components/LegalModal';
import { AIMLINK_LOGO_DARK_ON_LIGHT } from '@/lib/brand-logos';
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
  /** Optional route to continue after login/callback flow. */
  postAuthRedirect?: string | null;
};

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export function AuthLoginPanel({ initialNav = 'login', postAuthRedirect = null }: AuthLoginPanelProps) {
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
  /** Email from the last successful `signUp` when confirm-email + OTP is enabled (no session yet). */
  const [registerPendingEmail, setRegisterPendingEmail] = useState<string | null>(null);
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
    if (view === 'register-done') {
      form.setFieldsValue({ signupOtp: '', emailConfirmOtp: undefined });
    }
  }, [view, form]);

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
      width: isReg
        ? 'calc(400px * var(--aimlink-ui-scale, 1))'
        : view === 'login'
          ? 'min(560px, calc(100vw - 48px))'
          : 'calc(400px * var(--aimlink-ui-scale, 1))',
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
    setRegisterPendingEmail(null);
    form.resetFields();
  }, [form]);

  const onResendConfirmation = async (email: string) => {
    setResendBusy(true);
    setErrText(null);
    try {
      const { error } = await resendSignupConfirmation(email);
      if (error) setErrText(describeAuthError(error));
      else
        setResendNotice(
          `If you use email verification, we sent a new ${SIGNUP_EMAIL_OTP_LENGTH}-digit code. Check your inbox.`,
        );
    } finally {
      setResendBusy(false);
    }
  };

  const onResendFromRegisterDone = async () => {
    const email = (registerPendingEmail ?? String(form.getFieldValue('email') ?? '')).trim();
    if (!email) {
      setErrText('Email not available. Please sign up again.');
      return;
    }
    setResendBusy(true);
    setErrText(null);
    try {
      const { error } = await resendSignupConfirmation(email);
      if (error) setErrText(describeAuthError(error));
      else
        setResendNotice(
          `We sent a new ${SIGNUP_EMAIL_OTP_LENGTH}-digit code. Check your inbox (and spam).`,
        );
    } finally {
      setResendBusy(false);
    }
  };

  const signupOtpRules = useMemo(
    () => [
      { required: true, message: 'Enter the code from your email.' },
      {
        validator: async (_: unknown, value: string) => {
          const d = String(value ?? '').replace(/\D/g, '');
          if (d.length !== SIGNUP_EMAIL_OTP_LENGTH) {
            return Promise.reject(
              new Error(`Use the ${SIGNUP_EMAIL_OTP_LENGTH}-digit code from your email.`),
            );
          }
          return Promise.resolve();
        },
      },
    ],
    [],
  );

  const onVerifySignupOtp = async () => {
    const email = (registerPendingEmail ?? String(form.getFieldValue('email') ?? '')).trim();
    if (!email) {
      setErrText('Email not available. Please sign up again.');
      return;
    }
    setErrText(null);
    let otpRaw: string;
    try {
      const v = await form.validateFields(['signupOtp']);
      otpRaw = String(v.signupOtp ?? '');
    } catch {
      return;
    }
    setIconType('wait');
    setLoading(true);
    try {
      const { error, userId } = await verifySignupEmailOtp(email, otpRaw);
      if (error) {
        setErrText(error.message);
        return;
      }
      if (userId) {
        setRegisterPendingEmail(null);
        await navigateToPostAuthLanding(navigate, userId, { redirectTo: postAuthRedirect });
      } else {
        setErrText('Verification succeeded but no session was returned. Try signing in.');
        setView('login');
      }
    } finally {
      setIconType('next');
      setLoading(false);
    }
  };

  const onVerifyUnconfirmedLoginOtp = async () => {
    const email = resendTargetEmail?.trim();
    if (!email) return;
    setErrText(null);
    let otpRaw: string;
    try {
      const v = await form.validateFields(['emailConfirmOtp']);
      otpRaw = String(v.emailConfirmOtp ?? '');
    } catch {
      return;
    }
    setIconType('wait');
    setLoading(true);
    try {
      const { error, userId } = await verifySignupEmailOtp(email, otpRaw);
      if (error) {
        setErrText(error.message);
        return;
      }
      if (userId) {
        setResendTargetEmail(null);
        form.setFieldsValue({ emailConfirmOtp: '' });
        await navigateToPostAuthLanding(navigate, userId, { redirectTo: postAuthRedirect });
      } else {
        setErrText('Verification succeeded but no session was returned. Try signing in.');
      }
    } finally {
      setIconType('next');
      setLoading(false);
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
      const { data: signInData, error } = await supabase.auth.signInWithPassword({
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
        setErrText(describeAuthError(error));
        return;
      }
      setResendTargetEmail(null);
      if (signInData.session?.user?.id) {
        await navigateToPostAuthLanding(navigate, signInData.session.user.id, { redirectTo: postAuthRedirect });
      }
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
        setErrText(describeAuthError(error));
        return;
      }
      if (data.user && !data.session) {
        setRegisterPendingEmail((values.email ?? '').trim());
        setView('register-done');
        return;
      }
      if (data.session?.user?.id) {
        await navigateToPostAuthLanding(navigate, data.session.user.id, { redirectTo: postAuthRedirect });
      }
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
        setErrText(describeAuthError(error));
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
    if (error) setErrText(describeAuthError(error));
  };

  const showTopLogo = ['login', 'forgot', 'forgot-sent', 'register-done'].includes(view);

  return (
    <>
      {/*
        No full-viewport Ant Design Spin here: `spinning` + children adds a blocking mask. If `loading` ever
        desynchronizes during navigate/BFCache, production users saw a permanent gray overlay (including after Back).
        Submit actions use `Button` `loading` + `iconType` instead.
      */}
      <div style={{ height: '100vh', maxHeight: '100vh' }}>
          {showTopLogo && (
            <div className={`${loginPanelPrefix}-brand-mark`} style={brandMarkStyle}>
              <img src={AIMLINK_LOGO_DARK_ON_LIGHT} alt="aim.link" className={`${loginPanelPrefix}-brand-logo`} />
            </div>
          )}
          {errText && <div className={`${loginPanelPrefix}-error`}>{errText}</div>}
          {resendNotice && (view === 'login' || view === 'register-done') && (
            <div className={`${loginPanelPrefix}-error`} style={{ color: '#0d9488' }}>
              {resendNotice}
            </div>
          )}

          <div
            className={cn(`${loginPanelPrefix}-user`, view === 'login' && `${loginPanelPrefix}-user--loginSplit`)}
            style={userStyle}
          >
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
                  Verify your email
                </div>
              )}

              {view === 'forgot-sent' && (
                <div className={`${loginPanelPrefix}-header-title`} style={headerTitleStyle}>
                  Check your email
                </div>
              )}
            </div>

            {view === 'login' ? (
              <div className={`${loginPanelPrefix}-user-loginLayout`}>
                <div className={`${loginPanelPrefix}-user-labelRail`}>
                  <div className={`${loginPanelPrefix}-user-labelRail-row`}>
                    <span className={`${loginPanelPrefix}-user-label`}>Email</span>
                  </div>
                  <div className={`${loginPanelPrefix}-user-labelRail-row`}>
                    <span className={`${loginPanelPrefix}-user-label`}>Password</span>
                  </div>
                </div>
                <div className={`${loginPanelPrefix}-user-loginMain`}>
                  <div className={`${loginPanelPrefix}-user-form`} style={formStyle}>
                    <Spin spinning={false}>
                      <Form form={form} layout="vertical" className={`${loginPanelPrefix}-loginInnerForm`}>
                        <Form.Item name="email" rules={emailRules} validateTrigger={['onBlur']}>
                          <Input type="email" placeholder="Example@company.com" autoComplete="username" />
                        </Form.Item>
                        <Form.Item name="pwd" rules={pwdRules} validateTrigger={['onBlur']}>
                          <Input.Password minLength={8} maxLength={16} autoComplete="current-password" />
                        </Form.Item>
                        <Form.Item
                          style={{ marginBottom: '20px', height: '20px', lineHeight: '20px', marginTop: '-10px' }}
                        >
                          <div className={`${loginPanelPrefix}-tips ${loginPanelPrefix}-tips-forgot`}>
                            <Button
                              ghost
                              className={`${loginPanelPrefix}-header-tips-resend`}
                              style={{ height: '20px', padding: 0 }}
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
                          <>
                            <Form.Item style={{ marginBottom: 0, textAlign: 'center' }}>
                              <Button
                                type="link"
                                className={`${loginPanelPrefix}-header-tips-resend`}
                                loading={resendBusy}
                                onClick={() => onResendConfirmation(resendTargetEmail)}
                              >
                                Resend verification code
                              </Button>
                            </Form.Item>
                            <Form.Item
                              name="emailConfirmOtp"
                              label="Verification code"
                              style={{ marginBottom: 8 }}
                              rules={signupOtpRules}
                              validateTrigger={['onBlur']}
                            >
                              <Input
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                placeholder={`${SIGNUP_EMAIL_OTP_LENGTH}-digit code`}
                                maxLength={SIGNUP_EMAIL_OTP_LENGTH + 6}
                              />
                            </Form.Item>
                            <Form.Item style={{ marginBottom: 0 }}>
                              <Button
                                type="primary"
                                className={`${loginPanelPrefix}-user-form-submit`}
                                loading={loading}
                                onClick={() => void onVerifyUnconfirmedLoginOtp()}
                              >
                                Verify code
                              </Button>
                            </Form.Item>
                          </>
                        )}
                      </Form>
                    </Spin>
                  </div>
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
                  <div className={cn(`${loginPanelPrefix}-tips`, `${loginPanelPrefix}-tips-signup`)}>
                    <span className={`${loginPanelPrefix}-tips-signup-lead`}>Don&apos;t have an account yet?</span><Button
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
                </div>
              </div>
            ) : (
              <div className={`${loginPanelPrefix}-user-form`} style={formStyle}>
                <Spin spinning={false}>
                  {(view === 'forgot' || view === 'register') && (
                    <Form form={form} layout="vertical">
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
                  <Form form={form} layout="vertical" className={`${loginPanelPrefix}-loginInnerForm`}>
                    <p
                      style={{
                        fontSize: 'calc(16px * var(--aimlink-ui-scale, 1))',
                        color: '#666',
                        lineHeight: 1.6,
                        marginBottom: 16,
                      }}
                    >
                      We sent a <strong>{SIGNUP_EMAIL_OTP_LENGTH}-digit verification code</strong> to{' '}
                      <strong>{registerPendingEmail ?? form.getFieldValue('email') ?? ''}</strong>. Enter it below to
                      finish creating your account. If your email also includes a confirmation link, you can use that
                      instead, then sign in here.
                    </p>
                    <Form.Item
                      name="signupOtp"
                      label="Verification code"
                      rules={signupOtpRules}
                      validateTrigger={['onBlur']}
                    >
                      <Input
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder={`${SIGNUP_EMAIL_OTP_LENGTH}-digit code`}
                        maxLength={SIGNUP_EMAIL_OTP_LENGTH + 6}
                      />
                    </Form.Item>
                    <Button
                      type="primary"
                      className={`${loginPanelPrefix}-user-form-submit`}
                      style={{ marginBottom: 12 }}
                      loading={loading}
                      onClick={() => void onVerifySignupOtp()}
                    >
                      Verify and continue
                    </Button>
                    <Button
                      type="default"
                      className={`${loginPanelPrefix}-user-form-submit`}
                      style={{ marginBottom: 12 }}
                      loading={resendBusy}
                      onClick={onResendFromRegisterDone}
                    >
                      Resend verification code
                    </Button>
                    <Button type="default" className={`${loginPanelPrefix}-user-form-submit`} onClick={goLogin}>
                      Back to Sign in
                    </Button>
                  </Form>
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
