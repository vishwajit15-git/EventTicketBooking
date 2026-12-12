import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getBookingById } from '../api/bookings.api.js';
import { ApiClientError } from '../api/client.js';
import { useAuth } from '../auth/useAuth.js';
import { Button } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { Notice } from '../components/ui/Notice.js';
import type { BookingDTO } from '../types/api.js';
import { formatCurrency, formatEventDateTime, isValidUuid } from '../utils/format.js';

export function BookingConfirmationPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { token, logout } = useAuth();

  const [booking, setBooking] = useState<BookingDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  const loadBooking = useCallback(
    async (signal?: AbortSignal) => {
      if (!id || !isValidUuid(id)) {
        setNotFound(true);
        setIsLoading(false);
        return;
      }

      if (!token) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setNotFound(false);
      setFetchError(null);

      try {
        const result = await getBookingById(token, id, logout, signal);
        if (signal?.aborted) {
          return;
        }
        setBooking(result.data);
      } catch (err) {
        if (signal?.aborted) {
          return;
        }
        if (err instanceof ApiClientError && err.status === 401) {
          return;
        }
        if (err instanceof ApiClientError && (err.status === 404 || err.status === 400)) {
          setNotFound(true);
        } else if (err instanceof ApiClientError) {
          setFetchError(err.message);
        } else {
          setFetchError('Unable to load booking confirmation.');
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [id, token, logout],
  );

  useEffect(() => {
    setBooking(null);
    setNotFound(false);
    setFetchError(null);
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    void loadBooking(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadBooking, reloadCount]);

  if (isLoading || (booking !== null && booking.id !== id && !notFound && !fetchError)) {
    return (
      <div className="border border-heritage-border bg-heritage-surface p-8 font-mono text-xs uppercase tracking-widest text-heritage-muted">
        Loading booking confirmation...
      </div>
    );
  }

  if (notFound) {
    return (
      <EmptyState
        title="Booking Not Found"
        description="The requested booking does not exist or its identifier is invalid."
        actionLabel="My Bookings"
        onAction={() => {
          void navigate('/my-bookings');
        }}
      />
    );
  }

  if (fetchError || !booking) {
    return (
      <div className="space-y-4 border border-heritage-border bg-heritage-surface p-6">
        <Notice tone="error">{fetchError ?? 'Unable to load booking confirmation.'}</Notice>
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
            to="/my-bookings"
            className="inline-flex items-center justify-center rounded-[2px] border border-heritage-border bg-heritage-surface px-4 py-2 text-sm font-medium text-heritage-ink hover:border-heritage-ink"
          >
            My Bookings
          </Link>
        </div>
      </div>
    );
  }

  const isCancelled = booking.status === 'CANCELLED';

  return (
    <section className="mx-auto max-w-3xl space-y-6 border border-heritage-border bg-heritage-surface p-6 sm:p-8">
      <header className="border-b border-heritage-border pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-xs uppercase tracking-widest text-heritage-muted">
            Booking Confirmation
          </p>
          <span
            className={`rounded-[2px] border px-2.5 py-0.5 font-mono text-xs uppercase tracking-wider ${
              isCancelled
                ? 'border-heritage-error text-heritage-error'
                : 'border-heritage-accent text-heritage-accent'
            }`}
          >
            {booking.status}
          </span>
        </div>
        <h1 className="mt-2 font-serif text-3xl tracking-tight text-heritage-ink">
          {booking.event.name}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-xs text-heritage-muted">
          <span>Booking ID: {booking.id}</span>
          <span>·</span>
          <span>{booking.event.eventCode}</span>
        </div>
      </header>

      <dl className="grid grid-cols-1 gap-4 border-b border-heritage-border pb-6 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">Venue</dt>
          <dd className="mt-1 text-heritage-ink">{booking.event.venue}</dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
            Event Date &amp; Time
          </dt>
          <dd className="mt-1 font-mono text-xs text-heritage-ink">
            {formatEventDateTime(booking.event.dateTime)}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
            Tickets Reserved
          </dt>
          <dd className="mt-1 font-mono text-heritage-ink">{booking.quantity}</dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
            Unit Price at Booking
          </dt>
          <dd className="mt-1 font-mono text-heritage-ink">
            {formatCurrency(booking.ticketPriceAtBooking)}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
            Booking Total
          </dt>
          <dd className="mt-1 font-mono text-base font-medium text-heritage-ink">
            {formatCurrency(booking.totalPrice)}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
            Booked At
          </dt>
          <dd className="mt-1 font-mono text-xs text-heritage-ink">
            {formatEventDateTime(booking.bookedAt)}
          </dd>
        </div>
        {booking.cancelledAt && (
          <div>
            <dt className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
              Cancelled At
            </dt>
            <dd className="mt-1 font-mono text-xs text-heritage-error">
              {formatEventDateTime(booking.cancelledAt)}
            </dd>
          </div>
        )}
      </dl>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          to="/my-bookings"
          className="inline-flex items-center justify-center rounded-[2px] border border-heritage-accent bg-heritage-accent px-4 py-2 text-sm font-medium text-heritage-surface transition-colors duration-150 hover:bg-heritage-accent-hover"
        >
          My Bookings
        </Link>
        <Link
          to="/events"
          className="inline-flex items-center justify-center rounded-[2px] border border-heritage-border bg-heritage-surface px-4 py-2 text-sm font-medium text-heritage-ink transition-colors duration-150 hover:border-heritage-ink"
        >
          Browse Events
        </Link>
      </div>
    </section>
  );
}
