import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../ui/Button.js';

function navLinkClass({ isActive }: { isActive: boolean }): string {
  return `text-sm transition-colors duration-150 ${
    isActive
      ? 'font-medium text-heritage-ink underline underline-offset-4'
      : 'text-heritage-muted hover:text-heritage-ink'
  }`;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-heritage-bg text-heritage-ink">
      <header className="border-b border-heritage-border bg-heritage-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-8">
            <Link to="/events" className="font-serif text-xl tracking-tight text-heritage-ink">
              Event Ledger
            </Link>
            <nav aria-label="Primary" className="hidden items-center gap-6 md:flex">
              <NavLink to="/events" className={navLinkClass}>
                Events
              </NavLink>
              {isAuthenticated && (
                <NavLink to="/my-bookings" className={navLinkClass}>
                  My Bookings
                </NavLink>
              )}
              {user?.role === 'ADMIN' && (
                <NavLink to="/admin/events" className={navLinkClass}>
                  Admin
                </NavLink>
              )}
            </nav>
          </div>

          <div className="hidden items-center gap-4 md:flex">
            {isAuthenticated && user ? (
              <>
                <span className="font-mono text-xs text-heritage-muted">
                  {user.name} ({user.role})
                </span>
                <Button variant="secondary" onClick={logout}>
                  Sign Out
                </Button>
              </>
            ) : (
              <>
                <NavLink to="/login" className={navLinkClass}>
                  Sign In
                </NavLink>
                <NavLink
                  to="/register"
                  className="inline-flex items-center justify-center rounded-[2px] border border-heritage-accent bg-heritage-accent px-4 py-2 text-sm font-medium text-heritage-surface transition-colors duration-150 hover:bg-heritage-accent-hover"
                >
                  Register
                </NavLink>
              </>
            )}
          </div>

          <button
            type="button"
            aria-expanded={menuOpen}
            aria-label="Toggle navigation menu"
            className="rounded-[2px] border border-heritage-border px-3 py-1.5 font-mono text-xs uppercase tracking-wider text-heritage-ink md:hidden"
            onClick={() => {
              setMenuOpen((prev) => !prev);
            }}
          >
            {menuOpen ? 'Close' : 'Menu'}
          </button>
        </div>

        {menuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="border-t border-heritage-border bg-heritage-surface px-4 py-4 md:hidden"
          >
            <div className="flex flex-col gap-3">
              <NavLink
                to="/events"
                className={navLinkClass}
                onClick={() => {
                  setMenuOpen(false);
                }}
              >
                Events
              </NavLink>
              {isAuthenticated && (
                <NavLink
                  to="/my-bookings"
                  className={navLinkClass}
                  onClick={() => {
                    setMenuOpen(false);
                  }}
                >
                  My Bookings
                </NavLink>
              )}
              {user?.role === 'ADMIN' && (
                <NavLink
                  to="/admin/events"
                  className={navLinkClass}
                  onClick={() => {
                    setMenuOpen(false);
                  }}
                >
                  Admin
                </NavLink>
              )}
              <div className="border-t border-heritage-border pt-3">
                {isAuthenticated && user ? (
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-heritage-muted">{user.email}</span>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        logout();
                        setMenuOpen(false);
                      }}
                    >
                      Sign Out
                    </Button>
                  </div>
                ) : (
                  <div className="flex items-center gap-4">
                    <NavLink
                      to="/login"
                      className={navLinkClass}
                      onClick={() => {
                        setMenuOpen(false);
                      }}
                    >
                      Sign In
                    </NavLink>
                    <NavLink
                      to="/register"
                      className={navLinkClass}
                      onClick={() => {
                        setMenuOpen(false);
                      }}
                    >
                      Register
                    </NavLink>
                  </div>
                )}
              </div>
            </div>
          </nav>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}
