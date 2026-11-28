import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { Reporter, Suite, TestRun } from '@playwright/test/reporter';

type Action = 'skip' | 'fixme' | 'fail' | 'exclude';

// Applies one TestRun action to every test named in quarantine.json. The test files stay as they are.
export default class QuarantineReporter implements Reporter {
  async preprocess({ suite, testRun }: { suite: Suite; testRun: TestRun }) {
    const action = process.env.QUARANTINE as Action | undefined;
    if (!action) return;
    const listed: string[] = JSON.parse(readFileSync(join(import.meta.dirname, 'quarantine.json'), 'utf8'));
    for (const test of suite.allTests()) {
      if (!listed.includes(`${basename(test.location.file)} › ${test.title}`)) continue;
      if (action === 'exclude') testRun.exclude(test);
      else testRun[action](test, 'quarantined');
    }
  }

  printsToStdio() {
    return false;
  }
}
