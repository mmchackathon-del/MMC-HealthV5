import { Component, type ErrorInfo, type ReactNode } from 'react';
import { MapPin, RefreshCw } from 'lucide-react';

interface Props {
  title: string;
  body: string;
  retryLabel?: string;
  resetKey?: string | number;
  onRetry?: () => void;
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class MapErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('MapErrorBoundary caught map error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: Props): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false });
    this.props.onRetry?.();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="map-error-boundary"
          className="rounded-xl border border-border bg-surface p-6 text-center"
        >
          <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-surface-subtle text-ink-muted">
            <MapPin className="h-5 w-5" aria-hidden="true" />
          </span>
          <h3 className="mt-3 text-base font-semibold text-ink">{this.props.title}</h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-ink-muted">
            {this.props.body}
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border-strong bg-canvas px-3.5 text-sm font-medium text-ink hover:bg-surface-subtle cursor-pointer cc-transition"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{this.props.retryLabel ?? 'Retry Map'}</span>
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
