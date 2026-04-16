import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ConfigProvider } from 'antd';
import enUS from 'antd/es/locale/en_US';
import '@/styles/login-new-shell.scss';
import '@/styles/login-overseas-panel.scss';
import '@/styles/overseas-form-native.scss';
import { OverseasLoginPanel } from '@/pages/OverseasLoginPanel';
import { supabase } from '@/lib/supabase';

/**
 * Overseas (`master-oversea`) login: `saas-weblogin` / `login.new` — `aimlink-auth-shell` + `aimlink-login-panel` (see SCSS).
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
        <OverseasLoginPanel key={location.pathname} initialNav={initialNav} />
      </div>
    </ConfigProvider>
  );
}
