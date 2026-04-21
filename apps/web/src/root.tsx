import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'antd/dist/antd.css';
import '@/styles/aimlink-web-theme-scope.scss';
import '@/styles/aimlink-web-app-shell.scss';
import '@/styles/aimlink-web-project-port.scss';
import '@/styles/aimlink-web-project-detail-task-shell.scss';
import '@/styles/aimlink-web-todo-port.scss';
import '@/styles/aimlink-web-task-port.scss';
import '@/styles/aimlink-web-dynamic-port.scss';
import '@/styles/aimlink-web-news-port.scss';
import '@/styles/aimlink-web-settings-port.scss';
import '@/styles/aimlink-web-global-polish.scss';
import '@/styles/aimlink-web-shell-layout.scss';
import '@/styles/aimlink-web-project-map-port.scss';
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
