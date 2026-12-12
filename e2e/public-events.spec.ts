import { expect, test } from './fixtures/auth.fixture.js';
import { createE2ePrismaClient } from './helpers/e2e-db.js';
import { readRunState } from './helpers/run-context.js';

test.describe('Public event browsing and filtering', () => {
  test('displays upcoming and sold-out events with details while excluding past events', async ({
    page,
    runState,
  }) => {
    const { baselineEvents } = runState;

    await page.goto('/events');
    await expect(page.getByRole('heading', { name: 'Event Ticket Booking System' })).toBeVisible();

    const upcomingCard = page.locator('article', {
      hasText: baselineEvents.upcomingEventCode,
    });
    await expect(upcomingCard).toBeVisible();
    await expect(
      upcomingCard.getByRole('link', { name: baselineEvents.upcomingEventName }),
    ).toBeVisible();
    await expect(upcomingCard.getByText(baselineEvents.upcomingVenue)).toBeVisible();
    await expect(upcomingCard.getByText('₹500.00')).toBeVisible();
    await expect(upcomingCard.getByText('50 / 50 seats')).toBeVisible();

    const soldOutCard = page.locator('article', {
      hasText: baselineEvents.soldOutEventCode,
    });
    await expect(soldOutCard).toBeVisible();
    await expect(soldOutCard.getByText(baselineEvents.soldOutVenue)).toBeVisible();
    await expect(soldOutCard.getByText('₹750.00')).toBeVisible();
    await expect(soldOutCard.getByText('Sold Out', { exact: true })).toBeVisible();

    await expect(page.getByText(baselineEvents.pastEventName)).toHaveCount(0);
  });

  test('navigates from event listing to event detail page and back', async ({ page, runState }) => {
    const { baselineEvents } = runState;

    await page.goto('/events');
    await page.getByRole('link', { name: baselineEvents.upcomingEventName }).click();

    await expect(page).toHaveURL(new RegExp(`/events/${baselineEvents.upcomingEventId ?? ''}$`));
    await expect(
      page.getByRole('heading', { name: baselineEvents.upcomingEventName }),
    ).toBeVisible();
    await expect(page.getByText(baselineEvents.upcomingEventCode)).toBeVisible();
    await expect(page.getByText(baselineEvents.upcomingVenue)).toBeVisible();
    await expect(page.getByText('₹500.00')).toBeVisible();
    await expect(page.getByText('50 / 50 seats available')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign In to Book Tickets' })).toBeVisible();

    await page.getByRole('link', { name: '← Back to Events' }).click();
    await expect(page).toHaveURL(/\/events$/);
  });

  test('shows sold-out notice on sold-out event detail page', async ({ page, runState }) => {
    const { baselineEvents } = runState;

    await page.goto(`/events/${baselineEvents.soldOutEventId ?? ''}`);
    await expect(
      page.getByRole('heading', { name: baselineEvents.soldOutEventName }),
    ).toBeVisible();
    await expect(page.getByText('This event is currently sold out.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign In to Book Tickets' })).toHaveCount(0);
  });

  test('supports search, combined filters, empty state, and clearing filters', async ({
    page,
    runState,
  }) => {
    const { baselineEvents } = runState;

    await page.goto('/events');

    await page.getByLabel('Event Name').fill(baselineEvents.upcomingEventName);
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/v1/events') && res.url().includes('name=') && res.ok(),
      ),
      page.getByRole('button', { name: 'Apply Filters' }).click(),
    ]);

    await expect(page).toHaveURL(/name=/);
    await expect(page.getByText('1 upcoming event')).toBeVisible();
    await expect(page.getByRole('link', { name: baselineEvents.upcomingEventName })).toBeVisible();
    await expect(page.getByText(baselineEvents.soldOutEventName)).toHaveCount(0);

    await page.getByLabel('Venue').fill(baselineEvents.upcomingVenue);
    await page.getByLabel('Category').fill(baselineEvents.upcomingCategory);
    await page.getByLabel('Min Price').fill('400');
    await page.getByLabel('Max Price').fill('600');
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/events') && res.url().includes('minPrice=400') && res.ok(),
      ),
      page.getByRole('button', { name: 'Apply Filters' }).click(),
    ]);

    await expect(page).toHaveURL(/minPrice=400/);
    await expect(page.getByText('1 upcoming event')).toBeVisible();
    await expect(page.getByRole('link', { name: baselineEvents.upcomingEventName })).toBeVisible();

    const noMatchName = `NO-MATCH-${runState.runId}`;
    const eventNameInput = page.getByLabel('Event Name');
    await eventNameInput.fill(noMatchName);
    await expect(eventNameInput).toHaveValue(noMatchName);
    await Promise.all([
      page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/events') && res.url().includes('NO-MATCH-') && res.ok(),
      ),
      page.getByRole('button', { name: 'Apply Filters' }).click(),
    ]);

    await expect(page).toHaveURL(/NO-MATCH-/);
    await expect(
      page.getByRole('heading', { name: 'No upcoming events match your filters.' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Reset Filters' }).click();
    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByRole('link', { name: baselineEvents.upcomingEventName })).toBeVisible();
    await expect(page.getByRole('link', { name: baselineEvents.soldOutEventName })).toBeVisible();
  });
});

