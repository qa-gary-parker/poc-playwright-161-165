import { defineConfig } from '@playwright/test';

export const PORT = 4701;

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  workers: 8,
  retries: 2,
  retryStrategy: process.env.STRATEGY === 'isolated' ? 'isolated' : 'immediate',
  reporter: [['json', { outputFile: process.env.JSON_OUT ?? '../../work/retries.json' }]],
  webServer: { command: `node ../../lib/state-server.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: false },
});
