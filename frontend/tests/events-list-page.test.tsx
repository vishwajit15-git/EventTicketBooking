import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventsListPage } from '../src/pages/EventsListPage.js';
import type { EventDTO } from '../src/types/api.js';

const SAMPLE_EVENTS: EventDTO[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    eventCode: 'CHAMBER-01',
    name: 'Winter Chamber Concert',
    description: 'An evening of chamber music.',
    venue: 'Symphony Hall',
    category: 'Music',
    dateTime: '2026-12-20T19:30:00.000Z',
    ticketPrice: 45,
    totalCapacity: 200,
    availableSeats: 42,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    eventCode: 'LECTURE-02',
    name: 'Architectural History Symposium',
    description: null,
    venue: 'Civic Auditorium',
    category: 'Lecture',
    dateTime: '2026-12-22T18:00:00.000Z',
    ticketPrice: 0,
    totalCapacity: 100,
    availableSeats: 0,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
  },
];

function SearchProbe() {
  const location = useLocation();
  return <span data-testid="search-query">{location.search}</span>;
}

function renderEvents(initialEntry = '/events') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route
          path="/events"
          element={
            <>
              <EventsListPage />
              <SearchProbe />
            </>
          }
        />
        <Route path="/events/:id" element={<div data-testid="detail-page">Detail</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('EventsListPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads upcoming events including sold-out events and shows loading state', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: SAMPLE_EVENTS,
          meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderEvents();

    expect(screen.getByText(/loading upcoming events/i)).toBeInTheDocument();
    expect(await screen.findByText('Winter Chamber Concert')).toBeInTheDocument();
    expect(screen.getByText('Architectural History Symposium')).toBeInTheDocument();
    expect(screen.getByText(/sold out/i)).toBeInTheDocument();
    expect(screen.getByText(/42 \/ 200 seats/i)).toBeInTheDocument();
  });

  it('syncs filters and pagination with URL search params and converts date filters to ISO offset', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [SAMPLE_EVENTS[0]],
            meta: { page: 1, limit: 20, total: 25, totalPages: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [SAMPLE_EVENTS[0]],
            meta: { page: 1, limit: 20, total: 25, totalPages: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [SAMPLE_EVENTS[1]],
            meta: { page: 2, limit: 20, total: 25, totalPages: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    renderEvents('/events?page=2');
    await screen.findByText('Winter Chamber Concert');

    fireEvent.change(screen.getByLabelText(/event name/i), { target: { value: 'Winter' } });
    fireEvent.change(screen.getByLabelText(/venue/i), { target: { value: 'Symphony' } });
    fireEvent.change(screen.getByLabelText(/category/i), { target: { value: 'Music' } });
    fireEvent.change(screen.getByLabelText(/start date/i), { target: { value: '2026-12-19' } });
    fireEvent.change(screen.getByLabelText(/end date/i), { target: { value: '2026-12-25' } });
    fireEvent.change(screen.getByLabelText(/min price/i), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText(/max price/i), { target: { value: '100' } });

    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    const filteredUrl = String(fetchMock.mock.calls[1][0]);
    const parsedUrl = new URL(filteredUrl);
    expect(parsedUrl.searchParams.get('name')).toBe('Winter');
    expect(parsedUrl.searchParams.get('venue')).toBe('Symphony');
    expect(parsedUrl.searchParams.get('category')).toBe('Music');
    expect(parsedUrl.searchParams.get('minPrice')).toBe('10');
    expect(parsedUrl.searchParams.get('maxPrice')).toBe('100');
    expect(parsedUrl.searchParams.get('page')).toBe('1');
    expect(parsedUrl.searchParams.get('startDate')).toMatch(/T.*Z$/);
    expect(parsedUrl.searchParams.get('endDate')).toMatch(/T.*Z$/);

    expect(screen.getByTestId('search-query').textContent).toContain('startDate=2026-12-19');

    fireEvent.click(screen.getByRole('button', { name: /^next$/i }));
    await screen.findByText('Architectural History Symposium');
    expect(screen.getByTestId('search-query').textContent).toContain('page=2');
  });

  it('rejects invalid date or price ranges client-side before calling the API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: SAMPLE_EVENTS,
          meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderEvents();
    await screen.findByText('Winter Chamber Concert');

    fireEvent.change(screen.getByLabelText(/min price/i), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText(/max price/i), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: /apply filters/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /minimum price cannot exceed maximum price/i,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('renders empty state with reset action and error state with retry', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: [],
            meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            data: SAMPLE_EVENTS,
            meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    renderEvents('/events?name=Nonexistent');

    expect(await screen.findByRole('alert')).toHaveTextContent(/unable to reach the server/i);

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no upcoming events match your filters/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /reset filters/i }));
    expect(await screen.findByText('Winter Chamber Concert')).toBeInTheDocument();
  });
});
