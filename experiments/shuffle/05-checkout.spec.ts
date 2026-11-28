import { expect } from '@playwright/test';
import { env, independent, test } from './shop.ts';

// Dependency B, victim: passes only while no earlier test has switched maintenance mode on
test('checkout: pay', async () => {
  expect(await env.getRecord('maintenance')).toBeNull();
});
independent('checkout', 1);
