// One screen of Stream Studio that cannot load (its file is gone after a new release, or the connection dropped) says so
// and offers a reload. The navigation, the messages and a call in progress stay: they are mounted outside it.
import React from 'react';
import { Btn } from './primitives';

export class ScreenBoundary extends React.Component<{ screen: string; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    console.error('[stream] a screen could not open', error);
  }

  componentDidUpdate(before: { screen: string }): void {
    if (this.state.failed && before.screen !== this.props.screen) this.setState({ failed: false });
  }

  render(): React.ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page" role="alert">
        <h1 className="page-title">This page didn’t open</h1>
        <p className="page-sub">Stream Studio may have been updated since you opened it, or the connection dropped. Reload to try again.</p>
        <p><Btn variant="solid" icon="refresh" onClick={() => location.reload()}>Reload</Btn></p>
      </div>
    );
  }
}
