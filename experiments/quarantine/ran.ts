import { appendFileSync } from 'node:fs';
import { test } from '@playwright/test';

// Every test body writes its title to RAN_FILE, so a run shows which bodies were executed
export function ran() {
  if (process.env.RAN_FILE) appendFileSync(process.env.RAN_FILE, `${test.info().title}\n`);
}
