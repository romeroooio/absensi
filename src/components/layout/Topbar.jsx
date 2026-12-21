import { useEffect, useRef, useState } from 'react';
import DefaultAvatar from '../common/DefaultAvatar.jsx';
import {
  ApprovalsIcon,
  BrandIcon,
  CloseIcon,
  DashboardIcon,
  EmployeesIcon,
  MenuIcon,
} from '../common/Icons.jsx';

const MANAGER_TOP_NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: DashboardIcon },
  { id: 'employees', label: 'Karyawan', icon: EmployeesIcon },
  { id: 'approvals', label: 'HR', icon: ApprovalsIcon },
];

const EMPLOYEE_TOP_NAV = [
  { id: 'dashboard', label: 'Dashboard', icon: DashboardIcon },
  { id: 'my-profile', label: 'Profil Saya', icon: EmployeesIcon },
];

export default function Topbar({
  activePage,
  onNavigate,
  pendingCount,
  userRole = 'manager',
  userDisplayName = 'Admin HR',
  userRoleLabel = 'Manajer / HR',
  onSignOut,
}) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const topbarRef = useRef(null);
  const topNav = userRole === 'employee' ? EMPLOYEE_TOP_NAV : MANAGER_TOP_NAV;

  useEffect(() => {
    if (!isMenuOpen) return undefined;

    const handlePointerDown = (event) => {
      if (topbarRef.current && !topbarRef.current.contains(event.target)) {
        setIsMenuOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen]);

  const handleNavigate = (pageId) => {
    setIsMenuOpen(false);
    onNavigate(pageId);
  };

  return (
    <header className="topbar" ref={topbarRef}>
      <div className="topbar-left">
        <button
          type="button"
          className="topbar-brand"
          onClick={() => handleNavigate('dashboard')}
          title="GSU Absensi"
          aria-label="GSU Absensi — kembali ke Dashboard"
        >
          <BrandIcon />
        </button>

        <nav className="topbar-nav" aria-label="Menu utama">
          {topNav.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-pill ${isActive ? 'active' : ''}`}
                onClick={() => handleNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={
                  item.id === 'approvals' && pendingCount > 0
                    ? `${item.label}, ${pendingCount} menunggu`
                    : undefined
                }
              >
                <Icon />
                <span>{item.label}</span>
                {item.id === 'approvals' && pendingCount > 0 && (
                  <span className="nav-pill-count">{pendingCount}</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="topbar-meta">
        <div className="user-chip">
          <div className="avatar-circle" aria-hidden="true">
            <DefaultAvatar />
          </div>
          <div className="user-chip-text">
            <strong title={userDisplayName}>{userDisplayName}</strong>
            <span title={userRoleLabel}>{userRoleLabel}</span>
          </div>
        </div>

        {onSignOut && (
          <button type="button" className="btn btn-sm topbar-signout-btn" onClick={onSignOut}>
            Keluar
          </button>
        )}

        <button
          type="button"
          className="mobile-menu-toggle"
          aria-label={isMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
          aria-expanded={isMenuOpen}
          aria-controls="mobile-nav-menu"
          onClick={() => setIsMenuOpen((prev) => !prev)}
        >
          {isMenuOpen ? <CloseIcon /> : <MenuIcon />}
        </button>
      </div>

      {isMenuOpen && (
        <nav id="mobile-nav-menu" className="mobile-menu" aria-label="Menu navigasi mobile">
          {topNav.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`mobile-menu-item ${isActive ? 'active' : ''}`}
                onClick={() => handleNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={
                  item.id === 'approvals' && pendingCount > 0
                    ? `${item.label}, ${pendingCount} menunggu`
                    : undefined
                }
              >
                <Icon />
                <span>{item.label}</span>
                {item.id === 'approvals' && pendingCount > 0 && (
                  <span className="nav-pill-count">{pendingCount}</span>
                )}
              </button>
            );
          })}
          {onSignOut && (
            <button
              type="button"
              className="mobile-menu-item mobile-menu-item--danger"
              onClick={() => {
                setIsMenuOpen(false);
                onSignOut();
              }}
            >
              <span>Keluar</span>
            </button>
          )}
        </nav>
      )}
    </header>
  );
}
