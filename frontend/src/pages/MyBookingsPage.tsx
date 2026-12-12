import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { cancelBooking, listMyBookings } from '../api/bookings.api.js';
import { ApiClientError } from '../api/client.js';
import { useAuth } from '../auth/useAuth.js';
import { Button } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { Notice } from '../components/ui/Notice.js';
import { Pagination } from '../components/ui/Pagination.js';
import type { BookingDTO, PaginationMeta } from '../types/api.js';
import { formatCurrency, formatEventDateTime } from '../utils/format.js';

const PAGE_LIMIT = 20;

function readPageFromParams(params: URLSearchParams): number {
  const raw = Number(params.get('page') ?? '1');
  return Number.isInteger(raw) && raw >= 1 ? raw : 1;
}

export function MyBookingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { token, logout } = useAuth();

  const currentPage = useMemo(() => readPageFromParams(searchParams), [searchParams]);

  const [bookings, setBookings] = useState<BookingDTO[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [confirmingBookingId, setConfirmingBookingId] = useState<string | null>(null);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  const loadBookings = useCallback(
    async (signal?: AbortSignal) => {
      if (!token) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setFetchError(null);

      try {
        const result = await listMyBookings(
          token,
          { page: currentPage, limit: PAGE_LIMIT },
          logout,
          signal,
        );
        if (signal?.aborted) {
          return;
        }
        setBookings(result.data);
        setMeta(result.meta);
      } catch (err) {
        if (signal?.aborted) {
          return;
        }
        if (err instanceof ApiClientError && err.status === 401) {
          return;
        }
        if (err instanceof ApiClientError) {
          setFetchError(err.message);
        } else {
          setFetchError('Unable to load your bookings.');
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [token, currentPage, logout],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadBookings(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadBookings, reloadCount]);

  function handlePageChange(nextPage: number) {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('page', String(nextPage));
    setConfirmingBookingId(null);
    setActionError(null);
    setActionSuccess(null);
    setSearchParams(nextParams);
  }

  async function handleConfirmCancellation(bookingId: string) {
    if (!token || cancellingBookingId !== null) {
      return;
    }

    setCancellingBookingId(bookingId);
    setActionError(null);
    setActionSuccess(null);

    try {
      const result = await cancelBooking(token, bookingId, logout);
      setBookings((prev) => prev.map((item) => (item.id === bookingId ? result.data : item)));
      setConfirmingBookingId(null);
      setActionSuccess('Booking cancelled and seats released.');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return;
      }

      if (err instanceof ApiClientError) {
        if (err.code === 'EVENT_ALREADY_STARTED') {
          setActionError('Cannot cancel booking because the event has already started.');
        } else {
          setActionError(err.message);
        }
        if (err.code === 'BOOKING_ALREADY_CANCELLED' || err.code === 'EVENT_ALREADY_STARTED') {
          setConfirmingBookingId(null);
          await loadBookings();
        } else if (err.status === 403) {
          setConfirmingBookingId(null);
        }
      } else {
        setActionError('Unable to cancel booking. Please try again.');
      }
    } finally {
      setCancellingBookingId(null);
    }
  }

  return (
    <div className="space-y-8">
      <header className="border-b border-heritage-border pb-6">
        <p className="font-mono text-xs uppercase tracking-widest text-heritage-muted">
          Account Ledger
        </p>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-4">
          <h1 className="font-serif text-3xl tracking-tight text-heritage-ink sm:text-4xl">
            My Bookings
          </h1>
          {!isLoading && !fetchError && (
            <p className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
              {meta.total} {meta.total === 1 ? 'booking' : 'bookings'}
            </p>
          )}
        </div>
      </header>

      {actionError && <Notice tone="error">{actionError}</Notice>}
      {actionSuccess && <Notice tone="success">{actionSuccess}</Notice>}

      {isLoading ? (
        <div className="border border-heritage-border bg-heritage-surface p-8 font-mono text-xs uppercase tracking-widest text-heritage-muted">
          Loading your bookings...
        </div>
      ) : fetchError ? (
        <div className="space-y-4 border border-heritage-border bg-heritage-surface p-6">
          <Notice tone="error">{fetchError}</Notice>
          <Button
            variant="secondary"
            onClick={() => {
              setReloadCount((prev) => prev + 1);
            }}
          >
            Retry
          </Button>
        </div>
      ) : bookings.length === 0 ? (
        <EmptyState
          title="No bookings yet."
          description="Reserve tickets for an upcoming event to view your booking ledger here."
          actionLabel="Browse Events"
          onAction={() => {
            void navigate('/events');
          }}
        />
      ) : (
        <div className="space-y-6">
          <div className="divide-y divide-heritage-border border border-heritage-border bg-heritage-surface">
            {bookings.map((booking) => {
              const isCancelled = booking.status === 'CANCELLED';
              const isConfirming = confirmingBookingId === booking.id;
              const isCancelling = cancellingBookingId === booking.id;

              return (
                <article key={booking.id} className="space-y-4 p-5 sm:p-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-center">
                    <div className="space-y-1 md:col-span-4">
                      <p className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
                        {booking.event.eventCode} · {booking.event.category}
                      </p>
                      <p className="font-mono text-xs text-heritage-ink">
                        Event: {formatEventDateTime(booking.event.dateTime)}
                      </p>
                      <p className="font-mono text-[11px] text-heritage-muted">
                        Booked: {formatEventDateTime(booking.bookedAt)}
                      </p>
                    </div>

                    <div className="space-y-1.5 md:col-span-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-serif text-xl tracking-tight text-heritage-ink">
                          <Link
                            to={`/events/${booking.event.id}`}
                            className="hover:underline hover:underline-offset-4"
                          >
                            {booking.event.name}
                          </Link>
                        </h2>
                        <span
                          className={`rounded-[2px] border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${
                            isCancelled
                              ? 'border-heritage-error text-heritage-error'
                              : 'border-heritage-accent text-heritage-accent'
                          }`}
                        >
                          {booking.status}
                        </span>
                      </div>
                      <p className="text-sm text-heritage-muted">{booking.event.venue}</p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 md:col-span-4 md:justify-end">
                      <div className="text-left md:text-right">
                        <p className="font-mono text-xs text-heritage-muted">
                          {booking.quantity} × {formatCurrency(booking.ticketPriceAtBooking)}
                        </p>
                        <p className="font-mono text-sm font-medium text-heritage-ink">
                          {formatCurrency(booking.totalPrice)}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/bookings/${booking.id}/confirmation`}
                          className="inline-flex items-center justify-center rounded-[2px] border border-heritage-border bg-heritage-surface px-3 py-2 text-xs font-medium text-heritage-ink transition-colors duration-150 hover:border-heritage-ink"
                        >
                          Confirmation
                        </Link>
                        {booking.canCancel && !isConfirming && (
                          <Button
                            variant="secondary"
                            disabled={cancellingBookingId !== null}
                            onClick={() => {
                              setActionError(null);
                              setActionSuccess(null);
                              setConfirmingBookingId(booking.id);
                            }}
                          >
                            Cancel Booking
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  {isConfirming && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border border-heritage-border bg-heritage-bg p-4">
                      <p className="text-sm text-heritage-ink">
                        Cancel this booking for {booking.quantity}{' '}
                        {booking.quantity === 1 ? 'ticket' : 'tickets'}?
                      </p>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          disabled={isCancelling}
                          onClick={() => {
                            setConfirmingBookingId(null);
                          }}
                        >
                          Keep Booking
                        </Button>
                        <Button
                          variant="danger"
                          disabled={isCancelling}
                          onClick={() => {
                            void handleConfirmCancellation(booking.id);
                          }}
                        >
                          {isCancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                        </Button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          <Pagination
            page={meta.page}
            totalPages={meta.totalPages}
            total={meta.total}
            onPageChange={handlePageChange}
          />
        </div>
      )}
    </div>
  );
}
