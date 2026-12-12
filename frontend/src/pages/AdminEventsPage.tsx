import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiClientError } from '../api/client.js';
import { addAdminEventSeats, deleteAdminEvent, listAdminEvents } from '../api/events.api.js';
import { useAuth } from '../auth/useAuth.js';
import { Button } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { FormField, HERITAGE_INPUT_CLASS } from '../components/ui/FormField.js';
import { Notice } from '../components/ui/Notice.js';
import { Pagination } from '../components/ui/Pagination.js';
import type { EventDTO, PaginationMeta } from '../types/api.js';
import { formatCurrency, formatEventDateTime } from '../utils/format.js';

const PAGE_LIMIT = 20;
const MAX_SEATS_TO_ADD = 1_000_000;

function readPageFromParams(params: URLSearchParams): number {
  const raw = Number(params.get('page') ?? '1');
  return Number.isInteger(raw) && raw >= 1 ? raw : 1;
}

function parseSeatsToAdd(raw: string): { value?: number; error?: string } {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return {
      error: `Enter a whole number of seats between 1 and ${MAX_SEATS_TO_ADD.toLocaleString('en-IN')}.`,
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_SEATS_TO_ADD) {
    return {
      error: `Seats to add must be between 1 and ${MAX_SEATS_TO_ADD.toLocaleString('en-IN')}.`,
    };
  }
  return { value: parsed };
}

