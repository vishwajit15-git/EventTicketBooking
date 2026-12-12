import { useCallback, useEffect, useMemo, useState, type SyntheticEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiClientError } from '../api/client.js';
import { listPublicEvents } from '../api/events.api.js';
import { Button } from '../components/ui/Button.js';
import { EmptyState } from '../components/ui/EmptyState.js';
import { FormField, HERITAGE_INPUT_CLASS } from '../components/ui/FormField.js';
import { Notice } from '../components/ui/Notice.js';
import { Pagination } from '../components/ui/Pagination.js';
import type { EventDTO, EventListFilters, PaginationMeta } from '../types/api.js';
import {
  formatCurrency,
  formatEventDateTime,
  toEndOfDayIso,
  toStartOfDayIso,
} from '../utils/format.js';

interface FilterDraft {
  name: string;
  venue: string;
  category: string;
  startDate: string;
  endDate: string;
  minPrice: string;
  maxPrice: string;
}

function readDraftFromParams(params: URLSearchParams): FilterDraft {
  return {
    name: params.get('name') ?? '',
    venue: params.get('venue') ?? '',
    category: params.get('category') ?? '',
    startDate: params.get('startDate') ?? '',
    endDate: params.get('endDate') ?? '',
    minPrice: params.get('minPrice') ?? '',
    maxPrice: params.get('maxPrice') ?? '',
  };
}

function readPageFromParams(params: URLSearchParams): number {
  const raw = Number(params.get('page') ?? '1');
  return Number.isInteger(raw) && raw >= 1 ? raw : 1;
}

function validateDraft(draft: FilterDraft): string | null {
  if (draft.startDate && draft.endDate && draft.startDate > draft.endDate) {
    return 'Start date cannot be after end date.';
  }

  const minVal = draft.minPrice.trim() !== '' ? Number(draft.minPrice) : undefined;
  const maxVal = draft.maxPrice.trim() !== '' ? Number(draft.maxPrice) : undefined;

  if (minVal !== undefined && (!Number.isFinite(minVal) || minVal < 0)) {
    return 'Minimum price must be 0 or greater.';
  }
  if (maxVal !== undefined && (!Number.isFinite(maxVal) || maxVal < 0)) {
    return 'Maximum price must be 0 or greater.';
  }
  if (minVal !== undefined && maxVal !== undefined && minVal > maxVal) {
    return 'Minimum price cannot exceed maximum price.';
  }

  return null;
}

function buildApiFilters(draft: FilterDraft, page: number): EventListFilters {
  const filters: EventListFilters = { page, limit: 20 };

  if (draft.name.trim()) filters.name = draft.name.trim();
  if (draft.venue.trim()) filters.venue = draft.venue.trim();
  if (draft.category.trim()) filters.category = draft.category.trim();
  if (draft.startDate) filters.startDate = toStartOfDayIso(draft.startDate);
  if (draft.endDate) filters.endDate = toEndOfDayIso(draft.endDate);
  if (draft.minPrice.trim() !== '') filters.minPrice = Number(draft.minPrice);
  if (draft.maxPrice.trim() !== '') filters.maxPrice = Number(draft.maxPrice);

  return filters;
}

