import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiClientError } from '../api/client.js';
import { createAdminEvent } from '../api/events.api.js';
import { useAuth } from '../auth/useAuth.js';
import { AdminEventForm } from '../components/events/AdminEventForm.js';
import type { CreateEventRequest } from '../types/api.js';

export function AdminCreateEventPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { token, logout } = useAuth();

  function handleUnauthorized() {
    logout();
    void navigate('/login', { replace: true, state: { from: location } });
  }

  async function handleCreate(payload: CreateEventRequest) {
    if (!token) {
      handleUnauthorized();
      return;
    }

    try {
      await createAdminEvent(token, payload, handleUnauthorized);
      void navigate('/admin/events', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return;
      }
      throw err;
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6 border border-heritage-border bg-heritage-surface p-6 sm:p-8">
      <header className="border-b border-heritage-border pb-5">
        <Link
          to="/admin/events"
          className="font-mono text-xs uppercase tracking-wider text-heritage-muted hover:text-heritage-ink"
        >
          ← Back to Admin Events
        </Link>
        <h1 className="mt-3 font-serif text-3xl tracking-tight text-heritage-ink">Create Event</h1>
        <p className="mt-1 text-sm text-heritage-muted">
          Publish a new upcoming event to the ledger.
        </p>
      </header>

      <AdminEventForm mode="create" onSubmit={handleCreate} />
    </section>
  );
}
