// Test locks (1.63): 16 tests in 4 files change one shared value. Each mode is one way to keep them apart.
import { maxAtOnce, median, meta, playwright, save, stats, tests } from './lib.mjs';

const REPEATS = 5;
const MODES = ['none', 'workers1', 'serial-files', 'one-file', 'lock', 'exclusive', 'lock-2-projects'];
let info;

const runs = [];
for (let repeat = 1; repeat <= REPEATS; repeat++) {
  for (const mode of MODES) {
    const { exit, wallMs, report } = playwright('locks', { env: { MODE: mode } });
    info ??= meta(report);
    const all = tests(report);
    const settings = all.filter((t) => / settings \d$/.test(t.title));
    const attempts = settings.flatMap((t) => t.attempts);
    runs.push({
      mode, repeat, exit, wallMs, tests: all.length, ...stats(report),
      settingsTests: settings.length,
      settingsFailed: settings.filter((t) => t.outcome === 'unexpected').length,
      settingsSkipped: settings.filter((t) => t.outcome === 'skipped').length,
      settingsAtOnce: maxAtOnce(attempts),
      settingsAttempts: settings.map((t) => ({ title: t.title, project: t.project, status: t.attempts[0].status, worker: t.attempts[0].worker, startMs: t.attempts[0].startMs, durationMs: t.attempts[0].durationMs })),
    });
    console.log(`${mode} #${repeat}: exit ${exit}, ${wallMs} ms`);
  }
}

const summary = MODES.map((mode) => {
  const mine = runs.filter((r) => r.mode === mode);
  const range = (key) => [Math.min(...mine.map((r) => r[key])), Math.max(...mine.map((r) => r[key]))];
  return {
    mode, runs: mine.length, tests: mine[0].tests, settingsTests: mine[0].settingsTests, exitCodes: mine.map((r) => r.exit),
    medianWallMs: median(mine.map((r) => r.wallMs)), settingsFailedRange: range('settingsFailed'), settingsSkippedRange: range('settingsSkipped'), settingsAtOnceRange: range('settingsAtOnce'),
  };
});

save('locks', { meta: { ...info, testsPerProject: 64, settingsTestsPerProject: 16, testSleepMs: 200, workers: 8, repeats: REPEATS, order: 'every mode once per repeat' }, summary, runs });