export function EventsListPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeDraft = useMemo(() => readDraftFromParams(searchParams), [searchParams]);
  const currentPage = useMemo(() => readPageFromParams(searchParams), [searchParams]);

  const [draft, setDraft] = useState<FilterDraft>(activeDraft);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [events, setEvents] = useState<EventDTO[]>([]);
  const [meta, setMeta] = useState<PaginationMeta>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  useEffect(() => {
    setDraft(activeDraft);
  }, [activeDraft]);

  const hasActiveFilters = Boolean(
    activeDraft.name ||
    activeDraft.venue ||
    activeDraft.category ||
    activeDraft.startDate ||
    activeDraft.endDate ||
    activeDraft.minPrice ||
    activeDraft.maxPrice,
  );

  const loadEvents = useCallback(
    async (signal?: AbortSignal) => {
      const rangeError = validateDraft(activeDraft);
      if (rangeError) {
        setValidationError(rangeError);
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      setFetchError(null);
      try {
        const result = await listPublicEvents(buildApiFilters(activeDraft, currentPage), signal);
        if (signal?.aborted) {
          return;
        }
        setEvents(result.data);
        setMeta(result.meta);
      } catch (err) {
        if (signal?.aborted) {
          return;
        }
        if (err instanceof ApiClientError) {
          setFetchError(err.message);
        } else {
          setFetchError('Unable to load upcoming events.');
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [activeDraft, currentPage],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadEvents(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadEvents, reloadCount]);

  function handleApplyFilters(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const error = validateDraft(draft);
    setValidationError(error);
    if (error) {
      return;
    }

    const nextParams = new URLSearchParams();
    if (draft.name.trim()) nextParams.set('name', draft.name.trim());
    if (draft.venue.trim()) nextParams.set('venue', draft.venue.trim());
    if (draft.category.trim()) nextParams.set('category', draft.category.trim());
    if (draft.startDate) nextParams.set('startDate', draft.startDate);
    if (draft.endDate) nextParams.set('endDate', draft.endDate);
    if (draft.minPrice.trim() !== '') nextParams.set('minPrice', draft.minPrice.trim());
    if (draft.maxPrice.trim() !== '') nextParams.set('maxPrice', draft.maxPrice.trim());
    nextParams.set('page', '1');
    setSearchParams(nextParams);
  }

  function handleResetFilters() {
    setValidationError(null);
    setSearchParams(new URLSearchParams());
  }

  function handlePageChange(nextPage: number) {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('page', String(nextPage));
    setSearchParams(nextParams);
  }

  return (
    <div className="space-y-8">
      <header className="border-b border-heritage-border pb-6">
        <p className="font-mono text-xs uppercase tracking-widest text-heritage-muted">
          Public Programme
        </p>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-4">
          <h1 className="font-serif text-3xl tracking-tight text-heritage-ink sm:text-4xl">
            Event Ticket Booking System
          </h1>
          {!isLoading && !fetchError && (
            <p className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
              {meta.total} upcoming {meta.total === 1 ? 'event' : 'events'}
            </p>
          )}
        </div>
      </header>

      <section
        aria-label="Filter upcoming events"
        className="border border-heritage-border bg-heritage-surface p-5 sm:p-6"
      >
        <form noValidate onSubmit={handleApplyFilters} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <FormField id="filter-name" label="Event Name">
              <input
                id="filter-name"
                type="text"
                placeholder="Search title..."
                value={draft.name}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, name: e.target.value }));
                }}
                className={HERITAGE_INPUT_CLASS}
              />
            </FormField>

            <FormField id="filter-venue" label="Venue">
              <input
                id="filter-venue"
                type="text"
                placeholder="All venues"
                value={draft.venue}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, venue: e.target.value }));
                }}
                className={HERITAGE_INPUT_CLASS}
              />
            </FormField>

            <FormField id="filter-category" label="Category">
              <input
                id="filter-category"
                type="text"
                placeholder="All categories"
                value={draft.category}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, category: e.target.value }));
                }}
                className={HERITAGE_INPUT_CLASS}
              />
            </FormField>

            <div className="grid grid-cols-2 gap-3">
              <FormField id="filter-min-price" label="Min Price">
                <input
                  id="filter-min-price"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0"
                  value={draft.minPrice}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, minPrice: e.target.value }));
                  }}
                  className={HERITAGE_INPUT_CLASS}
                />
              </FormField>

              <FormField id="filter-max-price" label="Max Price">
                <input
                  id="filter-max-price"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Any"
                  value={draft.maxPrice}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, maxPrice: e.target.value }));
                  }}
                  className={HERITAGE_INPUT_CLASS}
                />
              </FormField>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4 border-t border-heritage-border pt-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField id="filter-start-date" label="Start Date">
                <input
                  id="filter-start-date"
                  type="date"
                  value={draft.startDate}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, startDate: e.target.value }));
                  }}
                  className={HERITAGE_INPUT_CLASS}
                />
              </FormField>

              <FormField id="filter-end-date" label="End Date">
                <input
                  id="filter-end-date"
                  type="date"
                  value={draft.endDate}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, endDate: e.target.value }));
                  }}
                  className={HERITAGE_INPUT_CLASS}
                />
              </FormField>
            </div>

            <div className="flex items-center gap-3">
              <Button type="button" variant="secondary" onClick={handleResetFilters}>
                Reset
              </Button>
              <Button type="submit" variant="primary">
                Apply Filters
              </Button>
            </div>
          </div>

          {validationError && <Notice tone="error">{validationError}</Notice>}
        </form>
      </section>

      {isLoading ? (
        <div className="border border-heritage-border bg-heritage-surface p-8 font-mono text-xs uppercase tracking-widest text-heritage-muted">
          Loading upcoming events...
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
          title={
            hasActiveFilters
              ? 'No upcoming events match your filters.'
              : 'No upcoming events scheduled.'
          }
          description={
            hasActiveFilters
              ? 'Adjust or reset your search criteria to view available events.'
              : 'Check back soon for newly announced dates.'
          }
          actionLabel={hasActiveFilters ? 'Reset Filters' : undefined}
          onAction={hasActiveFilters ? handleResetFilters : undefined}
        />
      ) : (
        <div className="space-y-6">
          <div className="divide-y divide-heritage-border border border-heritage-border bg-heritage-surface">
            {events.map((item) => {
              const isSoldOut = item.availableSeats === 0;
              return (
                <article
                  key={item.id}
                  className="grid grid-cols-1 gap-4 p-5 transition-colors duration-150 sm:p-6 md:grid-cols-12 md:items-center"
                >
                  <div className="space-y-1 md:col-span-3">
                    <p className="font-mono text-xs uppercase tracking-wider text-heritage-muted">
                      {item.eventCode} · {item.category}
                    </p>
                    <p className="font-mono text-xs text-heritage-ink">
                      {formatEventDateTime(item.dateTime)}
                    </p>
                  </div>

                  <div className="space-y-1 md:col-span-5">
                    <h2 className="font-serif text-xl tracking-tight text-heritage-ink">
                      <Link
                        to={`/events/${item.id}`}
                        className="hover:underline hover:underline-offset-4"
                      >
                        {item.name}
                      </Link>
                    </h2>
                    <p className="text-sm text-heritage-muted">{item.venue}</p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 md:col-span-4 md:justify-end">
                    <div className="text-left md:text-right">
                      <p className="font-mono text-sm font-medium text-heritage-ink">
                        {formatCurrency(item.ticketPrice)}
                      </p>
                      {isSoldOut ? (
                        <span className="mt-1 inline-block rounded-[2px] border border-heritage-error px-2 py-0.5 font-mono text-[11px] uppercase tracking-wider text-heritage-error">
                          Sold Out
                        </span>
                      ) : (
                        <p className="font-mono text-xs text-heritage-muted">
                          {item.availableSeats} / {item.totalCapacity} seats
                        </p>
                      )}
                    </div>

                    <Link
                      to={`/events/${item.id}`}
                      className="inline-flex items-center justify-center rounded-[2px] border border-heritage-border bg-heritage-surface px-4 py-2 text-sm font-medium text-heritage-ink transition-colors duration-150 hover:border-heritage-ink"
                    >
                      View Event
                    </Link>
                  </div>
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
