import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div style={{
          padding: '1.5rem',
          borderRadius: '8px',
          border: '1px solid hsl(var(--accent-danger) / 0.4)',
          backgroundColor: 'hsla(var(--accent-danger) / 0.1)',
          color: 'hsl(var(--text-primary))',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '1rem',
          textAlign: 'center',
          minHeight: '200px'
        }}>
          <AlertTriangle size={32} style={{ color: 'hsl(var(--accent-danger))' }} />
          <div>
            <h4 style={{ margin: '0 0 0.25rem 0', fontWeight: 700 }}>
              {this.props.title || 'Wystąpił problem z wyświetleniem tego elementu / An error occurred'}
            </h4>
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'hsl(var(--text-muted))' }}>
              {this.state.error?.message || 'Nieoczekiwany błąd renderowania'}
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}
          >
            <RefreshCw size={14} /> Odśwież widok / Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
