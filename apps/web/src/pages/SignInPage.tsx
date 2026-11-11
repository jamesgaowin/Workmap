import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import enUS from 'antd/es/locale/en_US';
import '@/styles/login-new-shell.scss';
import '@/styles/login-panel.scss';
import '@/styles/login-form-native.scss';
import '@/styles/signin-field-canonical.scss';
import { AuthLoginPanel } from '@/pages/AuthLoginPanel';
import { SIGN_IN_DOCUMENT_TITLE } from '@/lib/document-meta';
import { navigateToPostAuthLanding } from '@/lib/workspace-gate';
import { supabase } from '@/lib/supabase';

/**
 * Web `/signin`: legacy `saas-weblogin` / `login.new` (Git `origin/master-oversea`) — `aimlink-auth-shell` + `aimlink-login-panel` (see SCSS). Headline copy: **Log In** (legacy parity).
 */
export function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  const redirectTo = search.get('redirect');
  const initialEmail = search.get('email');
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
      if (!cancelled && session?.user?.id) {
        void navigateToPostAuthLanding(navigate, session.user.id, { redirectTo });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [navigate, redirectTo]);

  return (
    <ConfigProvider locale={enUS}>
      <div className="aimlink-auth-shell aimlink-signin-root" style={{ minWidth: '970px' }}>
        <AuthLoginPanel
          key={`${location.pathname}${location.search}`}
          initialNav={initialNav}
          postAuthRedirect={redirectTo}
          initialEmail={initialEmail}
        />
      </div>
    </ConfigProvider>
  );
}
