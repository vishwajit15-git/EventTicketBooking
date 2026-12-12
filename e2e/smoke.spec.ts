import { expect, test } from '@playwright/test';

test('opens the frontend application without runtime errors', async ({ page }) => {
  const pageErrors: Error[] = [];
  page.on('pageerror', (err) => {
    pageErrors.push(err);
  });

  await page.goto('/');
  await expect(page).toHaveTitle(/Event/i);
  await expect(page.locator('#root')).toBeVisible();
  expect(pageErrors).toEqual([]);
});
