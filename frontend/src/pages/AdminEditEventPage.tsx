import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiClientError } from '../api/client.js';
import { getPublicEvent, updateAdminEvent } from '../api/events.api.js';
import { useAuth } from '../auth/useAuth.js';
import { AdminEventForm, type AdminEventFormValues } from '../components/events/AdminEventForm.js';
import { Button } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { Notice } from '../components/ui/Notice.js';
import type { EventDTO, UpdateEventRequest } from '../types/api.js';
import { isValidUuid, toDateTimeLocalValue } from '../utils/format.js';

function toFormValues(event: EventDTO): AdminEventFormValues {
  return {
    eventCode: event.eventCode,
    name: event.name,
    description: event.description ?? '',
    venue: event.venue,
    category: event.category,
    dateTime: toDateTimeLocalValue(event.dateTime),
    ticketPrice: String(event.ticketPrice),
    availableSeats: String(event.availableSeats),
  };
}

export function AdminEditEventPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { token, logout } = useAuth();

  const [event, setEvent] = useState<EventDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  const handleUnauthorized = useCallback(() => {
    logout();
    void navigate('/login', { replace: true, state: { from: location } });
  }, [logout, navigate, location]);

  const loadEvent = useCallback(
    async (signal?: AbortSignal) => {
      if (!id || !isValidUuid(id)) {
        setNotFound(true);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setNotFound(false);
      setFetchError(null);

      try {
        const result = await getPublicEvent(id, signal);
        if (signal?.aborted) {
          return;
        }
        setEvent(result.data);
      } catch (err) {
        if (signal?.aborted) {
          return;
        }
        if (err instanceof ApiClientError && (err.status === 404 || err.status === 400)) {
          setNotFound(true);
        } else if (err instanceof ApiClientError) {
          setFetchError(err.message);
        } else {
          setFetchError('Unable to load event details.');
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [id],
  );

  useEffect(() => {
    setEvent(null);
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    void loadEvent(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadEvent, reloadCount]);

  async function handleUpdate(payload: UpdateEventRequest) {
    if (!token || !event) {
      handleUnauthorized();
      return;
    }

    try {
      await updateAdminEvent(token, event.id, payload, handleUnauthorized);
      void navigate('/admin/events', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return;
      }
      throw err;
    }
  }

  if (isLoading && (!event || event.id !== id)) {
    return (
      <div className="border border-heritage-border bg-heritage-surface p-8 font-mono text-xs uppercase tracking-widest text-heritage-muted">
        Loading event details...
      </div>
    );
  }

  if (notFound) {
    return (
      <EmptyState
        title="Event Not Found"
        description="The requested event does not exist or its identifier is invalid."
        actionLabel="Back to Admin Events"
        onAction={() => {
          void navigate('/admin/events');
        }}
      />
    );
  }

  if (fetchError || !event) {
    return (
      <div className="space-y-4 border border-heritage-border bg-heritage-surface p-6">
        <Notice tone="error">{fetchError ?? 'Unable to load event details.'}</Notice>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={() => {
              setReloadCount((prev) => prev + 1);
            }}
          >
            Retry
          </Button>
          <Link
            to="/admin/events"
            className="inline-flex items-center justify-center rounded-[2px] border border-heritage-border bg-heritage-surface px-4 py-2 text-sm font-medium text-heritage-ink hover:border-heritage-ink"
          >
            Back to Admin Events
          </Link>
        </div>
      </div>
    );
  }

  const hasStarted = new Date(event.dateTime).getTime() <= Date.now();

  return (
    <section className="mx-auto max-w-3xl space-y-6 border border-heritage-border bg-heritage-surface p-6 sm:p-8">
      <header className="border-b border-heritage-border pb-5">
        <Link
          to="/admin/events"
          className="font-mono text-xs uppercase tracking-wider text-heritage-muted hover:text-heritage-ink"
        >
          ← Back to Admin Events
        </Link>
        <h1 className="mt-3 font-serif text-3xl tracking-tight text-heritage-ink">Edit Event</h1>
        <p className="mt-1 font-mono text-xs text-heritage-muted">
          {event.eventCode} · Capacity: {event.availableSeats} / {event.totalCapacity} seats
        </p>
      </header>

      <AdminEventForm
        key={event.id}
        mode="edit"
        initialValues={toFormValues(event)}
        disabledReason={
          hasStarted ? 'This event has already started and can no longer be edited.' : null
        }
        onSubmit={handleUpdate}
      />
    </section>
  );
}
