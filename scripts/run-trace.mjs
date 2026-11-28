// Trace snapshot kinds (1.63): one test of 26 actions, traced with each combination of dom, aria and screen snapshots.
import { execFileSync } from 'node:child_process';
import { rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { median, meta, playwright, save, tests, WORK } from './lib.mjs';

const REPEATS = 10;
const ARMS = ['off', 'none', 'dom', 'aria', 'dom+aria', 'dom+screen', 'dom+aria+screen'];
const out = join(WORK, 'trace-output');
let info;

// Entries and compressed bytes per top-level folder of the zip. Files outside a folder are the event logs.
function contents(zip) {
  const parts = {};
  for (const line of execFileSync('unzip', ['-v', zip], { encoding: 'utf8' }).split('\n')) {
    const entry = line.match(/^\s*\d+\s+\S+\s+(\d+)\s+\S+\s+\S+\s+\S+\s+[0-9a-f]{8}\s+(.+)$/);
    if (!entry) continue;
    const part = entry[2].includes('/') ? entry[2].split('/')[0] : 'event logs';
    parts[part] ??= { entries: 0, bytes: 0 };
    parts[part].entries++;
    parts[part].bytes += Number(entry[1]);
  }
  return parts;
}

const runs = [];
for (let repeat = 1; repeat <= REPEATS; repeat++) {
  for (const arm of ARMS) {
    rmSync(out, { recursive: true, force: true });
    const { exit, report } = playwright('trace', { env: { TRACE: arm, OUTPUT_DIR: out } });
    info ??= meta(report);
    const attempt = tests(report)[0].attempts[0];
    const zip = attempt.attachments.find((a) => a.name === 'trace')?.path;
    runs.push({ arm, repeat, exit, testMs: attempt.durationMs, zipBytes: zip ? statSync(zip).size : null, parts: zip ? contents(zip) : null });
    console.log(`${arm} #${repeat}: exit ${exit}, ${attempt.durationMs} ms, ${zip ? statSync(zip).size : 0} bytes`);
  }
}

const summary = ARMS.map((arm) => {
  const mine = runs.filter((r) => r.arm === arm);
  const part = (name, key) => median(mine.map((r) => r.parts?.[name]?.[key] ?? 0));
  const row = { arm, runs: mine.length, exitCodes: [...new Set(mine.map((r) => r.exit))], medianTestMs: median(mine.map((r) => r.testMs)) };
  if (arm === 'off') return row;
  return {
    ...row, medianZipBytes: median(mine.map((r) => r.zipBytes)),
    medianBytes: Object.fromEntries(['event logs', 'resources', 'src', 'screencast', 'aria', 'screenshots'].map((name) => [name, part(name, 'bytes')])),
    medianEntries: Object.fromEntries(['screencast', 'aria', 'screenshots'].map((name) => [name, part(name, 'entries')])),
  };
});

save('trace', { meta: { ...info, test: 'one pass over the task board: 26 actions, 14 assertions', workers: 1, repeats: REPEATS, order: 'every arm once per repeat' }, summary, runs });
