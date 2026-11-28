import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  workers: 1,
  reporter: [
    ['./quarantine-reporter.ts'],
    ['json', { outputFile: process.env.JSON_OUT ?? '../../work/quarantine.json' }],
  ],
});
