import { expect } from '@playwright/test';
import { env, independent, test } from './shop.ts';

// Dependency A, second half: needs the user that 01-users.spec.ts creates
test('orders: list orders of the user', async () => {
  expect(await env.getRecord('user')).toBe('ada');
});
independent('orders', 1);
