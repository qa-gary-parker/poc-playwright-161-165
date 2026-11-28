// Isolated retries (1.62): immediate against isolated on load-sensitive tests and on tests that always fail.
import { median, meta, playwright, save, stats, tests } from './lib.mjs';

const REPEATS = 5;
const STRATEGIES = ['immediate', 'isolated'];
let info;

// Other attempts that ran during some part of this attempt
const overlapping = (attempt, all) => all.filter((o) => o !== attempt && o.startMs < attempt.startMs + attempt.durationMs && attempt.startMs < o.startMs + o.durationMs).length;

const load = [];
for (let repeat = 1; repeat <= REPEATS; repeat++) {
  for (const strategy of STRATEGIES) {
    const { exit, wallMs, report } = playwright('retries', { env: { SCENARIO: 'load', STRATEGY: strategy } });
    info ??= meta(report);
    const all = tests(report);
    const attempts = all.flatMap((t) => t.attempts);
    load.push({
      strategy, repeat, exit, wallMs, ...stats(report),
      sensitive: all.filter((t) => t.title.includes('load-sensitive')).map((t) => ({
        title: t.title, outcome: t.outcome,
        attempts: t.attempts.map((a) => ({ retry: a.retry, status: a.status, worker: a.worker, startMs: a.startMs, durationMs: a.durationMs, othersRunning: overlapping(a, attempts) })),
      })),
    });
    console.log(`load ${strategy} #${repeat}: exit ${exit}, ${wallMs} ms`);
  }
}

const broken = [];
for (let repeat = 1; repeat <= REPEATS; repeat++) {
  for (const count of [0, 8, 24, 96]) {
    for (const strategy of STRATEGIES) {
      const { exit, wallMs, report } = playwright('retries', { env: { SCENARIO: 'broken', BROKEN: String(count), STRATEGY: strategy } });
      const attempts = tests(report).flatMap((t) => t.attempts);
      broken.push({ broken: count, strategy, repeat, exit, wallMs, ...stats(report), attempts: attempts.length, retries: attempts.filter((a) => a.retry > 0).length });
      console.log(`broken ${count} ${strategy} #${repeat}: exit ${exit}, ${wallMs} ms`);
    }
  }
}

const summary = {
  load: STRATEGIES.map((strategy) => {
    const runs = load.filter((r) => r.strategy === strategy);
    const sensitive = runs.flatMap((r) => r.sensitive);
    const retries = sensitive.flatMap((t) => t.attempts.filter((a) => a.retry > 0));
    return {
      strategy, runs: runs.length, exitCodes: runs.map((r) => r.exit), medianWallMs: median(runs.map((r) => r.wallMs)),
      sensitiveTests: sensitive.length,
      failed: sensitive.filter((t) => t.outcome === 'unexpected').length,
      flaky: sensitive.filter((t) => t.outcome === 'flaky').length,
      retryAttempts: retries.length,
      retryAttemptsPassed: retries.filter((a) => a.status === 'passed').length,
      retryAttemptsWithNoOtherTestRunning: retries.filter((a) => a.othersRunning === 0).length,
      workersUsedForRetries: runs.map((r) => new Set(r.sensitive.flatMap((t) => t.attempts.filter((a) => a.retry > 0).map((a) => a.worker))).size),
    };
  }),
  broken: [0, 8, 24, 96].map((count) => {
    const wall = (strategy) => median(broken.filter((r) => r.broken === count && r.strategy === strategy).map((r) => r.wallMs));
    return { broken: count, immediateMedianWallMs: wall('immediate'), isolatedMedianWallMs: wall('isolated'), ratio: Number((wall('isolated') / wall('immediate')).toFixed(2)) };
  }),
};

save('retries', {
  meta: { ...info, tests: 96, testSleepMs: 200, workers: 8, retries: 2, repeats: REPEATS, order: 'every arm once per repeat', loadSensitiveRule: 'fails when 4 or more other tests are in flight' },
  summary, load, broken,
});
