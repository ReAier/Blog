import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { AppearanceControls } from './AppearanceControls';
import { LoadingBlock } from './ui';
import { SITE } from '../../../../src/config';
import { ADMIN_COPY } from '../copy';

const labels = ADMIN_COPY.navigation;
const navigation = [
  { to: '/', label: labels.dashboard, shortLabel: labels.dashboardShort, end: true, permission: 'dashboard:read' },
  { to: '/posts', label: labels.posts, permission: 'posts:read' },
  { to: '/clips', label: labels.clips, permission: 'clips:read' },
  { to: '/images', label: labels.images, permission: 'images:read' },
  { to: '/publish', label: labels.publish, shortLabel: labels.publishShort, permission: 'publish:read' },
];

const settingsTitles: Record<string, string> = {
  '/trash': ADMIN_COPY.settings.trash,
  '/backups': ADMIN_COPY.settings.backups,
  '/security': ADMIN_COPY.settings.security,
};

function NavItem({
  to,
  label,
  shortLabel,
  end,
}: {
  to: string;
  label: string;
  shortLabel?: string;
  end?: boolean;
}) {
  return (
    <NavLink
      to={to}
      aria-label={label}
      end={end}
      className={({ isActive }) => `nav-item${isActive ? ' is-active' : ''}`}
    >
      <span className="nav-label-full">{label}</span>
      <span className="nav-label-short" aria-hidden="true">{shortLabel ?? label}</span>
    </NavLink>
  );
}

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const auth = useAuth();
  const { logout } = auth;
  const hasPermission = auth.hasPermission ?? (() => true);
  const location = useLocation();
  const navigate = useNavigate();
  const currentSection = settingsTitles[location.pathname] ?? navigation.find(
    (item) => item.to !== '/' && location.pathname.startsWith(item.to),
  )?.label ?? labels.dashboard;

  useEffect(() => {
    const title = location.pathname.startsWith('/posts/') ? labels.postEditor
      : location.pathname.startsWith('/clips/') ? labels.clipEditor : currentSection;
    document.title = `${title} · ${ADMIN_COPY.windowTitle}`;
  }, [currentSection, location.pathname]);

  useEffect(() => {
    setMenuOpen(false);
    setSettingsOpen(false);
  }, [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    const closeOnOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Element && event.target.closest('#admin-primary-navigation, .menu-button'))) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', close);
    document.addEventListener('pointerdown', closeOnOutside);
    return () => {
      window.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', closeOnOutside);
    };
  }, [menuOpen]);
  useEffect(() => {
    if (!settingsOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSettingsOpen(false);
        settingsRef.current?.querySelector('button')?.focus();
      }
    };
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!settingsRef.current?.contains(event.target as Node)) setSettingsOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    document.addEventListener('pointerdown', closeOnOutsidePointer);
    return () => {
      window.removeEventListener('keydown', closeOnEscape);
      document.removeEventListener('pointerdown', closeOnOutsidePointer);
    };
  }, [settingsOpen]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className={`workspace-shell${menuOpen ? ' menu-open' : ''}`}>
      <a className="skip-link" href="#main-content">跳到主要内容</a>
      <header className="admin-header site-header">
        <div className="admin-header-inner nav-shell glass">
          <NavLink className="admin-wordmark site-mark" to="/" aria-label={`${ADMIN_COPY.windowTitle}首页`}>
            {SITE.mark.slice(0, -1)}<span>{SITE.mark.slice(-1)}</span>
          </NavLink>
          <button
            ref={menuButton}
            className="menu-button icon-button"
            type="button"
            aria-label="切换主导航"
            aria-expanded={menuOpen}
            aria-controls="admin-primary-navigation"
            onClick={() => setMenuOpen((value) => !value)}
          >
            <span /><span />
          </button>
          <nav id="admin-primary-navigation" className="admin-nav site-nav" aria-label="主导航">
            {navigation.filter((item) => hasPermission(item.permission)).map((item) => <NavItem key={item.to} {...item} />)}
          </nav>
          <div className="admin-utilities header-actions">
            <span className="admin-context" aria-label={'当前位置：' + currentSection}>{currentSection}</span>
            <AppearanceControls />
            <div className="settings-control" ref={settingsRef}>
              <button
                className="settings-trigger icon-button"
                type="button"
                aria-label="设置"
                aria-expanded={settingsOpen}
                aria-controls="admin-settings-menu"
                onClick={() => setSettingsOpen((value) => !value)}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" />
                  <path d="m19.4 15 .1.1a1.8 1.8 0 0 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .9v.2a1.8 1.8 0 0 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.9l-.1.1a1.8 1.8 0 1 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.9-3h-.2a1.8 1.8 0 0 1 0-3h.2a1.8 1.8 0 0 0 .9-3l-.1-.1a1.8 1.8 0 1 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.9v-.2a1.8 1.8 0 0 1 3.6 0v.2a1.8 1.8 0 0 0 3 .9l.1-.1a1.8 1.8 0 1 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .9 3h.2a1.8 1.8 0 0 1 0 3h-.2a1.8 1.8 0 0 0-.9 3Z" />
                </svg>
                <span>设置</span>
              </button>
              {settingsOpen && (
                <nav id="admin-settings-menu" className="settings-menu" aria-label="设置菜单">
                  {hasPermission('trash:read') && <NavLink to="/trash" className={({ isActive }) => 'settings-menu-item' + (isActive ? ' is-active' : '')}>{ADMIN_COPY.settings.trash}</NavLink>}
                  {hasPermission('backups:read') && <NavLink to="/backups" className={({ isActive }) => 'settings-menu-item' + (isActive ? ' is-active' : '')}>{ADMIN_COPY.settings.backups}</NavLink>}
                  {(hasPermission('ai-keys:read') || hasPermission('admin-keys:read')) && <NavLink to="/security" className={({ isActive }) => 'settings-menu-item' + (isActive ? ' is-active' : '')}>{ADMIN_COPY.settings.security}</NavLink>}
                  <div className="settings-menu-divider" aria-hidden="true" />
                  <button className="settings-menu-item settings-menu-logout" type="button" onClick={handleLogout}>退出登录</button>
                </nav>
              )}
            </div>
          </div>
        </div>
      </header>
      <div className="workspace-main">
        <main id="main-content" className="content-canvas" tabIndex={-1}>
          <Suspense fallback={<LoadingBlock label="正在加载页面…" />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export function SectionCard({ title, eyebrow, action, children, className = '' }: {
  title: string;
  eyebrow?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`paper-card ${className}`}>
      <header className="card-heading">
        <div>{eyebrow && <span>{eyebrow}</span>}<h2>{title}</h2></div>
        {action}
      </header>
      {children}
    </section>
  );
}
