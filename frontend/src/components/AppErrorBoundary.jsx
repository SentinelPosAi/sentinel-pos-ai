import React from 'react';

export default class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
    this.handleRetry = this.handleRetry.bind(this);
    this.handleGoBack = this.handleGoBack.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('[AppErrorBoundary]', error, info);
  }

  handleRetry() {
    this.setState({ hasError: false, error: null });
  }

  handleGoBack() {
    window.location.href = '/app/incidents';
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="card" style={{ padding: '1rem' }}>
          <h3 style={{ marginTop: 0 }}>Something went wrong</h3>
          <p className="muted">We hit a problem rendering this section. You can retry or return to Incidents.</p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={this.handleRetry}>Retry</button>
            <button type="button" className="btn btn-secondary" onClick={this.handleGoBack}>Go back to Incidents</button>
          </div>
        </div>
      );
    }
    // eslint-disable-next-line react/destructuring-assignment
    return this.props.children;
  }
}
