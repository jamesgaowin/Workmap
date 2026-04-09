import { Component, type ErrorInfo, type ReactNode } from 'react';

type Props = { children: ReactNode };
type State = { error: Error | null };

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-lg p-8 font-sans text-neutral-900">
          <h1 className="text-lg font-medium">Something went wrong</h1>
          <pre className="mt-4 overflow-auto rounded bg-neutral-100 p-4 text-sm text-red-700">
            {this.state.error.message}
          </pre>
        </div>
      );
    }
    return this.props.children;
  }
}
