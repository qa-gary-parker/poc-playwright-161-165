import { expect } from '@playwright/test';
import { env, test } from './shop.ts';

// Dependency D: two tests in one file, parallel mode. The second needs the item the first one saves.
test.describe.configure({ mode: 'parallel' });

test('wishlist: save item', async () => {
  await env.setRecord('wishlist', 'book');
});

test('wishlist: move item to cart', async () => {
  expect(await env.getRecord('wishlist')).toBe('book');
});
