import { test } from '@playwright/test';
import { boardFlow } from '../app/flow.ts';

test('task board flow', async ({ page }) => {
  await boardFlow(page);
});
