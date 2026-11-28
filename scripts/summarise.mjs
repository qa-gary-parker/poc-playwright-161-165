// Writes results/summary.md from the results files. Every cell comes from a `summary` block or is counted from the raw rows.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { median, ROOT } from './lib.mjs';

const read = (name) => JSON.parse(readFileSync(join(ROOT, 'results', `${name}.json`), 'utf8'));
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
const s = (ms) => `${(ms / 1000).toFixed(1)} s`;
const n = (value) => Math.round(value).toLocaleString('en-US');
const zeroExits = (codes) => codes.filter((code) => code === 0).length;
const range = ([min, max]) => (min === max ? `${min}` : `${min} to ${max}`);
// Median with the lowest and highest run, in seconds
const spread = (ms) => `${s(median(ms))} (${(Math.min(...ms) / 1000).toFixed(1)} to ${(Math.max(...ms) / 1000).toFixed(1)})`;
const out = [];

const retries = read('retries');
const brokenWall = (count, strategy) => retries.broken.filter((r) => r.broken === count && r.strategy === strategy).map((r) => r.wallMs);
const strayRetries = retries.broken.filter((r) => r.retries !== r.broken * retries.meta.retries);
out.push(`# Results

Playwright ${retries.meta.playwright}, Node ${retries.meta.node}, ${retries.meta.os}, ${retries.meta.cpu}. Written by \`scripts/summarise.mjs\`.

## Isolated retries (\`retries.json\`)

${retries.meta.tests} tests, ${retries.meta.workers} workers, \`retries: ${retries.meta.retries}\`. 8 tests fail when 4 or more other tests are in flight. ${retries.meta.repeats} runs per strategy.

${table(
  ['`retryStrategy`', 'Runs that exit 0', 'Load-sensitive tests failed', 'Load-sensitive tests flaky', 'Retries', 'Retries that passed', 'Retries with no other test running', 'Wall time, median (lowest to highest)'],
  retries.summary.load.map((r) => [`\`${r.strategy}\``, `${zeroExits(r.exitCodes)} of ${r.runs}`, `${r.failed} of ${r.sensitiveTests}`, `${r.flaky} of ${r.sensitiveTests}`, r.retryAttempts, r.retryAttemptsPassed, r.retryAttemptsWithNoOtherTestRunning, spread(retries.load.filter((run) => run.strategy === r.strategy).map((run) => run.wallMs))]),
)}

The same ${retries.meta.tests} tests when some of them fail on every attempt. Wall time of ${retries.meta.repeats} runs: median (lowest to highest). The last column divides the medians.

${table(
  ['Tests that always fail', 'Retries per run', '`immediate`', '`isolated`', '`isolated` / `immediate`'],
  retries.summary.broken.map((r) => [r.broken, r.broken * retries.meta.retries, spread(brokenWall(r.broken, 'immediate')), spread(brokenWall(r.broken, 'isolated')), r.ratio.toFixed(2)]),
)}

${strayRetries.length} of ${retries.broken.length} runs retried a test that is not meant to fail${strayRetries.length ? `: ${strayRetries.map((r) => `\`${r.strategy}\`, ${r.broken} broken, run ${r.repeat}, ${r.retries - r.broken * retries.meta.retries} extra retries`).join('; ')}` : ''}.`);

const locks = read('locks');
out.push(`## Test locks (\`locks.json\`)

${locks.meta.testsPerProject} tests in 4 files, ${locks.meta.workers} workers. ${locks.meta.settingsTestsPerProject} of them (4 per file) change one shared value and read it back. ${locks.meta.repeats} runs per mode.

${table(
  ['Mode', 'Tests', 'Runs that exit 0', 'Settings tests failed', 'Settings tests not run', 'Most settings tests at once', 'Wall time, median (lowest to highest)'],
  locks.summary.map((r) => [`\`${r.mode}\``, r.tests, `${zeroExits(r.exitCodes)} of ${r.runs}`, range(r.settingsFailedRange), range(r.settingsSkippedRange), range(r.settingsAtOnceRange), spread(locks.runs.filter((run) => run.mode === r.mode).map((run) => run.wallMs))]),
)}`);

const shuffle = read('shuffle');
const dependencies = Object.keys(shuffle.meta.dependencies);
out.push(`## Shuffle (\`shuffle.json\`)

${shuffle.meta.files} files, ${shuffle.meta.tests} tests, 4 seeded order dependencies. Seeds ${shuffle.meta.seeds}. Each cell counts runs in which the dependent test failed.

${table(
  ['Workers', 'Runs without `--shuffle` that failed', 'Shuffled runs that failed', ...dependencies, 'Different file orders'],
  shuffle.summary.map((r) => [r.workers, `${r.baselineRunsFailed} of ${r.baselineRuns}`, `${r.shuffledRunsFailed} of ${r.shuffledRuns}`, ...dependencies.map((d) => `${r.exposed[d]} of ${r.shuffledRuns}`), r.distinctFileOrders]),
)}

Seeds ${shuffle.meta.repeatedSeeds} run a second time:

${table(
  ['Workers', 'Same test order as the first run', 'Same failed tests as the first run'],
  shuffle.summary.map((r) => [r.workers, `${r.repeatedSameTestOrder} of ${r.repeatedSeeds}`, `${r.repeatedSameFailures} of ${r.repeatedSeeds}`]),
)}

Every failed test of all ${shuffle.baseline.length + shuffle.shuffled.length + shuffle.repeated.length} runs, by test and first line of the error:

