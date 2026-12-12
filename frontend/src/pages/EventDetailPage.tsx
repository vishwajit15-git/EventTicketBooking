import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ApiClientError } from '../api/client.js';
import { getPublicEvent } from '../api/events.api.js';
import { useAuth } from '../auth/useAuth.js';
import { Button } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { Notice } from '../components/ui/Notice.js';
import type { EventDTO } from '../types/api.js';
import { formatCurrency, formatEventDateTime, isValidUuid } from '../utils/format.js';

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated } = useAuth();

  const [event, setEvent] = useState<EventDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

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
    const controller = new AbortController();
    void loadEvent(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadEvent, reloadCount]);

  if (isLoading) {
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
        actionLabel="Back to Events"
        onAction={() => {
          void navigate('/events');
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
            to="/events"
            className="inline-flex items-center justify-center rounded-[2px] border border-heritage-border bg-heritage-surface px-4 py-2 text-sm font-medium text-heritage-ink hover:border-heritage-ink"
          >
            Back to Events
          </Link>
        </div>
      </div>
    );
  }

  const isSoldOut = event.availableSeats === 0;

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/events"
          className="font-mono text-xs uppercase tracking-wider text-heritage-muted hover:text-heritage-ink"
        >
          ← Back to Events
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="border border-heritage-border bg-heritage-surface p-6 sm:p-8 lg:col-span-8">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-xs uppercase tracking-widest text-heritage-muted">
              {event.eventCode}
            </span>
            <span className="font-mono text-xs text-heritage-muted">/</span>
            <span className="font-mono text-xs uppercase tracking-widest text-heritage-muted">
              {event.category}
            </span>
            {isSoldOut && (
              <span className="rounded-[2px] border border-heritage-error px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-heritage-error">
                Sold Out
              </span>
            )}
          </div>

          <h1 className="mt-3 font-serif text-3xl tracking-tight text-heritage-ink sm:text-4xl">
            {event.name}
          </h1>

          <div className="mt-6 border-t border-heritage-border pt-6">
            <h2 className="font-mono text-xs uppercase tracking-widest text-heritage-muted">
              About This Event
            </h2>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-heritage-ink">
              {event.description ?? 'No description provided.'}
            </p>
          </div>
        </section>

        <aside className="space-y-6 border border-heritage-border bg-heritage-surface p-6 lg:col-span-4">
          <h2 className="font-serif text-xl tracking-tight text-heritage-ink">
            Event Specifications
          </h2>

          <dl className="divide-y divide-heritage-border border-y border-heritage-border text-sm">
            <div className="py-3">
              <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
                Date &amp; Time
              </dt>
              <dd className="mt-1 font-mono text-xs text-heritage-ink">
                {formatEventDateTime(event.dateTime)}
              </dd>
            </div>
            <div className="py-3">
              <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
                Venue
              </dt>
              <dd className="mt-1 text-heritage-ink">{event.venue}</dd>
            </div>
            <div className="py-3">
              <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
                Ticket Price
              </dt>
              <dd className="mt-1 font-mono text-sm font-medium text-heritage-ink">
                {formatCurrency(event.ticketPrice)}
              </dd>
            </div>
            <div className="py-3">
              <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
                Availability
              </dt>
              <dd className="mt-1 font-mono text-xs text-heritage-ink">
                {event.availableSeats} / {event.totalCapacity} seats available
              </dd>
            </div>
          </dl>

          {isSoldOut ? (
            <Notice tone="error">This event is currently sold out.</Notice>
          ) : isAuthenticated ? (
            <div className="space-y-3">
              <Notice tone="info">Ticket booking opens in the next release.</Notice>
              <Button variant="primary" disabled className="w-full">
                Reserve Tickets
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-heritage-muted">
                Sign in to reserve tickets for this event.
              </p>
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  void navigate('/login', { state: { from: location } });
                }}
              >
                Sign In to Book Tickets
              </Button>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
