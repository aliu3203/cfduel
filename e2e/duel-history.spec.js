import { test, expect } from '@playwright/test';

test('alice sees past duel history', async ({ page }) => {
  await page.goto('http://localhost:5173/');
  await page.getByRole('textbox', { name: 'Username:' }).click();
  await page.getByRole('textbox', { name: 'Username:' }).fill('alice');
  await page.getByRole('textbox', { name: 'Password:' }).click();
  await page.getByRole('textbox', { name: 'Password:' }).fill('password123');
  await page.getByRole('button', { name: 'Login' }).click();
  await page.getByRole('textbox', { name: 'Enter Opponent Username Here' }).click();
  await page.getByRole('textbox', { name: 'Enter Opponent Username Here' }).fill('carol');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.locator('.duel-history-card').filter({ hasText: 'Opponent: carol' }).getByText('Problem: 1851B', { exact: true })).toBeVisible();
});