${table(
  ['Workers', 'Test and error', 'Failures'],
  shuffle.summary.flatMap((r) => Object.entries(r.failuresByError).map(([error, count]) => [r.workers, `\`${error}\``, count])),
)}`);

const quarantine = read('quarantine');
const outcomes = (run, titles) => (run.listed ? [...new Set(run.listed.filter((t) => titles.includes(t.title)).map((t) => (t.status ? `${t.status}, ${t.outcome}` : t.outcome)))].join('; ') : 'no JSON report');
out.push(`## Quarantine from a reporter (\`quarantine.json\`)

${quarantine.meta.tests} tests, 4 of them named in \`quarantine.json\`: 3 fail every time, 1 is fixed and still listed. One run per arm.

${table(
  ['Arm', 'Exit code', 'Tests in the JSON report', 'Skipped', 'Unexpected', 'Test bodies run', 'The 3 broken tests', 'The fixed test'],
  quarantine.runs.map((r) => [r.arm, r.exit, r.jsonReport?.tests ?? 'no JSON report', r.jsonReport?.skipped ?? '', r.jsonReport?.unexpected ?? '', r.bodiesRun, outcomes(r, quarantine.meta.alwaysFail), outcomes(r, [quarantine.meta.fixedButStillListed])]),
)}`);

const trace = read('trace');
const traceTime = (arm) => spread(trace.runs.filter((r) => r.arm === arm).map((r) => r.testMs));
out.push(`## Trace snapshots (\`trace.json\`)

One test, ${trace.meta.test}. \`trace: { mode: 'on', snapshots }\`. Medians of ${trace.meta.repeats} runs; sizes are bytes inside the zip, after compression.

${table(
  ['`snapshots`', 'trace.zip', 'Event logs', 'Film strip (`screencast/`)', '`aria/`', '`screenshots/`', 'Files in `screenshots/`', 'Test time, median (lowest to highest)'],
  trace.summary.map((r) => (r.medianZipBytes === undefined
    ? ['trace off', '', '', '', '', '', '', traceTime(r.arm)]
    : [`\`${r.arm === 'none' ? 'false' : `{ ${r.arm.split('+').join(', ')} }`}\``, n(r.medianZipBytes), n(r.medianBytes['event logs']), n(r.medianBytes.screencast), n(r.medianBytes.aria), n(r.medianBytes.screenshots), r.medianEntries.screenshots, traceTime(r.arm)])),
)}`);

const video = read('video');
const kinds = ['passing test, attempt 1 (passed)', 'failing test, attempt 1 (failed)', 'failing test, attempt 2 (failed)', 'failing test, attempt 3 (failed)', 'flaky test, attempt 1 (failed)', 'flaky test, attempt 2 (passed)'];
const { modeRuns, versionRuns } = video.meta;
const videoTime = (version, arm) => spread(video.versions.filter((r) => r.playwright === version && r.video === arm).map((r) => r.testMs));
out.push(`## Video modes (\`video.json\`, \`modes\`)

${modeRuns.tests} tests, \`retries: ${modeRuns.retries}\`, ${modeRuns.attemptsPerRun} attempts: 7 tests pass, 2 fail on all 3 attempts, 1 fails and then passes. Videos kept per kind of attempt, the same in all ${modeRuns.repeats} runs of a mode unless marked.

${table(
  ['`video`', 'Videos kept', ...kinds, 'Median bytes'],
  video.summary.modes.map((r) => [`\`${r.mode}\``, `${range([Math.min(...r.videosPerRun), Math.max(...r.videosPerRun)])} of ${r.attempts.join('/')}`, ...kinds.map((k) => r.keptByKind[k] ?? 0), `${n(r.medianVideoBytes)}${r.sameKindsEveryRun ? '' : ' (kinds differ between runs)'}`]),
)}

## Video encoder by version (\`video.json\`, \`versions\`)

One test, ${versionRuns.test}, \`video: 'on'\` and \`video: 'off'\`. Medians of ${versionRuns.repeats} runs; test times are median (lowest to highest).

${table(
  ['Playwright', 'Codec', 'Frame size', 'File size, bytes', 'Length', 'Bytes per second', 'Test time, video off', 'Test time, video on'],
  video.summary.versions.map((r) => [r.playwright, r.codec.join(', '), r.size.join(', '), n(r.medianBytes), `${r.medianSeconds.toFixed(1)} s`, n(r.medianBytesPerSecond), videoTime(r.playwright, 'off'), videoTime(r.playwright, 'on')]),
)}`);

const control = read('control');
const c = control.summary;
out.push(`## Control: the same run ${c.runs} times (\`control.json\`)

The retries suite with nothing broken: ${control.meta.tests} tests, ${control.meta.workers} workers, \`retries: ${control.meta.retries}\`. No test is meant to fail or to be retried.

${table(
  ['Runs', 'Runs that exit 0', 'Wall time, median (lowest to highest)', 'Runs over 1.5 times the median', 'Wall time of those runs', 'Runs with a failed attempt', 'Failed attempts', 'Errors of the failed attempts'],
  [[c.runs, `${control.runs.filter((r) => r.exit === 0).length} of ${c.runs}`, spread(control.runs.map((r) => r.wallMs)), c.runsOver1p5TimesMedian, c.wallMsOfThoseRuns.map(s).join(', '), c.runsWithFailedAttempts, c.failedAttempts, Object.entries(c.failedAttemptsByError).map(([error, count]) => `${count} x \`${error}\``).join(', ')]],
)}`);

writeFileSync(join(ROOT, 'results', 'summary.md'), `${out.join('\n\n')}\n`);
console.log('results/summary.md written');
