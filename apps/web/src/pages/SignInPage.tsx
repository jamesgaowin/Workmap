import '@/styles/login-new-shell.scss';
import '@/styles/login-overseas-panel.scss';
import '@/styles/overseas-form-native.scss';
import { OverseasLoginPanel } from '@/pages/OverseasLoginPanel';

/**
 * Overseas (`master-oversea`) login: `saas-weblogin` / `login.new` — `antbim-home` shell + `antbim-login1` panel.
 */
export function SignInPage() {
  return (
    <div className="antbim-home">
      <OverseasLoginPanel />
    </div>
  );
}