test.describe('Public event pagination', () => {
  const paginationCodes: string[] = [];

  test.beforeAll(async () => {
    const runState = readRunState();
    const prisma = createE2ePrismaClient();
    const baseTime = Date.now() + 20 * 24 * 60 * 60 * 1000;

    try {
      const records = Array.from({ length: 21 }, (_, index) => {
        const suffix = String(index + 1).padStart(2, '0');
        const eventCode = `${runState.codePrefix}PAGE-${suffix}`;
        paginationCodes.push(eventCode);
        return {
          eventCode,
          name: `E2E Paginated Event ${runState.runId} ${suffix}`,
          description: 'Run-scoped pagination test event.',
          venue: 'Paginated Hall',
          category: 'Music',
          dateTime: new Date(baseTime + index * 60_000),
          ticketPrice: 400,
          totalCapacity: 25,
          availableSeats: 25,
        };
      });

      await prisma.event.createMany({ data: records });
    } finally {
      await prisma.$disconnect();
    }
  });

  test.afterAll(async () => {
    if (paginationCodes.length === 0) {
      return;
    }
    const prisma = createE2ePrismaClient();
    try {
      await prisma.event.deleteMany({
        where: { eventCode: { in: paginationCodes } },
      });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('navigates across pages using Next and Previous controls', async ({ page, runState }) => {
    const paginatedFilter = `E2E Paginated Event ${runState.runId}`;
    const firstPaginatedName = `E2E Paginated Event ${runState.runId} 01`;
    const lastPaginatedName = `E2E Paginated Event ${runState.runId} 21`;

    await page.goto('/events');
    await page.getByLabel('Event Name').fill(paginatedFilter);
    await page.getByRole('button', { name: 'Apply Filters' }).click();

    const paginationNav = page.getByRole('navigation', { name: 'Pagination' });
    await expect(paginationNav).toBeVisible();
    await expect(paginationNav.getByText(/Page 1 of 2 \(21 total\)/i)).toBeVisible();
    await expect(page.getByText(firstPaginatedName)).toBeVisible();
    await expect(page.getByText(lastPaginatedName)).toHaveCount(0);

    await paginationNav.getByRole('button', { name: 'Next' }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(paginationNav.getByText(/Page 2 of 2 \(21 total\)/i)).toBeVisible();
    await expect(page.getByText(lastPaginatedName)).toBeVisible();
    await expect(page.getByText(firstPaginatedName)).toHaveCount(0);

    await paginationNav.getByRole('button', { name: 'Previous' }).click();
    await expect(page).toHaveURL(/page=1/);
    await expect(paginationNav.getByText(/Page 1 of 2 \(21 total\)/i)).toBeVisible();
    await expect(page.getByText(firstPaginatedName)).toBeVisible();
  });
});
