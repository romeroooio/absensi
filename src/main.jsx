import { Component, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App.jsx';
import './styles/tokens.css';
import './styles/global.css';

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { errorMessage: error?.message || 'Terjadi kesalahan saat merender aplikasi.' };
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <main className="absen-shell">
          <section className="absen-card" role="alert">
            <div className="absen-office-banner">
              <div className="absen-office-kicker">
                <span className="absen-office-dot" aria-hidden="true" />
                <span>Kesalahan Aplikasi</span>
              </div>
              <h1>Gagal Memuat Halaman</h1>
            </div>
            <div className="absen-summary-box">
              <p style={{ fontSize: '13px', color: 'var(--status-absent-text)', lineHeight: 1.5 }}>
                {this.state.errorMessage}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              Muat Ulang Halaman
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </StrictMode>
);
