import { Component, type ReactNode } from 'react';
import { STORAGE_KEY } from '../state/usePlanner.ts';

/** If the page ever breaks, this offers a way back instead of a blank screen. */
export class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  private readonly startAgain = (): void => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage is blocked, so nothing was saved there either.
    }
    // The figures can also be in the address, after the #.
    window.location.replace(window.location.pathname);
  };

  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <main>
        <section className="card" role="alert">
          <h1>Something went wrong</h1>
          <p>Reload the page first. If that does not help, start again with the example figures.</p>
          <p className="note">Starting again clears the figures saved on this device.</p>
          <div className="links">
            <button type="button" onClick={() => window.location.reload()}>
              Reload
            </button>
            <button type="button" onClick={this.startAgain}>
              Start again
            </button>
          </div>
        </section>
      </main>
    );
  }
}
