import { expect, test } from '@playwright/test';
import { ran } from './ran.ts';

test('add to basket', async () => {
  ran();
});

test('pay with new card', async () => {
  ran();
});

// Broken, in quarantine.json
test('pay with saved card', async () => {
  ran();
  expect('declined').toBe('paid');
});

// Broken, in quarantine.json
test('apply gift voucher', async () => {
  ran();
  expect(0).toBe(10);
});

test('show order summary', async () => {
  ran();
});

test('send receipt', async () => {
  ran();
});
