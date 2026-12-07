import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { t } from '../text.ts';
export class ErrorBoundary extends Component<{
  children: ReactNode;
}, {
  failed: boolean;
}> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch(_error: Error, _info: ErrorInfo) { }
  override render() {
    if (this.state.failed)
      return <section className="fatal" role="alert">
        <h1>{t.errorTitle}</h1>
        <p>{t.errorHelp}</p>
        <button className="button" onClick={() => window.location.reload()}>{t.reload}</button>
      </section>;
    return this.props.children;
  }
}
