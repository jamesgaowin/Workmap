import '@/styles/home-email.scss';
import '@/styles/login-card.scss';
import '@/styles/login-native-shim.scss';
import { LoginPanel } from '@/pages/LoginPanel';
import { MarketingLanding } from '@/pages/MarketingLanding';

/**
 * Full-page parity with legacy `saas-weblogin` → `home.email` / `/signin`:
 * scrollable `antbim-home` marketing shell + fixed `antbim-login` card (CSS from original SCSS).
 */
export function SignInPage() {
  return (
    <div className="antbim-home">
      <LoginPanel />
      <MarketingLanding />
    </div>
  );
}
