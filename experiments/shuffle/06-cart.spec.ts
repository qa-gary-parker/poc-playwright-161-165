import { expect } from '@playwright/test';
import { test } from './shop.ts';

// Dependency C: two tests in one file, default mode. The second needs the first to have run in the same worker.
const cart: string[] = [];

test('cart: add item', async () => {
  cart.push('book');
});

test('cart: remove item', async () => {
  expect(cart).toContain('book');
});
