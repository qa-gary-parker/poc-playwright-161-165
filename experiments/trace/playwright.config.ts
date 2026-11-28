import { defineConfig } from '@playwright/test';
import { appServer } from '../app/flow.ts';

// TRACE: off | none | dom | aria | dom+aria | dom+screen | dom+aria+screen
const arm = process.env.TRACE ?? 'off';
const has = (kind: string) => arm.split('+').includes(kind);

export default defineConfig({
  testDir: '.',
  workers: 1,
  outputDir: process.env.OUTPUT_DIR ?? '../../work/trace-output',
  reporter: [['json', { outputFile: process.env.JSON_OUT ?? '../../work/trace.json' }]],
  use: {
    trace: arm === 'off' ? 'off' : { mode: 'on', snapshots: arm === 'none' ? false : { dom: has('dom'), aria: has('aria'), screen: has('screen') } },
  },
  webServer: appServer('../..'),
});
