import { defineConfig } from '@playwright/test';

export const PORT = 4703;

export default defineConfig({
  testDir: '.',
  workers: Number(process.env.WORKERS ?? 1),
  reporter: [['json', { outputFile: process.env.JSON_OUT ?? '../../work/shuffle.json' }]],
  webServer: { command: `node ../../lib/state-server.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: false },
});
