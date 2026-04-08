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
import antLoge from '@/assets/home/antLoge.svg';
import googleImg from '@/assets/img/google.png';
import registerUserImg from '@/assets/en/register_user.svg';
import arrow from '@/assets/home/arrow.svg';
import blueLeft from '@/assets/home/blueLeft.svg';

const P = 'antbim-login1';

type View = 'login' | 'register' | 'register-done' | 'forgot' | 'forgot-sent';

const antIcon = <LoadingOutlined style={{ fontSize: 36 }} spin />;

const EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export function OverseasLoginPanel() {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [view, setView] = useState<View>('login');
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
      width: isReg ? '400px' : '360px',
      marginBottom: isReg ? '200px' : '0px',
    };
  }, [view, win.h, win.w]);

  const headerTitleStyle = useMemo((): CSSProperties => {
    const ih = win.h;
    if (view === 'register-done') {
      return { paddingBottom: '16px', fontSize: '24px' };
    }
    const compactTitle = view === 'register' || view === 'forgot' || view === 'forgot-sent';
    return {
      paddingBottom: compactTitle ? '10px' : ih > 750 ? '20px' : ih > 585 ? `${20 - (750 - ih) / 10}px` : '3.5px',
      fontSize: '40px',
    };
  }, [view, win.h]);

  const headerStyle = useMemo(() => ({ alignItems: 'center' as const }), []);

  const antLogeStyle = useMemo(
    () => ({ height: win.h < 500 ? '50px' : '65px' }),
    [win.h],
  );

  const formStyle = useMemo(
    () => ({ padding: '0px', overflow: 'visible' as const }),
    [],
  );

  const rightStyle = useMemo(
    (): CSSProperties => ({
      background: 'linear-gradient(180deg, #D7E7FF 0%, #9BC2FF 100%)',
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
      <Spin spinning={loading} style={{ height: '100vh', maxHeight: '100vh' }} indicator={antIcon} size="large">
        <div style={{ height: '100vh', maxHeight: '100vh' }}>
          {showTopLogo && (
            <div className={`${P}-antLoge`} style={antLogeStyle}>
              <img src={antLoge} alt="antLoge" />
            </div>
          )}
          {errText && <div className={`${P}-error`}>{errText}</div>}
          {resendNotice && (view === 'login' || view === 'register-done') && (
            <div className={`${P}-error`} style={{ color: '#0d9488' }}>
              {resendNotice}
            </div>
          )}

          <div className={`${P}-user`} style={userStyle}>
            <div className={`${P}-header`} style={headerStyle}>
              {view === 'login' && (
                <div className={`${P}-header-title`} style={headerTitleStyle}>
                  Log <span className={`${P}-header-title-span`}>In</span>
                </div>
              )}

              {view === 'forgot' && (
                <>
                  <div className={`${P}-header-title`} style={headerTitleStyle}>
                    Forgot your password?
                  </div>
                  <div className={`${P}-register`}>
                    We&apos;ll email you instructions on how to reset your password
                  </div>
                </>
              )}

              {view === 'register' && (
                <>
                  <div className={`${P}-header-title`} style={headerTitleStyle}>
                    Welcome to aim.link
                  </div>
                  <div className={`${P}-register`}>
                    Get started - it&apos;s free. No credit card needed.
                  </div>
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

              {view === 'register-done' && (
                <div className={`${P}-header-title`} style={headerTitleStyle}>
                  Check your email
                </div>
              )}

              {view === 'forgot-sent' && (
                <div className={`${P}-header-title`} style={headerTitleStyle}>
                  Check your email
                </div>
              )}
            </div>

            <div className={`${P}-user-form`} style={formStyle}>
              <Spin spinning={false}>
                {(view === 'login' || view === 'forgot' || view === 'register') && (
                  <Form form={form} layout="vertical">
                    {view === 'login' && (
                      <>
                        <div className={`${P}-user-label`}>Email</div>
                        <Form.Item name="email" style={{ marginBottom: '20px', marginTop: '10px' }} rules={emailRules} validateTrigger={['onBlur']}>
                          <Input placeholder="Example@company.com" autoComplete="username" />
                        </Form.Item>
                        <div className={`${P}-user-label`} style={{ left: '-80px', top: '67px' }}>
                          Password
                        </div>
                        <Form.Item name="pwd" style={{ marginBottom: '20px' }} rules={pwdRules} validateTrigger={['onBlur']}>
                          <Input.Password minLength={8} maxLength={16} autoComplete="current-password" />
                        </Form.Item>
                        <Form.Item style={{ marginBottom: '20px', height: '20px', lineHeight: '20px', marginTop: '-10px' }}>
                          <div className={`${P}-tips`}>
                            <Button
                              ghost
                              className={`${P}-header-tips-resend`}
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
                          <Button className={`${P}-user-form-submit`} type="primary" onClick={onLogin}>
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
                              className={`${P}-header-tips-resend`}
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
                          <Button className={`${P}-user-form-submit`} type="primary" onClick={onForgot}>
                            {iconType === 'next' && (
                              <span>
                                Next <ArrowRightOutlined />
                              </span>
                            )}
                            {iconType === 'wait' && <LoadingOutlined />}
                          </Button>
                        </Form.Item>
                        <div className={`${P}-tips`}>
                          <Button ghost className={`${P}-header-tips-resend`} onClick={goLogin}>
                            Back to log in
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
                          <Checkbox className={`${P}-register-check`}>
                            I agree to the{' '}
                            <Button
                              type="link"
                              className={`${P}-header-tips-resend`}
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
                              className={`${P}-header-tips-resend`}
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
                          <Button className={`${P}-user-form-submit`} type="primary" onClick={onRegister}>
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
                    <p style={{ fontSize: 16, color: '#666', lineHeight: 1.6, marginBottom: 24 }}>
                      We sent a confirmation link to <strong>{form.getFieldValue('email') ?? ''}</strong>. After confirming, you can log in
                      here.
                    </p>
                    <Button
                      type="default"
                      className={`${P}-user-form-submit`}
                      style={{ marginBottom: 12 }}
                      loading={resendBusy}
                      onClick={onResendFromRegisterDone}
                    >
                      Resend confirmation email
                    </Button>
                    <Button type="primary" className={`${P}-user-form-submit`} onClick={goLogin}>
                      Back to log in
                    </Button>
                  </>
                )}

                {view === 'forgot-sent' && (
                  <>
                    <p style={{ fontSize: 16, color: '#666', lineHeight: 1.6, marginBottom: 24 }}>
                      {sentHint}
                    </p>
                    <Button type="primary" className={`${P}-user-form-submit`} onClick={goLogin}>
                      Back to log in
                    </Button>
                  </>
                )}
              </Spin>
            </div>

            {view === 'login' && (
              <>
                <div className={`${P}-divider`}>
                  <span className={`${P}-divider-title`}>Or Sign in with</span>
                </div>
                <div className={`${P}-platform`}>
                  <div
                    className={cn(`${P}-platform-item`, `${P}-platform-item-active`)}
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
                  <Button
                    ghost
                    className={`${P}-header-tips-resend`}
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
              <div className={`${P}-right`} style={rightStyle}>
                <img src={registerUserImg} alt="register" />
                <div className="bottom-divider">
                  <Divider style={{ background: 'rgba(255,255,255,0.3)', height: '4px' }} />
                </div>
              </div>
              <div className={`${P}-btn-back-bottom`} style={formCorpDivStyle}>
                <div
                  className={`${P}-btn-back-bottom-div`}
                  role="button"
                  tabIndex={0}
                  style={backBottomStyle}
                  onClick={goLogin}
                >
                  <img
                    src={arrow}
                    alt=""
                    className={`${P}-btn-back-bottom-div-arrow`}
                    style={{ transform: 'rotateY(180deg)', width: 20, height: 20, marginRight: 5 }}
                  />
                  <img
                    src={blueLeft}
                    alt=""
                    className={`${P}-btn-back-bottom-div-blueLeft`}
                    style={{ width: 20, height: 10, marginRight: 5 }}
                  />
                  Back
                </div>
              </div>
              <div className={`${P}-bottom`} style={bottomStyle}>
                Already have an account?
                <Button ghost className={`${P}-bottom-resend`} style={logInStyle} onClick={goLogin}>
                  Log in
                </Button>
              </div>
            </>
          )}
        </div>
      </Spin>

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
    </>
  );
}
