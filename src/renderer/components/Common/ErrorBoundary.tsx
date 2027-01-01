import React from 'react';

interface Props {
  /** The whole window, or one pane of it. */
  whole?: boolean;
  onRecover?: () => void;
  children: React.ReactNode;
}

const AGAIN_AFTER = 15_000;

/**
 * Keeps an error in one view from taking the window with it (0.41). A pane starts its view again by itself once;
 * when the error comes back soon, or for the whole window, it says so and leaves the next step to the person.
 */
export class ErrorBoundary extends React.Component<Props, { error: Error | null; tries: number }> {
  state = { error: null as Error | null, tries: 0 };
  private last = 0;

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(): void {
    const now = Date.now();
    const first = now - this.last > AGAIN_AFTER;
    this.last = now;
    if (this.props.whole || !first) return;
    this.again();
    this.props.onRecover?.();
  }

  private again = () => this.setState((s) => ({ error: null, tries: s.tries + 1 }));

  render(): React.ReactNode {
    const { error, tries } = this.state;
    const { whole, children } = this.props;
    if (!error) return <React.Fragment key={tries}>{children}</React.Fragment>;
    return (
      <div className={`broke${whole ? ' whole' : ''}`} role="alert">
        <h2>{whole ? 'Nebulore ran into a problem' : 'This view ran into a problem'}</h2>
        <p>{whole ? 'Your files are on your computer and were saved as you worked.' : 'The rest of Nebulore still works, and the file was not changed by this.'}</p>
        <code>{error.message.slice(0, 300)}</code>
        <div>
          <button className="low-btn primary" autoFocus onClick={() => (whole ? window.location.reload() : this.again())}>
            {whole ? 'Start again' : 'Try again'}
          </button>
          <button className="low-btn" onClick={() => void navigator.clipboard.writeText(`${error.message}\n${error.stack ?? ''}`).catch(() => undefined)}>
            Copy the error
          </button>
        </div>
      </div>
    );
  }
}
