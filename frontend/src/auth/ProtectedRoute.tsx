import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Button } from '../components/ui/Button.js';
import { Notice } from '../components/ui/Notice.js';
import { useAuth } from './useAuth.js';

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading, hydrationError, retryHydration, logout } = useAuth();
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

  return <>{children}</>;
}
