import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'antd/dist/antd.css';
import '@/styles/saas-pc4-theme-scope.scss';
import '@/styles/saas-pc4-app-shell.scss';
import '@/styles/saas-pc4-project-port.scss';
import '@/styles/saas-pc4-project-detail-task-shell.scss';
import '@/styles/saas-pc4-todo-port.scss';
import '@/styles/saas-pc4-task-port.scss';
import '@/styles/saas-pc4-dynamic-port.scss';
import '@/styles/saas-pc4-news-port.scss';
import '@/styles/saas-pc4-settings-port.scss';
import '@/styles/saas-pc4-global-polish.scss';
import '@/styles/pc40-app.scss';
import '@/index.css';
import { App } from '@/App';
import { ErrorBoundary } from '@/components/ErrorBoundary';

export function mountApp(container: HTMLElement) {
  createRoot(container).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
}
