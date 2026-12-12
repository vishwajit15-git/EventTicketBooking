import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { createBooking } from '../api/bookings.api.js';
import { ApiClientError } from '../api/client.js';
import { getPublicEvent } from '../api/events.api.js';
import { useAuth } from '../auth/useAuth.js';
import { Button } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { FormField, HERITAGE_INPUT_CLASS } from '../components/ui/FormField.js';
import { Notice } from '../components/ui/Notice.js';
import type { EventDTO } from '../types/api.js';
import { formatCurrency, formatEventDateTime, isValidUuid } from '../utils/format.js';

const MAX_BOOKING_QUANTITY = 1_000_000;

function parseValidQuantity(raw: string, maxAvailable: number): { value?: number; error?: string } {
  const trimmed = raw.trim();
  const maxAllowed = Math.min(maxAvailable, MAX_BOOKING_QUANTITY);

  if (!/^\d+$/.test(trimmed)) {
    return { error: `Enter a whole number of tickets between 1 and ${String(maxAllowed)}.` };
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { error: 'Ticket quantity must be at least 1.' };
  }

  if (parsed > maxAllowed) {
    return {
      error: `Only ${String(maxAllowed)} ${maxAllowed === 1 ? 'seat is' : 'seats are'} available for booking.`,
    };
  }

  return { value: parsed };
}

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { token, isAuthenticated, logout } = useAuth();

  const [event, setEvent] = useState<EventDTO | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  const [quantityInput, setQuantityInput] = useState('1');
  const [step, setStep] = useState<'select' | 'review'>('select');
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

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
    setStep('select');
    setQuantityInput('1');
    setBookingError(null);
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    void loadEvent(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadEvent, reloadCount]);

  function handleUnauthorized() {
    logout();
    void navigate('/login', { replace: true, state: { from: location } });
  }

  function handleReviewBooking() {
    if (!event) {
      return;
    }

    const { error } = parseValidQuantity(quantityInput, event.availableSeats);
    if (error) {
      setBookingError(error);
      return;
    }

    setBookingError(null);
    setStep('review');
  }

  async function handleConfirmBooking() {
    if (!event || !token || isSubmitting) {
      return;
    }

    const { value: quantity, error } = parseValidQuantity(quantityInput, event.availableSeats);
    if (error || quantity === undefined) {
      setBookingError(error ?? 'Invalid ticket quantity.');
      setStep('select');
      return;
    }

    setIsSubmitting(true);
    setBookingError(null);

    try {
      const created = await createBooking(
        token,
        { eventId: event.id, quantity },
        handleUnauthorized,
      );
      void navigate(`/bookings/${created.data.id}/confirmation`);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return;
      }

      if (err instanceof ApiClientError) {
        setBookingError(err.message);
        if (err.code === 'INSUFFICIENT_SEATS' || err.code === 'EVENT_ALREADY_STARTED') {
          setStep('select');
          setReloadCount((prev) => prev + 1);
        }
      } else {
        setBookingError('Unable to complete booking. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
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
  const hasStarted = new Date(event.dateTime).getTime() <= Date.now();
  const maxQuantity = Math.min(event.availableSeats, MAX_BOOKING_QUANTITY);
  const parsedQuantity = parseValidQuantity(quantityInput, event.availableSeats).value;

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

          {bookingError && <Notice tone="error">{bookingError}</Notice>}

          {isSoldOut ? (
            <Notice tone="error">This event is currently sold out.</Notice>
          ) : hasStarted ? (
            <Notice tone="error">Booking is closed because this event has already started.</Notice>
          ) : !isAuthenticated ? (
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
          ) : step === 'select' ? (
            <div className="space-y-4">
              <FormField
                id="booking-quantity"
                label="Ticket Quantity"
                hint={`1 to ${String(maxQuantity)} tickets`}
              >
                <input
                  id="booking-quantity"
                  type="number"
                  min={1}
                  max={maxQuantity}
                  step={1}
                  value={quantityInput}
                  onChange={(e) => {
                    setQuantityInput(e.target.value);
                  }}
                  className={HERITAGE_INPUT_CLASS}
                />
              </FormField>

              {parsedQuantity !== undefined && (
                <div className="flex items-baseline justify-between border-t border-heritage-border pt-3 text-sm">
                  <span className="text-heritage-muted">Estimated Total</span>
                  <span className="font-mono font-medium text-heritage-ink">
                    {formatCurrency(event.ticketPrice * parsedQuantity)}
                  </span>
                </div>
              )}

              <Button variant="primary" className="w-full" onClick={handleReviewBooking}>
                Review Booking
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2 border border-heritage-border bg-heritage-bg p-4 text-sm">
                <p className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
                  Booking Summary
                </p>
                <p className="font-medium text-heritage-ink">{event.name}</p>
                <p className="font-mono text-xs text-heritage-muted">
                  {formatEventDateTime(event.dateTime)}
                </p>
                <div className="flex justify-between border-t border-heritage-border pt-2 font-mono text-xs">
                  <span>
                    {parsedQuantity} × {formatCurrency(event.ticketPrice)}
                  </span>
                  <span className="font-medium text-heritage-ink">
                    {parsedQuantity !== undefined
                      ? formatCurrency(event.ticketPrice * parsedQuantity)
                      : '—'}
                  </span>
                </div>
                <p className="text-[11px] text-heritage-muted">
                  Estimated total. Final price and availability are confirmed on submission.
                </p>
              </div>

              <div className="flex gap-3">
                <Button
                  variant="secondary"
                  disabled={isSubmitting}
                  className="flex-1"
                  onClick={() => {
                    setBookingError(null);
                    setStep('select');
                  }}
                >
                  Back
                </Button>
                <Button
                  variant="primary"
                  disabled={isSubmitting}
                  className="flex-1"
                  onClick={() => {
                    void handleConfirmBooking();
                  }}
                >
                  {isSubmitting ? 'Confirming...' : 'Confirm Booking'}
                </Button>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
