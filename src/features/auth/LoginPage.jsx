import { useEffect, useState } from 'react';
import { mapUserError } from '../../utils/errorMessages.js';
import './login.css';

const WEEKDAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const MONTH_FORMATTER = new Intl.DateTimeFormat('id-ID', { month: 'long' });
const FULL_DATE_FORMATTER = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

function ChevronIcon({ direction = 'left' }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={direction === 'left' ? 'M15 18l-6-6 6-6' : 'M9 6l6 6-6 6'} />
    </svg>
  );
}

function EyeIcon({ hidden = false }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {hidden ? (
        <>
          <path d="M3 3l18 18" />
          <path d="M10.6 10.6a2 2 0 002.8 2.8" />
          <path d="M9.9 5.2A10.8 10.8 0 0112 5c5.5 0 9 5.5 9 7 0 .6-.4 1.5-1.2 2.5" />
          <path d="M6.2 6.2C4 8 3 10.2 3 12c0 1.5 3.5 7 9 7 1.3 0 2.5-.3 3.6-.8" />
        </>
      ) : (
        <>
          <path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

function CalendarIllustration() {
  const [today, setToday] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setToday((prev) =>
        prev.getFullYear() === now.getFullYear() &&
        prev.getMonth() === now.getMonth() &&
        prev.getDate() === now.getDate()
          ? prev
          : now
      );
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  const viewDate = new Date(today.getFullYear(), today.getMonth(), 1);

  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const leadingBlanks = (new Date(year, month, 1).getDay() + 6) % 7;

  const cells = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const isSameDay = (a, b) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();

  return (
    <div className="calendar-card" aria-hidden="true">
      <div className="calendar-card__header">
        <div>
          <p className="calendar-card__kicker">Kalender</p>
          <h2 className="calendar-card__month">
            {MONTH_FORMATTER.format(viewDate)} {year}
          </h2>
        </div>

        <div className="calendar-card__nav">
          <span className="calendar-card__nav-button">
            <ChevronIcon direction="left" />
          </span>
          <span className="calendar-card__nav-button">
            <ChevronIcon direction="right" />
          </span>
        </div>
      </div>

      <div className="calendar-card__weekdays" aria-hidden="true">
        {WEEKDAYS.map((weekday) => (
          <span key={weekday}>{weekday}</span>
        ))}
      </div>

      <div className="calendar-card__grid">
        {cells.map((day, index) => {
          if (!day) {
            return (
              <span
                key={`blank-${index}`}
                className="calendar-card__blank"
                aria-hidden="true"
              />
            );
          }

          const date = new Date(year, month, day);
          const isToday = isSameDay(date, today);

          return (
            <span
              key={day}
              className={[
                'calendar-card__day',
                isToday ? 'is-selected' : '',
                isToday ? 'is-today' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            >
              {day}
            </span>
          );
        })}
      </div>

      <div className="calendar-card__footer">
        <span className="calendar-card__dot" aria-hidden="true" />
        <div>
          <span className="calendar-card__footer-label">Hari ini</span>
          <p className="calendar-card__footer-date">{FULL_DATE_FORMATTER.format(today)}</p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage({ onLogin, isSubmitting = false, errorMessage = '' }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = 'Masuk — GSU Absensi';
    return () => {
      document.title = previousTitle;
    };
  }, []);

  const handleSubmit = (event) => {
    event.preventDefault();
    if (isSubmitting) return;
    onLogin?.({ email: email.trim(), password });
  };

  const displayErrorMessage = errorMessage ? mapUserError(errorMessage, errorMessage) : '';

  return (
    <main className="login-page">
      <div className="login-shell">
        <section className="login-panel login-panel--form" aria-labelledby="login-title">
          <header className="login-brand">
            <span className="login-brand__mark" aria-hidden="true">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="4.5" width="18" height="16" rx="4" />
                <path d="M8 3v3M16 3v3M3 9h18" />
                <path d="M8.5 14.5l2.2 2.2 4.8-5" />
              </svg>
            </span>
            <span className="login-brand__name">GSU Absensi</span>
          </header>

          <div className="login-form-wrap">
            <div className="login-heading">
              <h1 id="login-title">Selamat datang</h1>
              <p className="login-subtitle">
                Masuk untuk melanjutkan ke ruang kerja absensi Anda.
              </p>
            </div>

            <form className="login-form" onSubmit={handleSubmit}>
              <div className="login-field">
                <label htmlFor="login-email">Email</label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  inputMode="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoComplete="email"
                  placeholder="nama@perusahaan.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={Boolean(displayErrorMessage)}
                  aria-describedby={displayErrorMessage ? 'login-form-error' : undefined}
                  required
                />
              </div>

              <div className="login-field">
                <label htmlFor="login-password">Password</label>
                <div className="login-input-wrap">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    autoComplete="current-password"
                    placeholder="Masukkan password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={Boolean(displayErrorMessage)}
                    aria-describedby={displayErrorMessage ? 'login-form-error' : undefined}
                    required
                  />
                  <button
                    type="button"
                    className="login-eye"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={
                      showPassword ? 'Sembunyikan password' : 'Tampilkan password'
                    }
                    aria-pressed={showPassword}
                  >
                    <EyeIcon hidden={showPassword} />
                  </button>
                </div>
              </div>

              {displayErrorMessage && (
                <div id="login-form-error" className="login-error" role="alert">
                  {displayErrorMessage}
                </div>
              )}

              <button
                type="submit"
                className={`login-submit${isSubmitting ? ' btn--loading' : ''}`}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Memproses...' : 'Masuk'}
              </button>
            </form>
          </div>

          <p className="login-legal">
            Gunakan akun karyawan yang terdaftar. Hubungi Manajer/HR bila mengalami
            kendala masuk.
          </p>
        </section>

        <aside className="login-panel login-panel--visual" aria-label="Pratinjau kalender">
          <span className="login-visual__ring login-visual__ring--lg" aria-hidden="true" />
          <span className="login-visual__ring login-visual__ring--sm" aria-hidden="true" />
          <span className="login-visual__dots" aria-hidden="true" />

          <CalendarIllustration />
        </aside>
      </div>
    </main>
  );
}
