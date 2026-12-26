import { RotateCw, TriangleAlert } from 'lucide-react';
import { Component, type ReactNode } from 'react';
import { reportAppError } from '../services/appErrors';

/**
 * Around the whole app: when a mistake in the code stops it, this page shows instead of a blank white one, and whoever
 * runs the app hears about it (services/appErrors.ts). Asked by the user 26 Dec 2026.
 * (A class, because React can only catch these in one.)
 */
export default class BrokenPage extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  componentDidCatch(error: unknown) {
    reportAppError(error);
  }

  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="broken" role="alert">
        <span className="broken-icon" aria-hidden="true">
          <TriangleAlert size={28} />
        </span>
        <h1>Something went wrong</h1>
        <p>Your saved tasks and messages are safe. Only something you were still typing may be gone.</p>
        <button type="button" className="btn btn-primary" autoFocus onClick={() => window.location.reload()}>
          <RotateCw size={16} />
          <span>Reload</span>
        </button>
        {/* A plain link, so the app starts afresh: this page itself may be what breaks. */}
        <a href="/">Still broken? Go to the start page</a>
      </main>
    );
  }
}
