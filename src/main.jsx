import { Component, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './app/App.jsx';
import './styles/tokens.css';
import './styles/global.css';

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // Simpan detail di console untuk diagnosis, jangan tampilkan pesan teknis ke user.
    console.error('App render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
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
              <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Terjadi kesalahan saat memuat halaman. Muat ulang halaman ini. Bila masalah
                berlanjut, hubungi Manajer/HR.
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
