import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import enUS from 'antd/es/locale/en_US';
import '@/styles/login-new-shell.scss';
import '@/styles/login-panel.scss';
import '@/styles/login-form-native.scss';
import { AuthLoginPanel } from '@/pages/AuthLoginPanel';
import { SIGN_IN_DOCUMENT_TITLE } from '@/lib/document-meta';
import { supabase } from '@/lib/supabase';

/**
 * Web `/signin`: legacy `saas-weblogin` / `login.new` (Git `origin/master-oversea`) — `aimlink-auth-shell` + `aimlink-login-panel` (see SCSS). Headline copy: **Sign in**.
 */
export function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const initialNav =
    location.pathname === '/forgot_password' || location.pathname === '/forgot-password'
      ? ('forgot' as const)
      : location.pathname === '/sign_up'
        ? ('register' as const)
        : ('login' as const);

  useEffect(() => {
    document.title = SIGN_IN_DOCUMENT_TITLE;
  }, []);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data: { session } }) => {
      if (!cancelled && session) navigate('/app', { replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  return (
    <ConfigProvider locale={enUS}>
      <div className="aimlink-auth-shell" style={{ minWidth: '970px' }}>
        <AuthLoginPanel key={location.pathname} initialNav={initialNav} />
      </div>
    </ConfigProvider>
  );
}