export function AdminEventsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { token, logout } = useAuth();

  const currentPage = useMemo(() => readPageFromParams(searchParams), [searchParams]);

  const [events, setEvents] = useState<EventDTO[]>([]);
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
  const [reloadCount, setReloadCount] = useState(0);

  const [addingSeatsEventId, setAddingSeatsEventId] = useState<string | null>(null);
  const [seatsInput, setSeatsInput] = useState('');
  const [seatsValidationError, setSeatsValidationError] = useState<string | null>(null);
  const [isSubmittingSeats, setIsSubmittingSeats] = useState(false);

  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);
  const [isSubmittingDelete, setIsSubmittingDelete] = useState(false);

  const handleUnauthorized = useCallback(() => {
    logout();
    void navigate('/login', { replace: true, state: { from: location } });
  }, [logout, navigate, location]);

  const loadEvents = useCallback(
    async (signal?: AbortSignal) => {
      if (!token) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setFetchError(null);

      try {
        const result = await listAdminEvents(
          token,
          { page: currentPage, limit: PAGE_LIMIT },
          handleUnauthorized,
          signal,
        );
        if (signal?.aborted) {
          return;
        }
        if (result.data.length === 0 && currentPage > 1 && currentPage > result.meta.totalPages) {
          const targetPage = Math.max(1, result.meta.totalPages);
          setSearchParams(
            (prev) => {
              const nextParams = new URLSearchParams(prev);
              nextParams.set('page', String(targetPage));
              return nextParams;
            },
            { replace: true },
          );
          return;
        }
        setEvents(result.data);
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
          setFetchError('Unable to load events.');
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [token, currentPage, handleUnauthorized, setSearchParams],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadEvents(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadEvents, reloadCount]);

  function handlePageChange(nextPage: number) {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('page', String(nextPage));
    setAddingSeatsEventId(null);
    setDeletingEventId(null);
    setActionError(null);
    setActionSuccess(null);
    setSearchParams(nextParams);
  }

  async function handleConfirmAddSeats(eventItem: EventDTO) {
    if (!token || isSubmittingSeats) {
      return;
    }

    const parsed = parseSeatsToAdd(seatsInput);
    if (parsed.error || parsed.value === undefined) {
      setSeatsValidationError(parsed.error ?? 'Invalid seats value.');
      return;
    }

    setSeatsValidationError(null);
    setActionError(null);
    setActionSuccess(null);
    setIsSubmittingSeats(true);

    try {
      const result = await addAdminEventSeats(
        token,
        eventItem.id,
        parsed.value,
        handleUnauthorized,
      );
      setEvents((prev) => prev.map((item) => (item.id === eventItem.id ? result.data : item)));
      setAddingSeatsEventId(null);
      setSeatsInput('');
      setActionSuccess(
        `Added ${String(parsed.value)} seats to ${result.data.name}. Total capacity is now ${String(result.data.totalCapacity)}.`,
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return;
      }
      if (err instanceof ApiClientError) {
        setActionError(err.message);
        if (err.status === 404) {
          setAddingSeatsEventId(null);
          await loadEvents();
        }
      } else {
        setActionError('Unable to add seats. Please try again.');
      }
    } finally {
      setIsSubmittingSeats(false);
    }
  }

  async function handleConfirmDelete(eventItem: EventDTO) {
    if (!token || isSubmittingDelete) {
      return;
    }

    setActionError(null);
    setActionSuccess(null);
    setIsSubmittingDelete(true);

    try {
      await deleteAdminEvent(token, eventItem.id, handleUnauthorized);
      setDeletingEventId(null);
      setActionSuccess(`Deleted ${eventItem.name}.`);
      await loadEvents();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return;
      }
      if (err instanceof ApiClientError) {
        setActionError(err.message);
        if (err.code === 'EVENT_HAS_BOOKINGS') {
          setDeletingEventId(null);
        } else if (err.status === 404) {
          setDeletingEventId(null);
          await loadEvents();
        }
      } else {
        setActionError('Unable to delete event. Please try again.');
      }
    } finally {
      setIsSubmittingDelete(false);
    }
  }

  const nowMs = Date.now();

  return (
    <div className="space-y-8">
      <header className="border-b border-heritage-border pb-6">
        <p className="font-mono text-xs uppercase tracking-widest text-heritage-muted">
          Administration
        </p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-serif text-3xl tracking-tight text-heritage-ink sm:text-4xl">
              Admin Events
            </h1>
            {!isLoading && !fetchError && (
              <p className="mt-1 font-mono text-xs uppercase tracking-wider text-heritage-muted">
                {meta.total} {meta.total === 1 ? 'event' : 'events'} total
              </p>
            )}
          </div>
          <Link
            to="/admin/events/new"
            className="inline-flex items-center justify-center rounded-[2px] border border-heritage-accent bg-heritage-accent px-4 py-2 text-sm font-medium text-heritage-surface transition-colors duration-150 hover:bg-heritage-accent-hover"
          >
            Create Event
          </Link>
        </div>
      </header>

      {actionError && <Notice tone="error">{actionError}</Notice>}
      {actionSuccess && <Notice tone="success">{actionSuccess}</Notice>}

      {isLoading ? (
        <div className="border border-heritage-border bg-heritage-surface p-8 font-mono text-xs uppercase tracking-widest text-heritage-muted">
          Loading events...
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
      ) : events.length === 0 ? (
        <EmptyState
          title="No events found."
          description="Create an event to publish it to the public ledger."
          actionLabel="Create Event"
          onAction={() => {
            void navigate('/admin/events/new');
          }}
        />
      ) : (
        <div className="space-y-6">
          <div className="divide-y divide-heritage-border border border-heritage-border bg-heritage-surface">
            {events.map((item) => {
              const isPast = new Date(item.dateTime).getTime() <= nowMs;
              const isSoldOut = item.availableSeats === 0;
              const isAddingSeats = addingSeatsEventId === item.id;
              const isDeleting = deletingEventId === item.id;
              const previewSeats = parseSeatsToAdd(seatsInput).value;

              return (
                <article key={item.id} className="space-y-4 p-5 sm:p-6">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-12 md:items-center">
                    <div className="space-y-1.5 md:col-span-4">
                      <p className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
                        {item.eventCode} · {item.category}
                      </p>
                      <p className="font-mono text-xs text-heritage-ink">
                        {formatEventDateTime(item.dateTime)}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <span
                          className={`rounded-[2px] border px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider ${
                            isPast
                              ? 'border-heritage-border text-heritage-muted'
                              : 'border-heritage-accent text-heritage-accent'
                          }`}
                        >
                          {isPast ? 'Past' : 'Upcoming'}
                        </span>
                        {isSoldOut && (
                          <span className="rounded-[2px] border border-heritage-error px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-heritage-error">
                            Sold Out
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1 md:col-span-4">
                      <h2 className="font-serif text-xl tracking-tight text-heritage-ink">
                        {item.name}
                      </h2>
                      <p className="text-sm text-heritage-muted">{item.venue}</p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 md:col-span-4 md:justify-end">
                      <div className="text-left md:text-right">
                        <p className="font-mono text-sm font-medium text-heritage-ink">
                          {formatCurrency(item.ticketPrice)}
                        </p>
                        <p className="font-mono text-xs text-heritage-muted">
                          {item.availableSeats} / {item.totalCapacity} seats
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/admin/events/${item.id}/edit`}
                          className="inline-flex items-center justify-center rounded-[2px] border border-heritage-border bg-heritage-surface px-3 py-2 text-xs font-medium text-heritage-ink transition-colors duration-150 hover:border-heritage-ink"
                        >
                          Edit
                        </Link>
                        <Button
                          variant="secondary"
                          disabled={isSubmittingSeats || isSubmittingDelete}
                          onClick={() => {
                            setActionError(null);
                            setActionSuccess(null);
                            setDeletingEventId(null);
                            setSeatsValidationError(null);
                            setSeatsInput('');
                            setAddingSeatsEventId(item.id);
                          }}
                        >
                          Add Seats
                        </Button>
                        <Button
                          variant="danger"
                          disabled={isSubmittingSeats || isSubmittingDelete}
                          onClick={() => {
                            setActionError(null);
                            setActionSuccess(null);
                            setAddingSeatsEventId(null);
                            setDeletingEventId(item.id);
                          }}
                        >
                          Delete
                        </Button>
                      </div>
                    </div>
                  </div>

                  {isAddingSeats && (
                    <div className="space-y-3 border border-heritage-border bg-heritage-bg p-4">
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-end">
                        <div className="sm:col-span-5">
                          <FormField id={`add-seats-${item.id}`} label="Seats to Add">
                            <input
                              id={`add-seats-${item.id}`}
                              type="number"
                              min={1}
                              max={MAX_SEATS_TO_ADD}
                              step={1}
                              value={seatsInput}
                              disabled={isSubmittingSeats}
                              onChange={(e) => {
                                setSeatsInput(e.target.value);
                              }}
                              className={HERITAGE_INPUT_CLASS}
                            />
                          </FormField>
                        </div>
                        <div className="sm:col-span-7">
                          {previewSeats !== undefined && (
                            <p className="font-mono text-xs text-heritage-ink">
                              Projected capacity: {item.totalCapacity + previewSeats} total (
                              {item.availableSeats + previewSeats} available)
                            </p>
                          )}
                        </div>
                      </div>
                      {seatsValidationError && <Notice tone="error">{seatsValidationError}</Notice>}
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <Button
                          variant="secondary"
                          disabled={isSubmittingSeats}
                          onClick={() => {
                            setAddingSeatsEventId(null);
                            setSeatsValidationError(null);
                          }}
                        >
                          Cancel
                        </Button>
                        <Button
                          variant="primary"
                          disabled={isSubmittingSeats}
                          onClick={() => {
                            void handleConfirmAddSeats(item);
                          }}
                        >
                          {isSubmittingSeats ? 'Adding...' : 'Confirm Seats'}
                        </Button>
                      </div>
                    </div>
                  )}

                  {isDeleting && (
                    <div className="flex flex-wrap items-center justify-between gap-3 border border-heritage-border bg-heritage-bg p-4">
                      <p className="text-sm text-heritage-ink">
                        Delete event <span className="font-medium">{item.name}</span>? Events with
                        bookings cannot be deleted.
                      </p>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          disabled={isSubmittingDelete}
                          onClick={() => {
                            setDeletingEventId(null);
                          }}
                        >
                          Keep Event
                        </Button>
                        <Button
                          variant="danger"
                          disabled={isSubmittingDelete}
                          onClick={() => {
                            void handleConfirmDelete(item);
                          }}
                        >
                          {isSubmittingDelete ? 'Deleting...' : 'Confirm Delete'}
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
