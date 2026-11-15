import { Component, type ErrorInfo, type ReactNode } from 'react';

/** A screen that throws must not leave a blank page: say so, and offer a way back. */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen crashed', error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="grid min-h-screen place-items-center px-5 text-center">
        <div className="flex max-w-[380px] flex-col items-center gap-4">
          <h1 className="h2">Something went wrong on this screen.</h1>
          <p className="copy !text-[14px]">Your work is saved. Reload to continue, or go back to the start.</p>
          <div className="flex gap-2">
            <button className="btn btn-gold" onClick={() => window.location.reload()}>Reload</button>
            <button className="btn btn-line" onClick={() => { window.location.hash = '#/'; window.location.reload(); }}>Start page</button>
          </div>
        </div>
      </main>
    );
  }
}
