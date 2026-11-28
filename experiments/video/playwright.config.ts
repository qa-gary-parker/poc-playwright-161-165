import { defineConfig } from '@playwright/test';
import { appServer } from '../app/flow.ts';

// VIDEO: off | on | retain-on-failure | on-first-retry | on-all-retries | retain-on-first-failure | retain-on-failure-and-retries
export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  workers: 4,
  retries: 2,
  outputDir: process.env.OUTPUT_DIR ?? '../../work/video-output',
  reporter: [['json', { outputFile: process.env.JSON_OUT ?? '../../work/video.json' }]],
  use: { video: (process.env.VIDEO ?? 'off') as 'off' },
  webServer: appServer('../..'),
});
