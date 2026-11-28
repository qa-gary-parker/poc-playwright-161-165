import { expect, test } from '@playwright/test';
import { boardFlow } from '../app/flow.ts';

// 10 tests with retries: 2. 7 pass, 2 fail on every attempt, 1 fails once and passes on its first retry.
for (let i = 1; i <= 7; i++) {
  test(`passes ${i}`, async ({ page }) => {
    await boardFlow(page);
  });
}

for (let i = 1; i <= 2; i++) {
  test(`fails ${i}`, async ({ page }) => {
    await boardFlow(page);
    await expect(page.getByRole('status')).toHaveText('0 open, 11 done', { timeout: 500 });
  });
}

test('passes on retry', async ({ page }, testInfo) => {
  await boardFlow(page);
  await expect(page.getByRole('status')).toHaveText(testInfo.retry ? '6 open, 5 done' : '0 open, 11 done', { timeout: 500 });
});
