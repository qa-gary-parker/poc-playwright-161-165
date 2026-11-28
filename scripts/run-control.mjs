// Control: the retries suite with nothing broken, run many times. It shows how much one run varies on this machine.
import { failures, median, meta, playwright, save, tests } from './lib.mjs';

const RUNS = 50;
let info;

const runs = [];
for (let repeat = 1; repeat <= RUNS; repeat++) {
  const { exit, wallMs, report } = playwright('retries', { env: { SCENARIO: 'broken', BROKEN: '0', STRATEGY: 'immediate' } });
  info ??= meta(report);
  const attempts = tests(report).flatMap((t) => t.attempts);
  runs.push({
    repeat, exit, wallMs, runMs: Math.round(report.stats.duration), attempts: attempts.length,
    longestAttemptMs: Math.max(...attempts.map((a) => a.durationMs)), failedAttempts: failures(report),
  });
  console.log(`control #${repeat}: exit ${exit}, ${wallMs} ms, ${attempts.length} attempts`);
}

const wall = runs.map((r) => r.wallMs);
const slow = runs.filter((r) => r.wallMs > 1.5 * median(wall));
const failed = runs.flatMap((r) => r.failedAttempts);
save('control', {
  meta: { ...info, suite: 'experiments/retries, SCENARIO=broken, BROKEN=0', tests: 96, workers: 8, retries: 2, runs: RUNS },
  summary: {
    runs: RUNS, exitCodes: [...new Set(runs.map((r) => r.exit))],
    medianWallMs: median(wall), minWallMs: Math.min(...wall), maxWallMs: Math.max(...wall),
    runsOver1p5TimesMedian: slow.length, wallMsOfThoseRuns: slow.map((r) => r.wallMs),
    runsWithFailedAttempts: runs.filter((r) => r.failedAttempts.length > 0).length,
    failedAttempts: failed.length,
    failedAttemptsByError: failed.reduce((counts, f) => ({ ...counts, [f.error]: (counts[f.error] ?? 0) + 1 }), {}),
    failedAttemptsInSlowRuns: slow.flatMap((r) => r.failedAttempts).length,
  },
  runs,
});
