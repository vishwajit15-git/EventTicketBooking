import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Button } from '../components/ui/Button.js';
import { Notice } from '../components/ui/Notice.js';
import { useAuth } from './useAuth.js';

export function AdminRoute({ children }: { children: ReactNode }) {
  const { user, isAuthenticated, isLoading, hydrationError, retryHydration, logout } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="py-12 font-mono text-xs uppercase tracking-widest text-heritage-muted">
        Verifying session...
      </div>
    );
  }

  if (hydrationError) {
    return (
      <section className="space-y-4 border border-heritage-border bg-heritage-surface p-8">
        <Notice tone="error">{hydrationError}</Notice>
        <div className="flex flex-wrap gap-3">
          <Button variant="primary" onClick={retryHydration}>
            Retry
          </Button>
          <Button variant="secondary" onClick={logout}>
            Sign Out
          </Button>
        </div>
      </section>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (user?.role !== 'ADMIN') {
    return (
      <section className="border border-heritage-border bg-heritage-surface p-8">
        <p className="font-mono text-xs uppercase tracking-widest text-heritage-error">403</p>
        <h1 className="mt-2 font-serif text-3xl text-heritage-ink">Access Restricted</h1>
        <p className="mt-2 text-sm text-heritage-muted">
          Administrator privileges are required to view this page.
        </p>
      </section>
    );
  }

  return <>{children}</>;
}
