import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';

export interface AppErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  body?: string;
  retryLabel?: string;
  homeLabel?: string;
  resetKey?: string | number;
  compact?: boolean;
  onRetry?: () => void;
  onGoHome?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Log diagnostics for developers without crashing the entire UI or exposing raw stack traces to users.
    console.error('SwasthyaSetu UI boundary caught an error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: AppErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
    this.props.onRetry?.();
  };

  private handleGoHome = (): void => {
    this.setState({ hasError: false });
    if (this.props.onGoHome) {
      this.props.onGoHome();
    } else if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.props.title ?? 'Something went wrong loading this section';
    const body =
      this.props.body ??
      'We prevented the page from turning blank. Please retry or return to the home page.';
    const retryLabel = this.props.retryLabel ?? 'Try Again';
    const homeLabel = this.props.homeLabel ?? 'Go to Home';

    return (
      <div
        role="alert"
        data-testid="error-boundary-fallback"
        className={`rounded-xl border border-warning/40 bg-surface text-center ${
          this.props.compact ? 'p-5' : 'mx-auto my-8 max-w-2xl px-6 py-10'
        }`}
      >
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-warning-soft text-warning">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </span>
        <h2
          className={`mt-3 font-display font-bold text-ink ${
            this.props.compact ? 'text-base' : 'text-xl'
          }`}
        >
          {title}
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-sm leading-relaxed text-ink-muted">{body}</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-brand px-4 text-sm font-medium text-on-brand hover:bg-brand-hover cursor-pointer cc-transition"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>{retryLabel}</span>
          </button>
          {!this.props.compact ? (
            <button
              type="button"
              onClick={this.handleGoHome}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border-strong bg-canvas px-4 text-sm font-medium text-ink hover:bg-surface-subtle cursor-pointer cc-transition"
            >
              <Home className="h-4 w-4" aria-hidden="true" />
              <span>{homeLabel}</span>
            </button>
          ) : null}
        </div>
      </div>
    );
  }
}
