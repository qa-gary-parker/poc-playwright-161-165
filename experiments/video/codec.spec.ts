import { test } from '@playwright/test';
import { boardFlow } from '../app/flow.ts';

// One recording of two passes over the board, for the comparison between Playwright versions
test('two passes over the board', async ({ page }) => {
  await boardFlow(page);
  await boardFlow(page);
});
