import { expect, test } from '@playwright/test';
import { ran } from './ran.ts';

test('search by name', async () => {
  ran();
});

// Broken, in quarantine.json
test('filter by price', async () => {
  ran();
  expect([30, 10, 20]).toEqual([10, 20, 30]);
});

// Was broken and is fixed now, but is still in quarantine.json
test('sort by rating', async () => {
  ran();
  expect([5, 4, 3]).toEqual([5, 4, 3]);
});

test('show empty state', async () => {
  ran();
});

test('paginate results', async () => {
  ran();
});

test('clear filters', async () => {
  ran();
});
