import { sleep, tracked } from '../../lib/env.ts';
import { PORT } from './playwright.config.ts';

export const { test, env } = tracked(PORT);

// Tests that depend on nothing
export function independent(name: string, count = 2) {
  for (let i = 1; i <= count; i++) {
    test(`${name} independent ${i}`, async () => {
      await sleep(50);
    });
  }
}
