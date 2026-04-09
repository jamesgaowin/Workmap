import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'antd/dist/antd.css';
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
