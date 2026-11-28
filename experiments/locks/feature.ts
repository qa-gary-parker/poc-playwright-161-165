import { expect } from '@playwright/test';
import { sleep, tracked } from '../../lib/env.ts';
import { PORT } from './playwright.config.ts';

const { test, env } = tracked(PORT);
const mode = process.env.MODE ?? 'none';
const lock = mode === 'exclusive' ? '-exclusive-' : mode.startsWith('lock') ? 'settings' : undefined;

// Writes the one shared settings value, waits, and expects to read its own value back
function settingsTests(feature: string) {
  for (let i = 1; i <= 4; i++) {
    test(`${feature} settings ${i}`, lock ? { lock } : {}, async ({}, testInfo) => {
      const mine = `${testInfo.project.name}-${feature}-${i}`;
      await env.setSettings(mine);
      await sleep(200);
      expect(await env.getSettings()).toBe(mine);
    });
  }
}

// Each feature file has 12 tests that share nothing and 4 that change the shared settings
export function feature(name: string) {
  for (let i = 1; i <= 12; i++) {
    test(`${name} steady ${String(i).padStart(2, '0')}`, async () => {
      await sleep(200);
    });
  }
  if (mode === 'one-file') return;
  if (mode === 'serial-files') {
    test.describe(`${name} settings`, () => {
      test.describe.configure({ mode: 'serial' });
      settingsTests(name);
    });
  } else {
    settingsTests(name);
  }
}

// MODE=one-file: the 16 settings tests move out of their feature files into one group that runs in order in one worker
export function allSettingsInOneFile(names: string[]) {
  if (mode !== 'one-file') return;
  test.describe('settings', () => {
    test.describe.configure({ mode: 'default' });
    for (const name of names) settingsTests(name);
  });
}
