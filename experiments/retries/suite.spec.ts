import { expect } from '@playwright/test';
import { sleep, tracked } from '../../lib/env.ts';
import { PORT } from './playwright.config.ts';

const { test, env } = tracked(PORT);

const TESTS = 96;
// SCENARIO=load: every 12th test passes alone and fails when 4 or more other tests are in flight.
// SCENARIO=broken: the first BROKEN tests of an even spread always fail.
const scenario = process.env.SCENARIO ?? 'load';
const broken = Number(process.env.BROKEN ?? 0);
const isBroken = (i: number) => broken > 0 && Math.floor((i * broken) / TESTS) !== Math.floor(((i + 1) * broken) / TESTS);

for (let i = 0; i < TESTS; i++) {
  const n = String(i).padStart(2, '0');
  if (scenario === 'load' && i % 12 === 5) {
    test(`${n} load-sensitive`, async () => {
      let others = 0;
      for (let t = 0; t < 8; t++) {
        others = Math.max(others, (await env.inflight()) - 1);
        await sleep(25);
      }
      expect(others, 'other tests in flight').toBeLessThan(4);
    });
  } else if (scenario === 'broken' && isBroken(i)) {
    test(`${n} broken`, async () => {
      await sleep(200);
      expect(1).toBe(2);
    });
  } else {
    test(`${n} steady`, async () => {
      await sleep(200);
    });
  }
}
