import { defineConfig } from '@playwright/test';

export const PORT = 4702;

// MODE: none | workers1 | serial-files | one-file | lock | exclusive | lock-2-projects
const mode = process.env.MODE ?? 'none';

export default defineConfig({
  testDir: '.',
  fullyParallel: true,
  workers: mode === 'workers1' ? 1 : 8,
  projects: mode === 'lock-2-projects' ? [{ name: 'desktop' }, { name: 'mobile' }] : undefined,
  reporter: [['json', { outputFile: process.env.JSON_OUT ?? '../../work/locks.json' }]],
  webServer: { command: `node ../../lib/state-server.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/`, reuseExistingServer: false },
});
