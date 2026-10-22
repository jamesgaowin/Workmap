import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'antd/dist/antd.css';
import '@/styles/aimlink-web-theme-scope.scss';
import '@/styles/aimlink-web-app-shell.scss';
import '@/styles/aimlink-web-project-port.scss';
import '@/styles/aimlink-web-project-detail-task-shell.scss';
import '@/styles/aimlink-web-task-detail-drawer.scss';
import '@/styles/aimlink-web-task-port.scss';
import '@/styles/focus-timer.scss';
import '@/styles/aimlink-web-dynamic-port.scss';
import '@/styles/aimlink-web-news-port.scss';
import '@/styles/aimlink-web-settings-port.scss';
import '@/styles/aimlink-web-global-polish.scss';
import '@/styles/aimlink-web-ui-data-tag.scss';
import '@/styles/aimlink-web-action-buttons.scss';
import '@/styles/aimlink-web-shell-layout.scss';
import '@/styles/aimlink-web-work-map-port.scss';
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
