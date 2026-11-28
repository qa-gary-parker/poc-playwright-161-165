// --shuffle (1.64): four seeded order dependencies, 100 seeds, with 1 and with 4 workers.
import { failures, meta, playwright, save, tests } from './lib.mjs';

const SEEDS = 100;
const BASELINE_RUNS = 10;
const REPEATED_SEEDS = 10;
// The test that fails when its dependency is exposed
const DEPENDENCIES = {
  'A: needs a record from an earlier file': 'orders: list orders of the user',
  'B: broken by a record from a later file': 'checkout: pay',
  'C: needs the test above it, default mode': 'cart: remove item',
  'D: needs the test above it, parallel mode': 'wishlist: move item to cart',
};
let info;

function run(workers, seed) {
  const { exit, report } = playwright('shuffle', { env: { WORKERS: String(workers) }, args: seed === null ? [] : ['--shuffle', String(seed)] });
  info ??= meta(report);
  const all = tests(report);
  const started = [...all].sort((a, b) => a.attempts[0].startMs - b.attempts[0].startMs);
  return {
    workers, seed, reportedSeed: report.config.metadata.shuffleSeed ?? null, exit,
    failed: all.filter((t) => t.outcome === 'unexpected').map((t) => t.title).sort(),
    errors: failures(report).map(({ title, error }) => ({ title, error })),
    fileOrder: [...new Set(started.map((t) => t.file.slice(0, 2)))].join(' '),
    testOrder: started.map((t) => t.title),
  };
}

const baseline = [];
const shuffled = [];
const repeated = [];
for (const workers of [1, 4]) {
  for (let i = 1; i <= BASELINE_RUNS; i++) baseline.push(run(workers, null));
  console.log(`baseline, ${workers} worker(s): done`);
  for (let seed = 1; seed <= SEEDS; seed++) shuffled.push(run(workers, seed));
  console.log(`seeds 1 to ${SEEDS}, ${workers} worker(s): done`);
  for (let seed = 1; seed <= REPEATED_SEEDS; seed++) repeated.push(run(workers, seed));
  console.log(`seeds 1 to ${REPEATED_SEEDS} again, ${workers} worker(s): done`);
}

const summary = [1, 4].map((workers) => {
  const base = baseline.filter((r) => r.workers === workers);
  const runs = shuffled.filter((r) => r.workers === workers);
  const again = repeated.filter((r) => r.workers === workers);
  const first = (seed) => runs.find((r) => r.seed === seed);
  return {
    workers,
    baselineRuns: base.length,
    baselineRunsFailed: base.filter((r) => r.exit !== 0).length,
    baselineFailedTests: [...new Set(base.flatMap((r) => r.failed))],
    shuffledRuns: runs.length,
    shuffledRunsFailed: runs.filter((r) => r.exit !== 0).length,
    distinctFileOrders: new Set(runs.map((r) => r.fileOrder)).size,
    exposed: Object.fromEntries(Object.entries(DEPENDENCIES).map(([name, title]) => [name, runs.filter((r) => r.failed.includes(title)).length])),
    firstSeedThatExposes: Object.fromEntries(Object.entries(DEPENDENCIES).map(([name, title]) => [name, runs.find((r) => r.failed.includes(title))?.seed ?? null])),
    repeatedSeeds: again.length,
    repeatedSameTestOrder: again.filter((r) => r.testOrder.join('|') === first(r.seed).testOrder.join('|')).length,
    repeatedSameFailures: again.filter((r) => r.failed.join('|') === first(r.seed).failed.join('|')).length,
    // Every failure of the baseline, shuffled and repeated runs, counted by test and first error line
    failuresByError: [...base, ...runs, ...again].flatMap((r) => r.errors).reduce((counts, e) => ({ ...counts, [`${e.title}: ${e.error}`]: (counts[`${e.title}: ${e.error}`] ?? 0) + 1 }), {}),
  };
});

save('shuffle', {
  meta: { ...info, files: 12, tests: 24, seeds: `1 to ${SEEDS}`, baselineRuns: BASELINE_RUNS, repeatedSeeds: `1 to ${REPEATED_SEEDS}`, dependencies: DEPENDENCIES },
  summary, baseline, shuffled, repeated,
});
