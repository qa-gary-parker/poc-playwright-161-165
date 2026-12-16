// Records the walkthrough from results/ on stage.html, timed to the narration.
import { test, type Page } from '@playwright/test';
import { execFileSync, spawnSync } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const outDir = path.join(here, 'out');
const SPEED = process.env.SPEED ?? '1.15';
const VOICE = process.env.VOICE ?? '';
// Narration clips: NARRATE renders one line (`NARRATE [-v VOICE] -s SPEED -o out.wav "line"`), NARRATE_CHECK checks them all.
// The hash of NARRATE_KEY_FILE joins the clip cache key, so a change to that file renders every line again.
const NARRATE = process.env.NARRATE ?? '';
const NARRATE_CHECK = process.env.NARRATE_CHECK ?? '';
const keyFile = process.env.NARRATE_KEY_FILE ?? '';
const VOICE_KEY = VOICE && keyFile && fs.existsSync(keyFile) ? `${VOICE}:${crypto.createHash('sha1').update(fs.readFileSync(keyFile)).digest('hex').slice(0, 8)}` : VOICE;
// HQ=1: 2x-DPR CDP screencast instead of recordVideo, voice chain, -14 LUFS, variable pauses, room tone
const HQ = !!process.env.HQ;
const GAP = 550;
const GAP_IN = 380; // HQ: pause within a chapter
const GAP_OUT = 1000; // HQ: pause before a new chapter
// A step whose actions outlast its narration still shows its final state this long before the next step
const HOLD = 1200;
// A line may start this many seconds late. More is silence on a still screen, so the take fails.
const MAX_LATE = 1.5;
// FAST=1: no narration, one screenshot per step in out/frames, no video
const FAST = !!process.env.FAST;
// PLAN=1: render the narration, write the predicted out/narration.tsv and out/chapters.txt, no recording
const PLAN = !!process.env.PLAN;

const read = (...p: string[]) => fs.readFileSync(path.join(root, ...p), 'utf8');
const json = (name: string) => JSON.parse(read('results', `${name}.json`));

type Attempt = { retry: number; status: string; worker: number; startMs: number; durationMs: number; othersRunning: number };
type LoadRun = { strategy: string; repeat: number; exit: number; wallMs: number; unexpected: number; flaky: number; sensitive: { title: string; outcome: string; attempts: Attempt[] }[] };
type LoadSum = { strategy: string; exitCodes: number[]; medianWallMs: number; sensitiveTests: number; failed: number; flaky: number; retryAttempts: number; retryAttemptsPassed: number; retryAttemptsWithNoOtherTestRunning: number; workersUsedForRetries: number[] };
type Broken = { broken: number; immediateMedianWallMs: number; isolatedMedianWallMs: number; ratio: number };
const RET = json('retries') as { meta: { playwright: string; node: string; cpu: string; tests: number; testSleepMs: number; workers: number; retries: number; repeats: number }; summary: { load: LoadSum[]; broken: Broken[] }; load: LoadRun[] };

type LockSum = { mode: string; tests: number; settingsTests: number; exitCodes: number[]; medianWallMs: number; settingsFailedRange: number[]; settingsSkippedRange: number[]; settingsAtOnceRange: number[] };
type LockRun = { mode: string; repeat: number; wallMs: number; settingsAttempts: { title: string; status: string; startMs: number; durationMs: number }[] };
const LOCK = json('locks') as { meta: { testsPerProject: number; settingsTestsPerProject: number; testSleepMs: number; workers: number; repeats: number }; summary: LockSum[]; runs: LockRun[] };

type ShufRun = { workers: number; seed: number; exit: number; failed: string[]; testOrder: string[] };
type ShufSum = { workers: number; baselineRuns: number; baselineRunsFailed: number; shuffledRuns: number; shuffledRunsFailed: number; exposed: Record<string, number>; repeatedSeeds: number; repeatedSameTestOrder: number; repeatedSameFailures: number };
const SHUF = json('shuffle') as { meta: { files: number; tests: number; dependencies: Record<string, string> }; summary: ShufSum[]; baseline: ShufRun[]; shuffled: ShufRun[] };

type QReport = { tests: number; expected: number; unexpected: number; flaky: number; skipped: number };
type QRun = { arm: string; args: string[]; exit: number; jsonReport: QReport | null; bodiesRun: number; listed: { title: string; outcome: string; status?: string }[] };
const QUAR = json('quarantine') as { meta: { tests: number; alwaysFail: string[]; fixedButStillListed: string }; runs: QRun[] };

type TraceSum = { arm: string; medianTestMs: number; medianZipBytes?: number; medianBytes?: Record<string, number>; medianEntries?: Record<string, number> };
const TRACE = json('trace') as { meta: { test: string; repeats: number }; summary: TraceSum[] };

type VidMode = { mode: string; attempts: number[]; videosPerRun: number[]; keptByKind: Record<string, number>; sameKindsEveryRun: boolean; medianVideoBytes: number };
type VidVer = { playwright: string; codec: string[]; size: string[]; medianBytes: number };
const VID = json('video') as { meta: { modeRuns: { tests: number; attemptsPerRun: number; retries: number; repeats: number }; versionRuns: { repeats: number } }; summary: { modes: VidMode[]; versions: VidVer[] } };

const CTRL = json('control') as { summary: { runs: number; exitCodes: number[]; medianWallMs: number; runsOver1p5TimesMedian: number; wallMsOfThoseRuns: number[]; failedAttempts: number; failedAttemptsInSlowRuns: number }; runs: { wallMs: number }[] };

const README = read('README.md');
const PKG = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
const RET_CFG = read('experiments', 'retries', 'playwright.config.ts');
const SUITE = read('experiments', 'retries', 'suite.spec.ts');
const ENV = read('lib', 'env.ts');
const SERVER = read('lib', 'state-server.mjs');
const FEATURE = read('experiments', 'locks', 'feature.ts');
const LOCK_CFG = read('experiments', 'locks', 'playwright.config.ts');
const SHUF_SPEC = (f: string) => read('experiments', 'shuffle', f).split('\n').filter((l) => l && !l.startsWith('import') && !l.startsWith('//')).join('\n');
const REPORTER = read('experiments', 'quarantine', 'quarantine-reporter.ts');
const QLIST = read('experiments', 'quarantine', 'quarantine.json');
const TRACE_CFG = read('experiments', 'trace', 'playwright.config.ts');

// The lines from the first one containing `from` to the next one containing `to`, without their common indent
const slice = (src: string, from: string, to: string) => {
  const ls = src.split('\n');
  const a = ls.findIndex((l) => l.includes(from));
  const b = ls.findIndex((l, i) => i >= a && l.includes(to));
  if (a < 0 || b < 0) throw new Error(`no lines from "${from}" to "${to}"`);
  const out = ls.slice(a, b + 1);
  const indent = Math.min(...out.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return out.map((l) => l.slice(indent)).join('\n');
};

const sec = (ms: number) => Math.round(ms / 100) / 10;
const kb = (bytes: number) => Math.round(bytes / 1000);
const only = <T>(xs: T[], what: string) => { if (xs.length !== 1) throw new Error(`${xs.length} matches for ${what}`); return xs[0]; };

const LOAD = (s: string) => only(RET.summary.load.filter((x) => x.strategy === s), s);
const IMM = LOAD('immediate');
const ISO = LOAD('isolated');
const loadRun = (s: string, repeat: number) => only(RET.load.filter((r) => r.strategy === s && r.repeat === repeat), `${s} run ${repeat}`);
const IMM1 = loadRun('immediate', 1);
const ISO1 = loadRun('isolated', 1);
const IMM1_FAILED = IMM1.sensitive.flatMap((t, i) => (t.outcome === 'unexpected' ? [i] : []));
const IMM1_PASSED = IMM1.sensitive.flatMap((t, i) => (t.outcome === 'flaky' ? [i] : []));
const retriesOf = (r: LoadRun) => r.sensitive.flatMap((t) => t.attempts.filter((a) => a.retry > 0));
const BROKEN = (n: number) => only(RET.summary.broken.filter((b) => b.broken === n), `${n} broken`);
const green = (codes: number[]) => codes.filter((c) => c === 0).length;

const LM = (m: string) => only(LOCK.summary.filter((x) => x.mode === m), m);
const lockRun = (m: string) => only(LOCK.runs.filter((r) => r.mode === m && r.repeat === 1), `${m} run 1`);

const DEPS = Object.keys(SHUF.meta.dependencies);
const DEP = (letter: string) => only(DEPS.filter((k) => k.startsWith(`${letter}:`)), letter);
const SH = (w: number) => only(SHUF.summary.filter((s) => s.workers === w), `${w} workers`);
const exposed = (w: number, letter: string) => SH(w).exposed[DEP(letter)];
const shuffled = (w: number) => SHUF.shuffled.filter((r) => r.workers === w).sort((a, b) => a.seed - b.seed);
const failedAt = (w: number, seed: number) => only(shuffled(w).filter((r) => r.seed === seed), `seed ${seed}`).failed.join('|');
const SAME_ACROSS = shuffled(1).filter((r) => failedAt(1, r.seed) === failedAt(4, r.seed)).length;

const Q = (arm: string) => only(QUAR.runs.filter((r) => r.arm === arm), arm);
const QNONE = Q('no quarantine');
const QSKIP = Q('skip');
const QFIXME = Q('fixme');
const QFAIL = Q('fail');
const QEXCL = Q('exclude');
const QDOT = Q('skip, with --reporter=dot on the command line');
const QADD = Q('skip, with --add-reporter=dot on the command line');

const T = (arm: string) => only(TRACE.summary.filter((t) => t.arm === arm), arm);
const ACTIONS = Number(/(\d+) actions/.exec(TRACE.meta.test)![1]);

const VM = (m: string) => only(VID.summary.modes.filter((x) => x.mode === m), m);
const kept = (m: string) => { const v = VM(m).videosPerRun; if (new Set(v).size !== 1) throw new Error(`${m} kept a different count per run`); return v[0]; };
const VV = (v: string) => only(VID.summary.versions.filter((x) => x.playwright === v), v);
const VP9_LARGER = Math.round((100 * VV('1.64.1').medianBytes) / VV('1.63.0').medianBytes) - 100;
const ON = VM('on').keptByKind;
const RFR = VM('retain-on-failure-and-retries').keptByKind;

const C = CTRL.summary;

// Every number the narration says, checked against the data before recording
const SPOKEN: [string, number, number][] = [
  ['tests in the retries suite', RET.meta.tests, 96],
  ['load-sensitive tests per run', RET.load[0].sensitive.length, 8],
  ['immediate: load-sensitive tests failed', IMM.failed, 30],
  ['load-sensitive tests over 5 runs', IMM.sensitiveTests, 40],
  ['8 tests in 5 runs', RET.load[0].sensitive.length * IMM.exitCodes.length, 40],
  ['runs per strategy', IMM.exitCodes.length, 5],
  ['immediate: runs that exit 0', green(IMM.exitCodes), 0],
  ['isolated: load-sensitive tests failed', ISO.failed, 0],
  ['isolated: runs that exit 0', green(ISO.exitCodes), 5],
  ['Node major version', Number(/^v(\d+)\./.exec(RET.meta.node)![1]), 24],
  ['runs per arm, retries', RET.meta.repeats, 5],
  ['runs per arm, locks', LOCK.meta.repeats, 5],
  ['shuffle seeds per worker count', shuffled(1).length, 100],
  ['runs per trace arm', TRACE.meta.repeats, 10],
  ['runs per video mode', VID.meta.modeRuns.repeats, 3],
  ['test sleep, ms', RET.meta.testSleepMs, 200],
  ['workers', RET.meta.workers, 8],
  ['retries', RET.meta.retries, 2],
  ['load-sensitive rule: every n-th test', Number(/i % (\d+) === 5/.exec(SUITE)![1]), 12],
  ['load-sensitive rule: fails at this many others', Number(/toBeLessThan\((\d+)\)/.exec(SUITE)![1]), 4],
  ['runs across both strategies', RET.load.length, 10],
  ['immediate run 1: unexpected', IMM1.unexpected, 6],
  ['immediate run 1: flaky', IMM1.flaky, 2],
  ['attempts per failed test', RET.meta.retries + 1, 3],
  ['immediate: retries', IMM.retryAttempts, 76],
  ['immediate: retries that passed', IMM.retryAttemptsPassed, 10],
  ['immediate: retries with no other test running', IMM.retryAttemptsWithNoOtherTestRunning, 0],
  ['isolated run 1: retries', retriesOf(ISO1).length, 8],
  ['isolated: retries', ISO.retryAttempts, 40],
  ['isolated: retries that passed', ISO.retryAttemptsPassed, 40],
  ['isolated: retries with no other test running', ISO.retryAttemptsWithNoOtherTestRunning, 40],
  ['immediate median, s', sec(IMM.medianWallMs), 5.2],
  ['isolated median, s', sec(ISO.medianWallMs), 5.7],
  ['isolated: flaky', ISO.flaky, 40],
  ['isolated: worker indexes per run (all runs)', Math.max(...ISO.workersUsedForRetries), 7],
  ['isolated: worker indexes per run (all runs, min)', Math.min(...ISO.workersUsedForRetries), 7],
  ['0 broken: immediate, s', sec(BROKEN(0).immediateMedianWallMs), 4.1],
  ['0 broken: isolated, s', sec(BROKEN(0).isolatedMedianWallMs), 4.1],
  ['8 broken: immediate, s', sec(BROKEN(8).immediateMedianWallMs), 5.5],
  ['8 broken: isolated, s', sec(BROKEN(8).isolatedMedianWallMs), 10.3],
  ['24 broken: immediate, s', sec(BROKEN(24).immediateMedianWallMs), 7.6],
  ['24 broken: isolated, s', sec(BROKEN(24).isolatedMedianWallMs), 28.6],
  ['96 broken: immediate, s', sec(BROKEN(96).immediateMedianWallMs), 21.4],
  ['96 broken: isolated, s', sec(BROKEN(96).isolatedMedianWallMs), 104],
  ['96 broken: ratio', BROKEN(96).ratio, 4.85],
  ['locks: tests', LOCK.meta.testsPerProject, 64],
  ['locks: files', fs.readdirSync(path.join(root, 'experiments', 'locks')).filter((f) => f.endsWith('.spec.ts') && f !== 'settings.spec.ts').length, 4],
  ['locks: workers', LOCK.meta.workers, 8],
  ['locks: settings tests', LOCK.meta.settingsTestsPerProject, 16],
  ['locks: settings tests per file', Number(/i <= (\d+); i\+\+\) \{\n\s+test\(`\$\{feature\} settings/.exec(FEATURE)![1]), 4],
  ['locks: sleep, ms', LOCK.meta.testSleepMs, 200],
  ['no protection: fewest failed', LM('none').settingsFailedRange[0], 11],
  ['no protection: most failed', LM('none').settingsFailedRange[1], 12],
  ['no protection: at once', LM('none').settingsAtOnceRange[1], 4],
  ['workers 1: median, s', sec(LM('workers1').medianWallMs), 20.9],
  ['lock: other tests', LOCK.meta.testsPerProject - LOCK.meta.settingsTestsPerProject, 48],
  ['lock: median, s', sec(LM('lock').medianWallMs), 5.2],
  ['serial: files at once', LM('serial-files').settingsAtOnceRange[1], 2],
  ['serial: failed', LM('serial-files').settingsFailedRange[1], 3],
  ['serial: fewest not run', LM('serial-files').settingsSkippedRange[0], 5],
  ['serial: most not run', LM('serial-files').settingsSkippedRange[1], 7],
  ['one file: median, s', sec(LM('one-file').medianWallMs), 5.7],
  ['exclusive: median, s', sec(LM('exclusive').medianWallMs), 6.5],
  ['2 projects: projects', (LOCK_CFG.match(/\{ name: '/g) ?? []).length, 2],
  ['2 projects: settings tests', LM('lock-2-projects').settingsTests, 32],
  ['2 projects: median, s', sec(LM('lock-2-projects').medianWallMs), 8.5],
  ['shuffle: files', SHUF.meta.files, 12],
  ['shuffle: tests per file', SHUF.meta.tests / SHUF.meta.files, 2],
  ['shuffle: dependencies', DEPS.length, 4],
  ['shuffle: baseline runs, 1 worker', SH(1).baselineRuns, 10],
  ['shuffle: baseline runs, 4 workers', SH(4).baselineRuns, 10],
  ['shuffle: baseline failed, 1 worker', SH(1).baselineRunsFailed, 0],
  ['shuffle: baseline failed, 4 workers', SH(4).baselineRunsFailed, 0],
  ['shuffle: runs failed, 1 worker', SH(1).shuffledRunsFailed, 89],
  ['shuffle: A, 1 worker', exposed(1, 'A'), 54],
  ['shuffle: B, 1 worker', exposed(1, 'B'), 46],
  ['shuffle: D, 1 worker', exposed(1, 'D'), 49],
  ['shuffle: C, 1 worker', exposed(1, 'C'), 0],
  ['shuffle: C, 4 workers', exposed(4, 'C'), 0],
  ['shuffle: shuffled runs', SHUF.shuffled.length, 200],
  ['shuffle: runs failed, 4 workers', SH(4).shuffledRunsFailed, 89],
  ['shuffle: A, 4 workers', exposed(4, 'A'), 54],
  ['shuffle: B, 4 workers', exposed(4, 'B'), 43],
  ['shuffle: D, 4 workers', exposed(4, 'D'), 48],
  ['shuffle: seeds run again', SH(1).repeatedSeeds, 10],
  ['shuffle: 1 worker, same order', SH(1).repeatedSameTestOrder, 10],
  ['shuffle: 1 worker, same failures', SH(1).repeatedSameFailures, 10],
  ['shuffle: 4 workers, order differed', SH(4).repeatedSeeds - SH(4).repeatedSameTestOrder, 10],
  ['shuffle: 4 workers, same failures', SH(4).repeatedSameFailures, 9],
  ['shuffle: same failures with 1 and 4 workers', SAME_ACROSS, 84],
  ['quarantine: tests', QUAR.meta.tests, 12],
  ['quarantine: files', fs.readdirSync(path.join(root, 'experiments', 'quarantine')).filter((f) => f.endsWith('.spec.ts')).length, 2],
  ['quarantine: always fail', QUAR.meta.alwaysFail.length, 3],
  ['quarantine: listed', JSON.parse(QLIST).length, 4],
  ['no quarantine: exit', QNONE.exit, 1],
  ['no quarantine: unexpected', QNONE.jsonReport!.unexpected, 3],
  ['skip: exit', QSKIP.exit, 0],
  ['skip: skipped', QSKIP.jsonReport!.skipped, 4],
  ['skip: bodies run', QSKIP.bodiesRun, 8],
  ['fail: broken tests run as expected failures', QFAIL.listed.filter((l) => l.outcome === 'expected' && l.status === 'failed').length, 3],
  ['exclude: tests left out', QNONE.jsonReport!.tests - QEXCL.jsonReport!.tests, 4],
  ['exclude: tests in the report', QEXCL.jsonReport!.tests, 8],
  ['exclude: tests without quarantine', QNONE.jsonReport!.tests, 12],
  ['--reporter=dot: bodies run', QDOT.bodiesRun, 12],
  ['--reporter=dot: exit', QDOT.exit, 1],
  ['--add-reporter=dot: exit', QADD.exit, 0],
  ['trace: actions', ACTIONS, 26],
  ['aria folder, whole KB', Math.floor(T('aria').medianBytes!.aria / 1000), 90],
  ['trace off: test time, s', sec(T('off').medianTestMs), 3.7],
  ['aria: test time, s', sec(T('aria').medianTestMs), 3.7],
  ['dom: zip, KB', kb(T('dom').medianZipBytes!), 646],
  ['dom+screen: zip, MB', Math.round(T('dom+screen').medianZipBytes! / 100_000) / 10, 8.1],
  ['dom+screen / dom', Math.round((10 * T('dom+screen').medianZipBytes!) / T('dom').medianZipBytes!) / 10, 12.6],
  ['dom: test time, s', sec(T('dom').medianTestMs), 3.8],
  ['dom+screen: test time, s', sec(T('dom+screen').medianTestMs), 16.1],
  ['dom+screen: screenshots', T('dom+screen').medianEntries!.screenshots, 105],
  ['snapshots false: film strip, KB', kb(T('none').medianBytes!.screencast), 632],
  ['snapshots false: zip, KB', kb(T('none').medianZipBytes!), 650],
  ['video: tests', VID.meta.modeRuns.tests, 10],
  ['video: retries', VID.meta.modeRuns.retries, 2],
  ['video: passing tests', ON['passing test, attempt 1 (passed)'], 7],
  ['video: failing tests', ON['failing test, attempt 1 (failed)'], 2],
  ['video: flaky tests', ON['flaky test, attempt 1 (failed)'], 1],
  ['video: attempts per run', VID.meta.modeRuns.attemptsPerRun, 15],
  ['on: kept', kept('on'), 15],
  ['retain-on-failure: kept', kept('retain-on-failure'), 7],
  ['on-first-retry: kept', kept('on-first-retry'), 3],
  ['retain-on-failure-and-retries: kept', kept('retain-on-failure-and-retries'), 8],
  ['on-all-retries: kept', kept('on-all-retries'), 5],
  ['retain-on-first-failure: kept', kept('retain-on-first-failure'), 3],
  ['VP9 (1.64.1) larger than VP8 (1.63.0), %', VP9_LARGER, 58],
  ['control: runs', C.runs, 50],
  ['control: slow runs', C.runsOver1p5TimesMedian, 4],
  ['control: fastest slow run, s', sec(Math.min(...C.wallMsOfThoseRuns)), 7.9],
  ['control: slowest run, s', sec(Math.max(...C.wallMsOfThoseRuns)), 11.6],
  ['control: median, s', sec(C.medianWallMs), 3.7],
  ['control: failed attempts', C.failedAttempts, 1],
  ['measure, minutes', Number(/about (\d+) minutes/.exec(README)![1]), 60],
];
for (const [what, got, said] of SPOKEN) if (got !== said) throw new Error(`narration says ${said} for ${what}, data has ${got}`);
const checks: [string, boolean][] = [
  ['Playwright 1.65.1 on an Apple M4 Max', RET.meta.playwright === '1.65.1' && RET.meta.cpu.startsWith('Apple M4 Max')],
  ['the encoder test also ran 1.63 and 1.64', VID.summary.versions.map((v) => v.playwright).filter((v) => v !== RET.meta.playwright).join() === '1.63.0,1.64.1'],
  ['the versions of the six features, from the README', ['**Isolated retries (1.62).**', '**Test locks (1.63).**', '**`--shuffle` (1.64).**', '**Quarantine from a reporter (1.62).**', '**Trace snapshots (1.63).**', '**Video (1.61, 1.64).**'].every((s) => README.includes(s))],
  ['every run is one playwright test process per runner script', ['retries', 'locks', 'shuffle', 'quarantine', 'trace', 'video'].every((e) => PKG.scripts[e] === `node scripts/run-${e}.mjs` && fs.existsSync(path.join(root, 'experiments', e)))],
  ['the env fixture is automatic and reports enter and leave', /inFlight: \[async \(\{\}, use\) => \{\n\s+await env\.enter\(\);\n\s+await use\(\);\n\s+await env\.leave\(\);\n\s+\}, \{ auto: true \}\]/.test(ENV)],
  ['the config switches the strategy on STRATEGY', RET_CFG.includes("retryStrategy: process.env.STRATEGY === 'isolated' ? 'isolated' : 'immediate'")],
  ['every first attempt failed, in all 10 runs', RET.load.every((r) => r.sensitive.every((t) => t.attempts[0].status === 'failed'))],
  ['immediate run 1: the 2 flaky tests passed on their last retry', IMM1_PASSED.length === 2 && IMM1_PASSED.every((i) => IMM1.sensitive[i].attempts.length === 3 && IMM1.sensitive[i].attempts[2].status === 'passed')],
  ['immediate run 1: the 2 retries that passed had fewer than 4 others in flight', retriesOf(IMM1).filter((a) => a.status === 'passed').every((a) => a.othersRunning < 4) && retriesOf(IMM1).filter((a) => a.status === 'passed').length === 2],
  ['isolated run 1: the 8 retries passed, alone, one at a time, after every first attempt', (() => {
    const rs = retriesOf(ISO1).sort((a, b) => a.startMs - b.startMs);
    const lastFirst = Math.max(...ISO1.sensitive.map((t) => t.attempts[0].startMs + t.attempts[0].durationMs));
    return rs.every((a, i) => a.status === 'passed' && a.othersRunning === 0 && a.startMs > lastFirst && (i === 0 || a.startMs >= rs[i - 1].startMs + rs[i - 1].durationMs));
  })()],
  ['a broken test fails, every attempt', SUITE.includes('expect(1).toBe(2);')],
  ['no protection exits 1, every other mode but serial exits 0', LM('none').exitCodes.every((c) => c === 1) && LM('serial-files').exitCodes.every((c) => c === 1) && ['workers1', 'one-file', 'lock', 'exclusive', 'lock-2-projects'].every((m) => green(LM(m).exitCodes) === 5)],
  ['lock and exclusive: 1 settings test at a time, 0 failed', ['workers1', 'one-file', 'lock', 'exclusive', 'lock-2-projects'].every((m) => LM(m).settingsAtOnceRange[1] === 1 && LM(m).settingsFailedRange[1] === 0)],
  ['lock about a quarter of workers 1', Math.round((4 * LM('lock').medianWallMs) / LM('workers1').medianWallMs) === 1],
  ['the lock is one test option, exclusive is -exclusive-', FEATURE.includes("const lock = mode === 'exclusive' ? '-exclusive-' : mode.startsWith('lock') ? 'settings' : undefined;") && FEATURE.includes('lock ? { lock } : {}')],
  ['A is orders, B checkout, C cart, D wishlist', SHUF.meta.dependencies[DEP('A')].startsWith('orders') && SHUF.meta.dependencies[DEP('B')].startsWith('checkout') && SHUF.meta.dependencies[DEP('C')].startsWith('cart') && SHUF.meta.dependencies[DEP('D')].startsWith('wishlist')],
  ['C is in a default-mode file, D in a parallel-mode file', !read('experiments', 'shuffle', '06-cart.spec.ts').includes('configure') && read('experiments', 'shuffle', '07-wishlist.spec.ts').includes("test.describe.configure({ mode: 'parallel' });")],
  ['B: maintenance mode on from the admin file', read('experiments', 'shuffle', '12-admin.spec.ts').includes("'maintenance', 'on'") && read('experiments', 'shuffle', '05-checkout.spec.ts').includes("getRecord('maintenance')).toBeNull()")],
  ['the number after --shuffle is the seed', read('scripts', 'run-shuffle.mjs').includes("['--shuffle', String(seed)]")],
  ['cart: add item before remove item in all 200 shuffled runs', SHUF.shuffled.every((r) => r.testOrder.indexOf('cart: add item') < r.testOrder.indexOf('cart: remove item'))],
  ['preprocess applies skip, fixme, fail or exclude', REPORTER.includes("type Action = 'skip' | 'fixme' | 'fail' | 'exclude';") && REPORTER.includes('async preprocess(')],
  ['fixme does what skip does', QFIXME.exit === 0 && QFIXME.jsonReport!.skipped === 4 && QFIXME.bodiesRun === 8],
  ['fail: exit 1, the fixed test passed and is unexpected', QFAIL.exit === 1 && QFAIL.jsonReport!.unexpected === 1 && QFAIL.listed.find((l) => l.title === QUAR.meta.fixedButStillListed)!.outcome === 'unexpected'],
  ['exclude: exit 0', QEXCL.exit === 0],
  ['--reporter=dot: no JSON report', QDOT.jsonReport === null && QDOT.args[0] === '--reporter=dot'],
  ['--add-reporter=dot: 4 skipped, 8 bodies run', QADD.jsonReport!.skipped === 4 && QADD.bodiesRun === 8],
  ['every trace has a film strip', TRACE.summary.filter((t) => t.arm !== 'off').every((t) => t.medianEntries!.screencast > 0)],
  ['snapshots false is the none arm', TRACE_CFG.includes("snapshots: arm === 'none' ? false")],
  ['snapshots false is not smaller than dom', T('none').medianZipBytes! > T('dom').medianZipBytes!],
  ['every video mode kept the same kinds in every run', VID.summary.modes.every((m) => m.sameKindsEveryRun)],
  ['retain-on-failure-and-retries kept the passing retry of the flaky test', RFR['flaky test, attempt 2 (passed)'] === 1],
  ['retain-on-first-failure: one per failing or flaky test', Object.keys(VM('retain-on-first-failure').keptByKind).every((k) => k.endsWith('attempt 1 (failed)'))],
  ['VP8 on 1.63.0, VP9 on 1.64.1, same frame size', VV('1.63.0').codec.join() === 'vp8' && VV('1.64.1').codec.join() === 'vp9' && VV('1.63.0').size.join() === '800x450' && VV('1.64.1').size.join() === '800x450'],
  ['the one failed attempt was in a slow run, and every control run exited 0', C.failedAttemptsInSlowRuns === 1 && C.exitCodes.join() === '0'],
  ['measure rewrites results/', README.includes('rewrites results/')],
  ['summary rebuilds the tables', PKG.scripts.summary === 'node scripts/summarise.mjs' && README.includes('rebuilds results/summary.md')],
];
for (const [what, ok] of checks) if (!ok) throw new Error(`narration says: ${what}`);

function speech(text: string) {
  if (FAST) return { wav: '', seconds: 0.3 };
  const dir = path.join(outDir, 'audio');
  fs.mkdirSync(dir, { recursive: true });
  const wav = path.join(dir, crypto.createHash('sha1').update(VOICE_KEY + SPEED + text).digest('hex').slice(0, 12) + '.wav');
  if (!fs.existsSync(wav)) {
    if (!NARRATE) throw new Error(`no clip for "${text}" and no NARRATE command`);
    execFileSync(NARRATE, [...(VOICE ? ['-v', VOICE] : []), '-s', SPEED, '-o', wav, text]);
  }
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', wav], { encoding: 'utf8' }));
  return { wav, seconds };
}

type Stage = (fn: string, ...args: unknown[]) => Promise<void>;
type Step = { ch?: string; cap: string; say: string; act?: (S: Stage, page: Page) => Promise<unknown> };

const pad2 = (n: number) => String(n).padStart(2, '0');
const outcome = (o: string) => (o === 'flaky' ? '<span class="w">flaky</span>' : o === 'unexpected' ? '<span class="r">failed</span>' : '<span class="g">passed</span>');
const attemptColor = (status: string) => (status === 'passed' ? 'pass' : status === 'skipped' ? 'muted' : 'fail');
const retryTimeline = (S: Stage, r: LoadRun, title: string) => S('timeline', title, `results/retries.json · run 1 of 5 · one bar per attempt · red failed, green passed`,
  r.sensitive.map((t) => [`test ${t.title.slice(0, 2)}`, t.attempts.map((a) => [a.startMs, a.durationMs, attemptColor(a.status)]), outcome(t.outcome)]), 6000);
const lockTimeline = (S: Stage, m: string, title: string) => S('timeline', title, `results/locks.json · run 1 of 5 · the 16 settings tests · grey: not run`,
  lockRun(m).settingsAttempts.map((a) => [a.title, [[a.startMs, Math.max(a.durationMs, 40), attemptColor(a.status)]], a.status === 'passed' ? '<span class="g">passed</span>' : a.status === 'skipped' ? '<span class="m">not run</span>' : '<span class="r">failed</span>']), 5000, 'dense');
const lockBar = (S: Stage, label: string, m: string, color: string, settled = false) => S('bar', label, sec(LM(m).medianWallMs), 22, color, `s · ${green(LM(m).exitCodes)}/5 green`, settled);
// Rows before `shown` were on an earlier chart: they appear settled, so only the new rows count up
const lockChart = async (S: Stage, upTo: number, shown: number) => {
  await S('clear');
  await S('chart', 'Wall time, median of 5 runs', 'results/locks.json · 64 tests · 8 workers', 'wide');
  const rows: [string, string, string][] = [
    ['no protection', 'none', 'fail'],
    ['workers: 1', 'workers1', 'warn'],
    ["{ lock: 'settings' }", 'lock', 'pass'],
    ['serial mode in each file', 'serial-files', 'fail'],
    ['16 settings tests, one file', 'one-file', 'blue'],
  ];
  for (const [i, [label, m, color]] of rows.slice(0, upTo).entries()) await lockBar(S, label, m, color, i < shown);
};
const shuffleGrid = (S: Stage, w: number) => S('grid', `--shuffle, seeds 1 to 100, ${w} worker${w > 1 ? 's' : ''}`, 'results/shuffle.json · red: the dependent test failed with that seed', [['seed 1 → 100', 100]],
  [
    ...['A', 'B', 'C', 'D'].map((l) => [`${l} ${SHUF.meta.dependencies[DEP(l)].split(':')[0]}`, shuffled(w).map((r) => (r.failed.includes(SHUF.meta.dependencies[DEP(l)]) ? 'S' : '.')).join(''), `${exposed(w, l)} of 100`]),
    ['any failure', shuffled(w).map((r) => (r.exit ? 'S' : '.')).join(''), `${SH(w).shuffledRunsFailed} of 100`],
  ]);
const QCOLS = [27, 6, 7, 9, 12];
const qrow = (cells: (string | number)[]) => cells.map((c, i) => String(c).padEnd(QCOLS[i] ?? 0)).join('');
const qline = (label: string, r: QRun) => { if (!r.jsonReport) throw new Error(`${r.arm}: no JSON report`); return qrow([label, r.exit, r.jsonReport.tests, r.jsonReport.skipped, r.jsonReport.unexpected, r.bodiesRun]); };
const QDOT_LINE = qrow(['skip + --reporter=dot', QDOT.exit, 'no JSON report'.padEnd(QCOLS[2] + QCOLS[3] + QCOLS[4]), QDOT.bodiesRun]);
const featureCard = (n: number) => {
  const items = [
    ['isolated retries', '1.62'], ['test locks', '1.63'], ['--shuffle', '1.64'],
    ['quarantine from a reporter', '1.62'], ['trace snapshots', '1.63'], ['video modes and encoder', '1.61, 1.64'],
  ];
  return `<h1>Six runner features</h1><ul>${items.map(([f, v], i) => `<li${n >= 0 && i !== n ? ' class="dim"' : ''}><b>${i + 1}</b>${f} <span style="display:inline;margin-left:14px">${v}</span></li>`).join('')}</ul>`;
};
const change = (n: number, text: string, note: string) => `<li><b>${n}</b>${text}<span>${note}</span></li>`;

const steps: Step[] = [
  {
    ch: 'The problem',
    cap: '96 tests · 8 of them fail when the machine is busy',
    say: 'Eight of the ninety-six tests in this Playwright suite fail when the machine is busy. Retries are meant to save them.',
    act: (S) => S('grid', '96 tests, 8 workers, retries: 2', 'experiments/retries · red: fails when 4 or more other tests are in flight', [['', 12]],
      Array.from({ length: 8 }, (_, r) => [`${pad2(r * 12)} to ${pad2(r * 12 + 11)}`, Array.from({ length: 12 }, (_, i) => (i === 5 ? 'S' : 'K')).join(''), ''])),
  },
  {
    cap: '8 tests × 5 runs = 40 results · default retries: 30 failed',
    say: 'I ran the suite five times. Eight tests in five runs is forty results. With the default retries, thirty of those forty still failed, and all five runs went red.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>${RET.load[0].sensitive.length} tests × ${IMM.exitCodes.length} runs = ${IMM.sensitiveTests} results</h1><div class="cols"><div class="col"><b class="r">${IMM.failed} of ${IMM.sensitiveTests} failed</b><span>retryStrategy: 'immediate', the default<br>${green(IMM.exitCodes)} of 5 runs green</span></div></div>`);
    },
  },
  {
    cap: "retryStrategy: 'isolated', from 1.62 · 0 of 40 failed",
    say: 'Playwright one sixty-two added one setting, retry strategy isolated. With it, zero of the forty failed, and all five runs went green.',
    act: (S) => S('append', '.cols', `<div class="col" style="animation:in .35s both"><b class="g">${ISO.failed} of ${ISO.sensitiveTests} failed</b><span>retryStrategy: 'isolated'<br>${green(ISO.exitCodes)} of 5 runs green</span></div>`),
  },
  {
    cap: 'What does it change, and what does it cost?',
    say: 'So what does that one setting change, and what does it cost you?',
    act: (S) => S('append', '.card', '<p>what changed, and what does it cost?</p>'),
  },
  {
    cap: 'Six test runner features, Playwright 1.61 to 1.65',
    say: 'This video measures six test runner features from Playwright one sixty-one to one sixty-five: isolated retries, test locks, shuffle, quarantine from a reporter, trace snapshots and video.',
    act: async (S) => {
      await S('clear');
      await S('card', featureCard(-1));
    },
  },
  {
    cap: 'Three costs: run time · trust in the result · artifacts',
    say: 'Each one is checked against three costs: how long a run takes, whether a red or green result can be trusted, and how much a run leaves behind.',
    act: async (S) => {
      await S('clear');
      await S('card', '<h1>Three costs</h1><div class="cols"><div class="col"><b class="b">time</b><span>how long a run takes</span></div><div class="col"><b class="w">trust</b><span>whether red or green can be trusted</span></div><div class="col"><b class="m">artifacts</b><span>what a run leaves behind</span></div></div>');
    },
  },
  {
    ch: 'The setup',
    cap: 'Playwright 1.65.1 · Chromium · Node 24 · one Apple M4 Max',
    say: 'Everything ran on Playwright one sixty-five point one with Chromium, on Node twenty-four, on one Mac with an M four Max chip. The video encoder test also ran one sixty-three and one sixty-four.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>The setup</h1><ul><li><b>›</b>Playwright ${RET.meta.playwright}, Chromium headless</li><li><b>›</b>Node ${RET.meta.node}</li><li><b>›</b>${RET.meta.cpu}, macOS</li><li><b>›</b>video encoder test: also ${VID.summary.versions.filter((v) => v.playwright !== RET.meta.playwright).map((v) => v.playwright).join(' and ')}</li></ul><p class="src">every results file records these in meta</p>`);
    },
  },
  {
    cap: 'One folder and one runner per experiment',
    say: 'Each experiment has its own folder and runner. A run is one full playwright test process, and the runner reads its JSON report.',
    act: async (S) => {
      await S('clear');
      await S('term', 'x', 'experiments and runners', 'pass', 'mid');
      await S('code', 'x', ['retries', 'locks', 'shuffle', 'quarantine', 'trace', 'video'].map((e) => `${`experiments/${e}/`.padEnd(24)}${`npm run ${e}`.padEnd(22)}results/${e}.json`).join('\n'));
    },
  },
  {
    cap: 'lib/state-server.mjs: a stand-in for a shared test environment',
    say: 'The retries, locks and shuffle tests open no browser. They sleep and call a small local server that stands in for a shared test environment.',
    act: async (S) => {
      await S('clear');
      await S('term', 'srv', 'lib/state-server.mjs', 'blue');
      await S('code', 'srv', slice(SERVER, 'switch (url.pathname)', "case '/delete'") + '\n  …\n}');
      await S('mark', 'srv', "case '/inflight'");
    },
  },
  {
    cap: 'An automatic fixture reports each test in flight',
    say: 'An automatic fixture tells the server when each test starts and ends, so the server knows how many tests are in flight.',
    act: async (S) => {
      await S('clear');
      await S('term', 'env', 'lib/env.ts', 'blue', 'mid');
      await S('code', 'env', slice(ENV, 'export function tracked', 'return { test, env }') + '\n}');
      await S('mark', 'env', 'auto: true');
    },
  },
  {
    cap: 'Traces and videos: a local task board page',
    say: 'The trace and video tests drive this task board, a static page with a form, a filter and a list.',
    act: async (S) => {
      await S('clear');
      await S('shot', 'out/board.png', 'experiments/app/index.html', 'wide');
    },
  },
  {
    cap: '5 runs per arm · seeds 1 to 100 · 10 per trace arm · 3 per video mode',
    say: 'Five runs per arm for retries and locks, seeds one to one hundred for shuffle, ten runs per trace arm, and three per video mode. Every number in this video comes from the results files in the repo.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>Runs</h1><ul><li><b>›</b>${RET.meta.repeats} runs per arm, retries and locks</li><li><b>›</b>100 seeds for shuffle, with 1 and with 4 workers</li><li><b>›</b>${TRACE.meta.repeats} runs per trace arm</li><li><b>›</b>${VID.meta.modeRuns.repeats} runs per video mode</li></ul><p class="src">every figure: results/*.json</p>`);
    },
  },
  {
    ch: 'Isolated retries (1.62)',
    cap: '96 tests · 200 ms each · 8 workers · retries: 2',
    say: 'This suite has ninety-six tests that each sleep two hundred milliseconds, on eight workers, with two retries per test.',
    act: async (S) => {
      await S('clear');
      await S('term', 'cfg', 'experiments/retries/playwright.config.ts', 'pass', 'big');
      await S('code', 'cfg', slice(RET_CFG, 'export default', 'retryStrategy').replace(/retryStrategy: .*/, 'retryStrategy: …,') + '\n  …\n});');
      await S('mark', 'cfg', 'workers: 8');
    },
  },
  {
    cap: "STRATEGY=isolated switches retryStrategy from 'immediate'",
    say: 'One environment variable switches the retry strategy between immediate, the default, and isolated.',
    act: async (S) => {
      await S('clear');
      await S('term', 'cfg', 'experiments/retries/playwright.config.ts', 'pass', 'mid');
      await S('code', 'cfg', slice(RET_CFG, 'export default', 'retryStrategy') + '\n  …\n});');
      await S('mark', 'cfg', 'retryStrategy');
    },
  },
  {
    cap: 'Every 12th test fails when 4 or more others are in flight',
    say: 'Every twelfth test counts the other tests in flight, and fails when there are four or more. That makes eight load-sensitive tests per run.',
    act: async (S) => {
      await S('clear');
      await S('term', 'suite', 'experiments/retries/suite.spec.ts', 'pass', 'mid');
      await S('code', 'suite', slice(SUITE, "if (scenario === 'load'", 'toBeLessThan(4)') + '\n  });\n}');
      await S('mark', 'suite', 'toBeLessThan(4)');
    },
  },
  {
    cap: "'immediate', run 1: the 8 load-sensitive tests, every attempt",
    say: 'Here is run one with immediate retries. Each row is a load-sensitive test, and each bar is one attempt, placed at the time it ran.',
    act: async (S) => {
      await S('clear');
      await retryTimeline(S, IMM1, "retryStrategy: 'immediate'");
    },
  },
  {
    cap: 'Every first attempt failed, in all 10 runs',
    say: 'Every first attempt failed, in all ten runs of both strategies. That is the seeded load doing its job.',
  },
  {
    cap: "'immediate': a retry starts as soon as a worker is free",
    say: 'With immediate, a retry starts as soon as a worker is free, so it runs into the same load. In this run, six tests failed all three attempts.',
    act: (S) => S('gridrows', IMM1_FAILED),
  },
  {
    cap: 'The 2 retries that passed: fewer than 4 others in flight',
    say: 'Two passed on their last retry, near the end of the run, when fewer than four other tests were in flight.',
    act: (S) => S('gridrows', IMM1_PASSED),
  },
  {
    cap: "'immediate', 5 runs: 30 of 40 failed · 10 of 76 retries passed",
    say: 'Across five runs, thirty of forty load-sensitive tests failed. Seventy-six retries ran, ten passed, and none of them ran with no other test running.',
    act: async (S) => {
      await S('clear');
      await S('chart', "retryStrategy: 'immediate', 5 runs", 'results/retries.json · summary', 'wide');
      await S('bar', 'load-sensitive tests failed', IMM.failed, IMM.sensitiveTests, 'fail', `of ${IMM.sensitiveTests}`);
      await S('bar', 'retries that passed', IMM.retryAttemptsPassed, IMM.retryAttempts, 'warn', `of ${IMM.retryAttempts}`);
      await S('bar', 'retries with 0 others running', IMM.retryAttemptsWithNoOtherTestRunning, IMM.retryAttempts, 'blue', `of ${IMM.retryAttempts}`);
    },
  },
  {
    cap: "'isolated', run 1: the retries wait for the rest of the suite",
    say: 'Now run one with isolated retries. The first attempts fail the same way. The retries wait until the rest of the suite has finished.',
    act: async (S) => {
      await S('clear');
      await retryTimeline(S, ISO1, "retryStrategy: 'isolated'");
    },
  },
  {
    cap: '8 retries, one at a time, no other test running · all 8 passed',
    say: 'Then they run one at a time, with no other test running, and all eight passed.',
  },
  {
    cap: "'isolated', 5 runs: 0 of 40 failed · 40 of 40 retries passed",
    say: 'Across five runs, zero of forty failed. Forty retries ran, all forty passed, and every one ran with no other test running. All five runs went green.',
    act: async (S) => {
      await S('clear');
      await S('chart', "retryStrategy: 'isolated', 5 runs", 'results/retries.json · summary', 'wide');
      await S('bar', 'load-sensitive tests failed', ISO.failed, ISO.sensitiveTests, 'fail', `of ${ISO.sensitiveTests}`);
      await S('bar', 'retries that passed', ISO.retryAttemptsPassed, ISO.retryAttempts, 'pass', `of ${ISO.retryAttempts}`);
      await S('bar', 'retries with 0 others running', ISO.retryAttemptsWithNoOtherTestRunning, ISO.retryAttempts, 'blue', `of ${ISO.retryAttempts}`);
    },
  },
  {
    cap: 'Median wall time: 5.2 s immediate · 5.7 s isolated',
    say: 'Here the cost is small. The median run took five point two seconds with immediate, and five point seven with isolated.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'Wall time, median of 5 runs', 'results/retries.json · 96 tests · 8 load-sensitive');
      await S('bar', "'immediate'", sec(IMM.medianWallMs), 6.5, 'blue', 's');
      await S('bar', "'isolated'", sec(ISO.medianWallMs), 6.5, 'warn', 's');
    },
  },
  {
    cap: 'Green runs, and the JSON report marks all 40 as flaky',
    say: 'The run went green but did not hide the problem. The JSON report marks all forty load-sensitive tests as flaky.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1><span class="g">${green(ISO.exitCodes)} of 5 runs green</span></h1><h2><span class="w">${ISO.flaky} of ${ISO.sensitiveTests}</span> load-sensitive tests marked flaky</h2><p class="src">results/retries.json · JSON reporter outcome</p>`);
    },
  },
  {
    cap: "Release note: 'one by one in a single worker' · report: 7 workers",
    say: 'The release note says the retries run one by one in a single worker. They did run one by one, but the report shows seven worker indexes for the eight retries of each run.',
    act: async (S) => {
      await S('clear');
      await S('card', `<blockquote>"one by one in a single worker"</blockquote><p class="src">Playwright 1.62 release notes</p><h2>one by one: <span class="g">yes</span> · worker indexes for the 8 retries: <span class="w">${ISO.workersUsedForRetries[0]}</span> in each of 5 runs</h2>`);
    },
  },
  {
    ch: 'The cost of isolated retries',
    cap: 'A broken test fails 3 times · isolated retries run one at a time',
    say: 'The cost shows when tests are really broken. A broken test fails three times, and isolated retries run every retry one at a time, after the rest of the suite.',
    act: async (S) => {
      await S('clear');
      await S('term', 'suite', 'experiments/retries/suite.spec.ts, SCENARIO=broken', 'fail', 'big');
      await S('code', 'suite', slice(SUITE, "} else if (scenario === 'broken'", 'expect(1).toBe(2)').replace(/^\} else /, '') + '\n  });\n}');
      await S('mark', 'suite', 'expect(1).toBe(2)');
    },
  },
  {
    cap: '0 broken: 4.1 s immediate · 4.1 s isolated',
    say: 'With no broken tests, both strategies took four point one seconds.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'Wall time, median of 5 runs', 'results/retries.json · tests that always fail, out of 96', 'wide');
      await S('bar', '0 broken · immediate', sec(BROKEN(0).immediateMedianWallMs), 110, 'blue', 's');
      await S('bar', '0 broken · isolated', sec(BROKEN(0).isolatedMedianWallMs), 110, 'warn', 's');
    },
  },
  {
    cap: '8 broken: 5.5 s immediate · 10.3 s isolated',
    say: 'With eight broken tests, five point five against ten point three seconds.',
    act: async (S) => {
      await S('bar', '8 broken · immediate', sec(BROKEN(8).immediateMedianWallMs), 110, 'blue', 's');
      await S('bar', '8 broken · isolated', sec(BROKEN(8).isolatedMedianWallMs), 110, 'warn', 's');
    },
  },
  {
    cap: '24 broken: red after 28.6 s instead of 7.6 s',
    say: 'For twenty-four broken tests, seven point six against twenty-eight point six. A commit that breaks twenty-four tests reports red after twenty-eight point six seconds instead of seven point six.',
    act: async (S) => {
      await S('bar', '24 broken · immediate', sec(BROKEN(24).immediateMedianWallMs), 110, 'blue', 's');
      await S('bar', '24 broken · isolated', sec(BROKEN(24).isolatedMedianWallMs), 110, 'warn', `s · ${BROKEN(24).ratio}×`);
    },
  },
  {
    cap: '96 broken: 21.4 s immediate · 104 s isolated · 4.85×',
    say: 'With all ninety-six broken, twenty-one point four against one hundred and four seconds, four point eight five times longer. The more tests break, the longer the wait for red.',
    act: async (S) => {
      await S('bar', '96 broken · immediate', sec(BROKEN(96).immediateMedianWallMs), 110, 'blue', 's');
      await S('bar', '96 broken · isolated', sec(BROKEN(96).isolatedMedianWallMs), 110, 'warn', `s · ${BROKEN(96).ratio}×`);
    },
  },
  {
    ch: 'Test locks (1.63)',
    cap: '64 tests · 4 files · 8 workers · 16 tests share one setting',
    say: 'Next, test locks, from one sixty-three. Sixty-four tests in four files, on eight workers. Sixteen of them, four per file, write one shared setting, wait two hundred milliseconds, and expect to read their own value back.',
    act: async (S) => {
      await S('clear');
      await S('term', 'f', 'experiments/locks/feature.ts', 'pass');
      await S('code', 'f', slice(FEATURE, 'function settingsTests', 'expect(await env.getSettings())') + '\n    });\n  }\n}');
      await S('mark', 'f', 'expect(await env.getSettings())');
    },
  },
  {
    cap: 'No protection: 11 to 12 of 16 failed per run · 4 at once',
    say: 'With no protection, eleven to twelve of the sixteen failed in every run, with four running at once.',
    act: async (S) => {
      await S('clear');
      await lockTimeline(S, 'none', 'No protection');
    },
  },
  {
    cap: 'The usual fix, workers: 1 · passed · 20.9 s',
    say: 'The usual fix is one worker. It passed, and took twenty point nine seconds.',
    act: (S) => lockChart(S, 2, 0),
  },
  {
    cap: "{ lock: 'settings' }: one option on the test",
    say: 'A test lock is one option on the test. Tests that name the same lock never run at the same time.',
    act: async (S) => {
      await S('clear');
      await S('term', 'f', 'experiments/locks/feature.ts', 'pass');
      await S('code', 'f', `${slice(FEATURE, 'const mode', 'const lock')}\n\n${slice(FEATURE, 'function settingsTests', 'lock ? { lock } : {}')}\n      …`);
      await S('mark', 'f', 'const lock');
      await S('mark', 'f', 'lock ? { lock } : {}');
    },
  },
  {
    cap: "{ lock: 'settings' }, run 1: one settings test at a time",
    say: 'Here is the first run with the lock. The settings tests ran one at a time, and the other forty-eight tests ran in parallel around them.',
    act: async (S) => {
      await S('clear');
      await lockTimeline(S, 'lock', "{ lock: 'settings' }");
    },
  },
  {
    cap: 'Lock: 5.2 s · workers: 1: 20.9 s · about a quarter of the time',
    say: 'All sixteen passed in every run, in a median of five point two seconds. That is about a quarter of the time of one worker.',
    act: (S) => lockChart(S, 3, 2),
  },
  {
    cap: 'Serial mode in each file: 3 failed · 5 to 7 not run',
    say: 'Serial mode in each file did not help. It orders the tests inside one file, so settings tests from two files still ran at once. Three failed in every run, and each failure skipped the rest of its group, so five to seven more did not run.',
    act: async (S) => {
      await S('clear');
      await lockTimeline(S, 'serial-files', 'serial mode in each file');
    },
  },
  {
    cap: 'All 16 settings tests in one file: passed · 5.7 s',
    say: 'Moving all sixteen into one file passed in five point seven seconds, but it groups tests by the state they touch, not by the feature they test.',
    act: (S) => lockChart(S, 5, 3),
  },
  {
    cap: "{ lock: '-exclusive-' }, from 1.65: passed · 6.5 s",
    say: 'One sixty-five added an exclusive lock. Each of those tests waits until no other test runs at all. It passed in six point five seconds.',
    act: (S) => lockBar(S, "{ lock: '-exclusive-' }", 'exclusive', 'pass'),
  },
  {
    cap: 'Lock, 2 projects: 32 settings tests, never 2 at once · 8.5 s',
    say: 'The lock also held across two projects: thirty-two settings tests, never two at once, in eight point five seconds.',
    act: (S) => lockBar(S, 'lock, 2 projects, 128 tests', 'lock-2-projects', 'pass'),
  },
  {
    ch: 'Shuffle (1.64)',
    cap: 'npx playwright test --shuffle 17',
    say: 'Shuffle, from one sixty-four, runs a suite in a random order, and the number on the command line is the seed for that order.',
    act: async (S) => {
      await S('clear');
      await S('term', 't', 'terminal', 'pass', 'big');
      await S('type', 't', 'npx playwright test --shuffle 17');
    },
  },
  {
    cap: '12 files · 2 tests each · 4 seeded order dependencies',
    say: 'This suite has twelve files with two tests each, and four seeded order dependencies.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>4 order dependencies</h1><ul>${['A', 'B', 'C', 'D'].map((l) => `<li><b class="w">${l}</b>${SHUF.meta.dependencies[DEP(l)]}<span>${DEP(l).slice(3)}</span></li>`).join('')}</ul>`);
    },
  },
  {
    cap: 'A: needs a record · B: broken by maintenance mode',
    say: 'A, the orders test needs a user that an earlier file creates. B, the checkout test breaks when a later file turns maintenance mode on.',
    act: async (S) => {
      await S('clear');
      await S('term', 'a', 'A · 11-orders.spec.ts', 'warn');
      await S('term', 'b', 'B · 05-checkout.spec.ts', 'warn');
      await S('code', 'a', SHUF_SPEC('11-orders.spec.ts'));
      await S('code', 'b', SHUF_SPEC('05-checkout.spec.ts'));
    },
  },
  {
    cap: 'C: in a default-mode file · D: in a parallel-mode file',
    say: 'C and D are two tests in one file, where the second needs the first. C is in a default mode file, and D in a parallel mode file.',
    act: async (S) => {
      await S('clear');
      await S('term', 'c', 'C · 06-cart.spec.ts', 'warn');
      await S('term', 'd', 'D · 07-wishlist.spec.ts', 'warn');
      await S('code', 'c', SHUF_SPEC('06-cart.spec.ts'));
      await S('code', 'd', SHUF_SPEC('07-wishlist.spec.ts'));
      await S('mark', 'd', "mode: 'parallel'");
    },
  },
  {
    cap: 'Without --shuffle: 0 of 10 runs failed, with 1 and with 4 workers',
    say: 'Without shuffle, zero of ten runs failed, with one worker and with four. Every dependency stayed hidden.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'Without --shuffle, in file order', 'results/shuffle.json · baseline', 'wide');
      await S('bar', '1 worker: runs failed', SH(1).baselineRunsFailed, SH(1).baselineRuns, 'pass', `of ${SH(1).baselineRuns}`);
      await S('bar', '4 workers: runs failed', SH(4).baselineRunsFailed, SH(4).baselineRuns, 'pass', `of ${SH(4).baselineRuns}`);
    },
  },
  {
    cap: 'Seeds 1 to 100, 1 worker: 89 runs failed',
    say: 'With seeds one to one hundred on one worker, eighty-nine runs failed.',
    act: async (S) => {
      await S('clear');
      await shuffleGrid(S, 1);
      await S('gridrows', [4]);
    },
  },
  {
    cap: 'A failed in 54 runs · B in 46 · D in 49 · C in none',
    say: 'Dependency A failed in fifty-four runs, B in forty-six, and D in forty-nine. C never failed.',
    act: (S) => S('gridrows', [0, 1, 2, 3]),
  },
  {
    cap: '4 workers: 89 failed · A 54 · B 43 · D 48 · C 0',
    say: 'With four workers, eighty-nine runs failed again. A fifty-four, B forty-three, D forty-eight, and C still zero.',
    act: async (S) => {
      await S('clear');
      await shuffleGrid(S, 4);
    },
  },
  {
    cap: 'C: its two tests ran in file order in all 200 shuffled runs',
    say: 'Shuffle reordered the files, and the tests inside the parallel mode file. It did not reorder a default mode file. In all two hundred shuffled runs, the two tests of C ran in file order.',
    act: (S) => S('gridrows', [2]),
  },
  {
    cap: 'A failure is only useful if the seed replays it',
    say: 'A failure is only useful if the seed replays it. So I ran seeds one to ten a second time.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'Seeds 1 to 10, run a second time', 'results/shuffle.json · repeated', 'wide');
    },
  },
  {
    cap: '1 worker: same test order and same failures, 10 of 10',
    say: 'With one worker, each seed gave the same test order and the same failures, ten of ten.',
    act: async (S) => {
      await S('group', '1 worker');
      await S('bar', 'same test order', SH(1).repeatedSameTestOrder, 10, 'pass', 'of 10');
      await S('bar', 'same failed tests', SH(1).repeatedSameFailures, 10, 'pass', 'of 10');
    },
  },
  {
    cap: '4 workers: order differed 10 of 10 · failures matched 9 of 10',
    say: 'With four workers, the test order differed in ten of ten, and the failures matched in nine of ten.',
    act: async (S) => {
      await S('group', '4 workers');
      await S('bar', 'same test order', SH(4).repeatedSameTestOrder, 10, 'fail', 'of 10');
      await S('bar', 'same failed tests', SH(4).repeatedSameFailures, 10, 'warn', 'of 10');
    },
  },
  {
    cap: 'Same failed tests with 1 and with 4 workers: 84 of 100 seeds',
    say: 'The worker count is part of the replay. Only eighty-four of one hundred seeds gave the same failed tests with one worker and with four.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'The same seed, 1 worker against 4 workers', 'results/shuffle.json · seeds 1 to 100', 'wide');
      await S('bar', 'same failed tests', SAME_ACROSS, 100, 'warn', 'of 100');
    },
  },
  {
    ch: 'Quarantine in a reporter (1.62)',
    cap: 'Reporter.preprocess(): runs before the tests, gets a TestRun',
    say: 'One sixty-two gave reporters a preprocess step. It runs before the tests, and can skip, fix me, fail or exclude any test.',
    act: async (S) => {
      await S('clear');
      await S('term', 'r', 'experiments/quarantine/quarantine-reporter.ts', 'blue');
      await S('code', 'r', slice(REPORTER, "type Action", "printsToStdio").replace(/\n\s+printsToStdio.*$/, '\n  …\n}'));
      await S('mark', 'r', 'async preprocess');
    },
  },
  {
    cap: '12 tests · 3 always fail · the list: those 3 + 1 fixed test',
    say: 'This reporter applies one action to every test on a list. Twelve tests in two files, and three fail every time. The list names those three, and one test that was fixed and is still listed.',
    act: async (S) => {
      await S('clear');
      await S('term', 'q', 'experiments/quarantine/quarantine.json', 'warn', 'big');
      await S('code', 'q', QLIST);
      await S('mark', 'q', QUAR.meta.fixedButStillListed);
    },
  },
  {
    cap: 'No quarantine: exit 1 · 3 unexpected failures',
    say: 'With no quarantine, the run exits one, with three unexpected failures.',
    act: async (S) => {
      await S('clear');
      await S('term', 'tab', 'results/quarantine.json · one run per arm', 'warn', 'big');
      await S('code', 'tab', qrow(['arm', 'exit', 'tests', 'skipped', 'unexpected', 'bodies run']));
      await S('code', 'tab', qline('no quarantine', QNONE));
      await S('mark', 'tab', 'no quarantine');
    },
  },
  {
    cap: 'skip: exit 0 · 4 skipped · 8 test bodies run · no test file changed',
    say: 'Skip turned that into exit zero. Four tests were skipped, eight test bodies ran, and no test file changed. Fix me did the same.',
    act: async (S) => {
      await S('code', 'tab', qline('skip', QSKIP));
      await S('code', 'tab', qline('fixme', QFIXME));
      await S('mark', 'tab', 'skip ');
      await S('mark', 'tab', 'fixme ');
    },
  },
  {
    cap: 'fail: exit 1 · the fixed test passed, which is unexpected',
    say: 'Fail ran the three broken tests as expected failures. The fixed test passed, which counts as unexpected, so the run stayed red until the list is cleaned up.',
    act: async (S) => {
      await S('code', 'tab', qline('fail', QFAIL));
      await S('mark', 'tab', 'fail ');
    },
  },
  {
    cap: 'exclude: exit 0 · the report counts 8 tests, not 12',
    say: 'Exclude removed the four tests from the report. It counts eight tests, not twelve.',
    act: async (S) => {
      await S('code', 'tab', qline('exclude', QEXCL));
      await S('mark', 'tab', 'exclude ');
    },
  },
  {
    cap: '--reporter=dot: replaces every reporter · exit 1 · 12 bodies run',
    say: 'The trap is the command line. The reporter flag replaced every reporter of the config, the quarantine too. No JSON report, all twelve bodies ran, and the run exited one.',
    act: async (S) => {
      await S('code', 'tab', QDOT_LINE);
      await S('mark', 'tab', '--reporter=dot');
    },
  },
  {
    cap: '--add-reporter=dot, from 1.63: the quarantine stays on · exit 0',
    say: 'The add reporter flag, from one sixty-three, adds to the config\'s list instead, and kept the quarantine on. Exit zero.',
    act: async (S) => {
      await S('code', 'tab', qline('skip + --add-reporter=dot', QADD));
      await S('mark', 'tab', '--add-reporter=dot');
    },
  },
  {
    cap: 'Not visible in the test files · one CI flag turns it off',
    say: 'So a quarantine in a reporter is not visible in the test files, and one C I flag turns it off.',
    act: async (S) => {
      await S('clear');
      await S('card', '<h1>A quarantine in a reporter</h1><ul><li><b class="w">›</b>not visible in the test files</li><li><b class="r">›</b>--reporter on the command line turns it off</li><li><b class="g">›</b>--add-reporter keeps it on</li></ul>');
    },
  },
  {
    ch: 'Trace snapshots (1.63)',
    cap: "trace: { mode: 'on', snapshots: { dom, aria, screen } }",
    say: 'One sixty-three lets you choose the trace snapshots: DOM, aria and screen. One test with twenty-six actions on the task board, ten runs per setting.',
    act: async (S) => {
      await S('clear');
      await S('term', 'tc', 'experiments/trace/playwright.config.ts', 'pass', 'dense');
      await S('code', 'tc', `${slice(TRACE_CFG, '// TRACE:', 'const has')}\n\n${slice(TRACE_CFG, 'use: {', 'trace:')}\n},`);
      await S('mark', 'tc', 'snapshots:');
    },
  },
  {
    cap: 'aria: an aria/ folder of 90,527 bytes · 3.7 s, same as trace off',
    say: 'The aria snapshots were cheap. They added a folder of just over ninety kilobytes, and the median test time matched trace off, three point seven seconds.',
    act: async (S) => {
      await S('clear');
      await S('chart', "snapshots: { aria: true }", 'results/trace.json · medians of 10 runs', 'wide');
      await S('group', 'aria/ folder in trace.zip, bytes');
      await S('bar', '{ aria }', T('aria').medianBytes!.aria, 100000, 'pass', 'bytes');
      await S('group', 'test time');
      await S('bar', 'trace off', sec(T('off').medianTestMs), 5, 'blue', 's');
      await S('bar', '{ aria }', sec(T('aria').medianTestMs), 5, 'pass', 's');
    },
  },
  {
    cap: 'screen: trace.zip 646,309 → 8,137,512 bytes · 12.6× larger',
    say: 'Screen snapshots are not cheap. They took the trace from six hundred and forty-six kilobytes to eight point one megabytes, twelve point six times larger.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'snapshots: { screen: true }', 'results/trace.json · medians of 10 runs', 'wide');
      await S('group', 'trace.zip, bytes');
      await S('bar', '{ dom }', T('dom').medianZipBytes!, 8_500_000, 'blue', 'bytes');
      await S('bar', '{ dom, screen }', T('dom+screen').medianZipBytes!, 8_500_000, 'fail', 'bytes');
    },
  },
  {
    cap: 'Test time: 3.8 s → 16.1 s · 105 screenshots',
    say: 'The test went from three point eight to sixteen point one seconds, for one hundred and five screenshots.',
    act: async (S) => {
      await S('group', 'test time');
      await S('bar', '{ dom }', sec(T('dom').medianTestMs), 17, 'blue', 's');
      await S('bar', '{ dom, screen }', sec(T('dom+screen').medianTestMs), 17, 'fail', 's');
    },
  },
  {
    cap: 'snapshots: false · 650,165 bytes · the film strip is 631,677',
    say: 'Turning snapshots off did not make the trace smaller on this page. Most of the zip is the film strip, and it stays: six hundred and thirty-two kilobytes out of six hundred and fifty.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'snapshots: false', 'results/trace.json · trace.zip, medians of 10 runs', 'wide');
      await S('stack', 'snapshots: false', [[T('none').medianBytes!.screencast, 'warn'], [T('none').medianZipBytes! - T('none').medianBytes!.screencast, 'muted']], 700000, 'bytes');
      await S('bar', '{ dom }', T('dom').medianZipBytes!, 700000, 'blue', 'bytes');
      await S('key', [['film strip', 'warn'], ['everything else', 'muted']]);
    },
  },
  {
    cap: 'The film strip and the screenshots are images of the page',
    say: 'The film strip and the screenshots are both images of the page. Check what is on screen before you share a trace.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>Images in every trace here</h1><ul><li><b class="w">›</b>the film strip: in every trace, snapshots on or off</li><li><b class="r">›</b>screen snapshots: ${T('dom+screen').medianEntries!.screenshots} more screenshots</li></ul><p>check what is on screen before you share a trace</p>`);
    },
  },
  {
    ch: 'Video modes (1.61, 1.64)',
    cap: '10 tests · retries: 2 · 7 pass, 2 fail, 1 flaky · 15 attempts',
    say: 'One sixty-one added three video modes. Ten tests with two retries: seven pass, two fail on every attempt, and one fails and then passes. That is fifteen attempts.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>${VID.meta.modeRuns.tests} tests, retries: ${VID.meta.modeRuns.retries}</h1><div class="cols"><div class="col"><b class="g">7 pass</b><span>1 attempt each</span></div><div class="col"><b class="r">2 fail</b><span>3 attempts each</span></div><div class="col"><b class="w">1 flaky</b><span>fails, then passes</span></div></div><p>${VID.meta.modeRuns.attemptsPerRun} attempts per run · 3 runs per mode</p>`);
    },
  },
  {
    cap: 'Videos kept: on 15 · retain-on-failure 7 · on-first-retry 3',
    say: 'Video on kept all fifteen. Retain on failure kept seven, and on first retry kept three.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'Videos kept, of 15 attempts', 'results/video.json · the same count in every run', 'wide');
      await S('bar', 'on', kept('on'), 15, 'muted', 'videos');
      await S('bar', 'retain-on-failure', kept('retain-on-failure'), 15, 'blue', 'videos');
      await S('bar', 'on-first-retry', kept('on-first-retry'), 15, 'blue', 'videos');
    },
  },
  {
    cap: 'New in 1.61: 8, 5 and 3 videos kept',
    say: 'Of the new modes, retain on failure and retries kept eight, on all retries kept five, and retain on first failure kept three: one video per failing or flaky test.',
    act: async (S) => {
      await S('group', 'new in 1.61');
      await S('bar', 'retain-on-failure-and-retries', kept('retain-on-failure-and-retries'), 15, 'pass', 'videos');
      await S('bar', 'on-all-retries', kept('on-all-retries'), 15, 'pass', 'videos');
      await S('bar', 'retain-on-first-failure', kept('retain-on-first-failure'), 15, 'pass', 'videos');
    },
  },
  {
    cap: 'retain-on-failure-and-retries: the flaky test fails, then passes',
    say: 'Retain on failure and retries also keeps the passing retry of the flaky test, so you can watch it fail and then pass.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>retain-on-failure-and-retries</h1><ul><li><b class="r">${RFR['failing test, attempt 1 (failed)'] + RFR['failing test, attempt 2 (failed)'] + RFR['failing test, attempt 3 (failed)']}</b>failed attempts of the 2 failing tests</li><li><b class="r">${RFR['flaky test, attempt 1 (failed)']}</b>failed first attempt of the flaky test</li><li><b class="g">${RFR['flaky test, attempt 2 (passed)']}</b>passing retry of the flaky test</li></ul>`);
    },
  },
  {
    cap: '1.64: the encoder changed from VP8 to VP9',
    say: 'One sixty-four changed the video encoder from V P eight to V P nine. The release note promises smaller files at the same or better quality.',
    act: async (S) => {
      await S('clear');
      await S('card', '<h1>1.64: VP8 → VP9</h1><p>release note: less CPU, smaller files, the same or better quality</p>');
    },
  },
  {
    cap: 'Same test, 800x450: VP9 on 1.64.1 was 58% larger than VP8',
    say: 'On this page, the V P nine file was fifty-eight percent larger, not smaller.',
    act: async (S) => {
      await S('clear');
      await S('chart', 'One test, two passes over the task board', 'results/video.json · 800x450 · median of 5 runs', 'wide');
      for (const v of VID.summary.versions) await S('bar', `${v.playwright} · ${v.codec[0]}`, v.medianBytes, 500000, v.codec[0] === 'vp8' ? 'blue' : 'warn', v.playwright === '1.64.1' ? `bytes · +${VP9_LARGER}%` : 'bytes');
    },
  },
  {
    cap: 'CPU use and picture quality: not measured',
    say: 'I did not measure C P U use or picture quality, so the rest of that claim is untested here.',
    act: (S) => S('key', [['CPU use: not measured', 'muted'], ['picture quality: not measured', 'muted']]),
  },
  {
    ch: 'What did not work',
    cap: 'serial across files · shuffle in a default-mode file · snapshots: false',
    say: 'Three things did not work. Serial mode did not protect shared state across files. Shuffle never exposed the dependency inside a default mode file. And snapshots false did not make the trace smaller.',
    act: async (S) => {
      await S('clear');
      await S('card', '<h1>What did not work</h1><ul><li><b class="r">1</b>serial mode across files<span>3 failed, 5 to 7 not run, every run</span></li><li><b class="r">2</b>--shuffle inside a default-mode file<span>0 of 200 shuffled runs</span></li><li><b class="r">3</b>snapshots: false<span>not smaller than { dom }</span></li></ul>');
    },
  },
  {
    cap: '50 identical runs: 4 took 7.9 to 11.6 s · median 3.7 s',
    say: 'And a run can stall on this machine. In fifty identical runs, four took seven point nine to eleven point six seconds, against a median of three point seven. I did not find the cause.',
    act: async (S) => {
      await S('clear');
      await S('grid', 'Control: the same run, 50 times', 'results/control.json · 96 tests, 0 broken · red: over 1.5 times the median', [['run 1 → 50', 50]],
        [['runs', CTRL.runs.map((r) => (r.wallMs > 1.5 * C.medianWallMs ? 'S' : 'K')).join(''), `${C.runsOver1p5TimesMedian} slow`]]);
    },
  },
  {
    cap: '1 failed call to the local server in 50 runs · passed on retry',
    say: 'In one of the slow runs, a test\'s call to the local server failed once, and the test passed on retry.',
  },
  {
    ch: 'Limits',
    cap: 'Seeded suites: the counts come from the seeded rules',
    say: 'The suites are seeded. Counts like thirty of forty come from the seeded rules: four tests in flight, eight workers, two hundred millisecond tests. They are not rates for a real suite.',
    act: async (S) => {
      await S('clear');
      await S('card', '<h1>Limits</h1><ul><li><b class="w">›</b>seeded suites: the counts are not rates for a real suite</li></ul>');
    },
  },
  {
    cap: 'One machine · Chromium only · one page · one run per quarantine arm',
    say: 'One machine with other programs running, Chromium only, one page for traces and videos, and one run per quarantine arm.',
    act: (S) => S('append', '.card ul', '<li><b class="w">›</b>one machine, Chromium only, one page for traces and videos</li><li><b class="w">›</b>one run per quarantine arm</li>'),
  },
  {
    cap: 'Shuffle: how often a seed finds a bug depends on the suite',
    say: 'How often a seed finds a dependency depends on the shape of the suite. This one has twelve files of two tests.',
    act: (S) => S('append', '.card ul', '<li><b class="w">›</b>shuffle hit rates depend on the shape of the suite</li>'),
  },
  {
    ch: 'Try it',
    cap: 'npm ci · npx playwright install chromium · npm run measure',
    say: 'To run it yourself, clone the repo, install, and run measure. It runs every experiment in about sixty minutes, and rewrites the results folder.',
    act: async (S) => {
      await S('clear');
      await S('term', 't', 'terminal', 'pass', 'big');
      await S('code', 't', 'git clone https://github.com/qa-gary-parker/poc-playwright-161-165\nnpm ci && npx playwright install chromium', 'cmd');
      await S('type', 't', 'npm run measure');
    },
  },
  {
    cap: 'npm run retries · locks · shuffle · quarantine · trace · video',
    say: 'Each experiment also has its own script, and summary rebuilds the tables from the results files.',
    act: async (S) => {
      await S('clear');
      await S('term', 't', 'package.json · scripts', 'pass', 'mid');
      await S('code', 't', Object.entries(PKG.scripts).filter(([k]) => k !== 'measure').map(([k, v]) => `npm run ${k.padEnd(12)}${v}`).join('\n'));
    },
  },
  {
    ch: 'What I would change',
    cap: "retryStrategy: 'isolated' when load causes failures",
    say: 'What I would change in a suite. Set isolated retries when load causes the failures, and track the flaky count, not only the exit code. Expect a longer wait for red when a commit breaks many tests.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>What I would change</h1><ul>${change(1, "retryStrategy: 'isolated' when load causes failures", 'track the flaky count · slower red when many tests break')}</ul>`);
    },
  },
  {
    cap: 'Replace workers: 1 and serial groups with a named lock',
    say: 'Replace one worker, and serial groups across files that guard shared state, with a named lock.',
    act: (S) => S('append', '.card ul', change(2, 'a named lock instead of workers: 1 or serial groups', 'a quarter of the time of one worker here')),
  },
  {
    cap: '--shuffle on a schedule, not as a gate, with 1 worker',
    say: 'Run shuffle on a schedule, not as a gate, with one worker, so a failing seed replays the same order.',
    act: (S) => S('append', '.card ul', change(3, '--shuffle on a schedule, with 1 worker', '89 of 100 seeds failed here')),
  },
  {
    cap: 'A reporter quarantine: check CI for --reporter · use fail',
    say: 'If a reporter holds the quarantine, check your C I scripts for the reporter flag, and use fail instead of skip to learn when a test is fixed.',
    act: (S) => S('append', '.card ul', change(4, 'reporter quarantine: --add-reporter, and fail', 'fail stays red when a listed test passes')),
  },
  {
    cap: 'aria snapshots on, screen off · retain-on-first-failure',
    say: 'Turn on aria snapshots, and keep screen snapshots off. Use retain on first failure when one video per failing test is enough, and check video sizes after you upgrade.',
    act: (S) => S('append', '.card ul', change(5, 'aria on, screen off · retain-on-first-failure', 'check video sizes after 1.64')),
  },
  {
    cap: 'First: test locks and isolated retries',
    say: 'Of the six, test locks and isolated retries are the two I would turn on first.',
    act: async (S) => {
      await S('clear');
      await S('card', `<h1>Turn on first</h1><ul><li><b>1</b>test locks<span>${LM('lock').settingsFailedRange[1]} failed · ${sec(LM('lock').medianWallMs)} s against ${sec(LM('workers1').medianWallMs)} s with workers: 1</span></li><li><b>2</b>isolated retries<span>${ISO.failed} of ${ISO.sensitiveTests} failed, against ${IMM.failed} of ${IMM.sensitiveTests}</span></li></ul>`);
    },
  },
];

const END_SECONDS = 10;
const END_SAY = 'The suites, the runners and every result are linked in the description.';

test('record the walkthrough', async ({ browser }, testInfo) => {
  const says = [...steps.map((s) => s.say), END_SAY];
  let clips = says.map(speech);
  if (NARRATE_CHECK && !FAST) {
    const tsv = path.join(outDir, 'narration-pre.tsv');
    fs.writeFileSync(tsv, says.map((s) => `0\t${s}`).join('\n') + '\n');
    execFileSync(NARRATE_CHECK, [tsv, path.join(outDir, 'audio'), VOICE, SPEED, '4'], { stdio: 'inherit' });
    clips = says.map(speech);
  }
  if (PLAN) {
    // The same timing as an HQ recording whose actions fit inside the narration
    let t = 0.4;
    const tsv: string[] = [];
    const chapters: string[] = [];
    for (const [i, step] of steps.entries()) {
      if (step.ch) chapters.push(`${chapters.length ? `${Math.floor(t / 60)}:${String(Math.floor(t) % 60).padStart(2, '0')}` : '0:00'} ${step.ch}`);
      tsv.push(`${t.toFixed(2)}\t${step.say}`);
      t += clips[i].seconds + (steps[i + 1]?.ch || i === steps.length - 1 ? GAP_OUT : GAP_IN) / 1000;
    }
    tsv.push(`${t.toFixed(2)}\t${END_SAY}`);
    fs.writeFileSync(path.join(outDir, 'narration.tsv'), tsv.join('\n') + '\n');
    fs.writeFileSync(path.join(outDir, 'chapters.txt'), chapters.join('\n') + '\n');
    console.log(`predicted ${(t + END_SECONDS).toFixed(1)} s\n${chapters.join('\n')}`);
    return;
  }
  const viewport = testInfo.project.use.viewport!;
  // The task board, shot once for the setup chapter
  fs.mkdirSync(outDir, { recursive: true });
  const board = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  await board.goto('file://' + path.join(root, 'experiments', 'app', 'index.html'));
  await board.locator('#tasks li').nth(7).waitFor();
  await board.getByLabel('Done: Write release notes', { exact: true }).check();
  await board.getByLabel('Done: Review pull request', { exact: true }).check();
  await board.screenshot({ path: path.join(outDir, 'board.png'), fullPage: true });
  await board.close();

  const context = await browser.newContext(HQ
    ? { viewport, deviceScaleFactor: 2 }
    : { viewport, recordVideo: { dir: testInfo.outputDir, size: viewport } });
  const page: Page = await context.newPage();
  const frames: { t: number; file: string }[] = [];
  const frameDir = path.join(outDir, 'hq-frames');
  let cdp: Awaited<ReturnType<typeof context.newCDPSession>> | undefined;
  if (HQ && !FAST) {
    fs.rmSync(frameDir, { recursive: true, force: true });
    fs.mkdirSync(frameDir, { recursive: true });
    cdp = await context.newCDPSession(page);
    cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
      const file = path.join(frameDir, `${String(frames.length).padStart(6, '0')}.jpg`);
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      frames.push({ t: metadata.timestamp! * 1000, file });
      cdp!.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    });
  }
  await page.goto('file://' + path.join(here, 'stage.html'));
  await page.evaluate(() => document.fonts.ready);
  const S: Stage = (fn, ...args) => page.evaluate(([f, a]) => (window as any).S[f as string](...(a as unknown[])), [fn, args] as const);

  if (cdp) await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: viewport.width, maxHeight: viewport.height, everyNthFrame: 1 });
  const start = Date.now();
  const at = () => (Date.now() - start) / 1000;
  const cues: { at: number; wav: string; say: string }[] = [];
  const gapAfter = (i: number) => (HQ ? (steps[i + 1]?.ch || i === steps.length - 1 ? GAP_OUT : GAP_IN) : GAP);
  const cue = (i: number, say: string) => {
    const now = at();
    const late = i && !FAST ? now - cues[i - 1].at - clips[i - 1].seconds - gapAfter(i - 1) / 1000 : 0;
    if (late > MAX_LATE) throw new Error(`line ${i + 1} starts ${late.toFixed(1)} s late ("${say.slice(0, 50)}"): shorten the actions of the step before it, or record again if the take stalled`);
    cues.push({ at: now, wav: clips[i].wav, say });
  };
  const chapters: string[] = [];
  let chapter = 0;
  // A system sleep freezes the take but not the clock, which leaves a silent gap in the video: fail the take instead
  let tick = Date.now();
  let stalled = 0;
  const watch = setInterval(() => { stalled = Math.max(stalled, Date.now() - tick); tick = Date.now(); }, 250).unref();
  const noStall = (where: string) => {
    if (stalled > 10000) throw new Error(`the take stalled ${(stalled / 1000).toFixed(1)} s at ${where} (system sleep?): record again`);
  };
  if (FAST) {
    fs.rmSync(path.join(outDir, 'frames'), { recursive: true, force: true });
    fs.mkdirSync(path.join(outDir, 'frames'), { recursive: true });
  }
  await page.waitForTimeout(400);
  const wrapped: string[] = [];
  for (const [i, step] of steps.entries()) {
    if (step.ch) {
      await S('chapter', ++chapter, step.ch);
      const t = Math.floor(at());
      chapters.push(`${chapter === 1 ? '0:00' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`} ${step.ch}`);
    }
    const began = Date.now();
    cue(i, step.say);
    await S('caption', step.cap);
    if (await page.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.getElementById('cap')!); return r.getClientRects().length > 1; })) wrapped.push(`step ${i + 1}: ${step.cap}`);
    await S('fresh');
    await step.act?.(S, page);
    // The screencast can skip the last paint before the page goes idle, which holds a stale frame
    if (cdp) {
      const t = Date.now();
      const file = path.join(frameDir, `settled-${String(i).padStart(3, '0')}.jpg`);
      await page.screenshot({ path: file, type: 'jpeg', quality: 92, scale: 'css' });
      frames.push({ t, file });
    }
    await page.waitForTimeout(Math.max(HOLD, clips[i].seconds * 1000 + gapAfter(i) - (Date.now() - began)));
    noStall(`step ${i + 1}`);
    if (FAST) {
      await page.waitForTimeout(1000);
      await page.screenshot({ path: path.join(outDir, 'frames', `${String(i + 1).padStart(2, '0')}.png`) });
    }
  }
  if (wrapped.length) throw new Error(`captions wider than one line:\n${wrapped.join('\n')}`);
  await S('end', [
    ['write-up', 'garyparker.dev/blog/\nplaywright-161-165-suite-health'],
    ['source', 'github.com/qa-gary-parker/\npoc-playwright-161-165'],
  ], `retryStrategy 'isolated': ${ISO.failed} of ${ISO.sensitiveTests} load-sensitive tests failed · 'immediate': ${IMM.failed} of ${IMM.sensitiveTests} · 5 runs each`);
  cue(steps.length, END_SAY);
  if (FAST) {
    await page.screenshot({ path: path.join(outDir, 'frames', 'end.png') });
    await context.close();
    return;
  }
  await page.waitForTimeout(END_SECONDS * 1000);
  noStall('the end card');
  clearInterval(watch);
  const length = at();

  const webm = path.join(outDir, 'walkthrough.webm');
  let videoIn: string[];
  if (HQ) {
    await cdp!.send('Page.stopScreencast');
    await context.close();
    // Frames arrive only when the page changes: hold each until the next one.
    frames.sort((a, b) => a.t - b.t);
    const list = frames.map((f, i) => {
      const end = i + 1 < frames.length ? frames[i + 1].t : start + length * 1000;
      return `file '${f.file}'\nduration ${(Math.max(1, end - Math.max(f.t, start)) / 1000).toFixed(4)}`;
    });
    const concat = path.join(frameDir, 'list.txt');
    fs.writeFileSync(concat, list.join('\n') + `\nfile '${frames[frames.length - 1].file}'\n`);
    const firstAt = Math.max(0, (frames[0].t - start) / 1000);
    videoIn = ['-f', 'concat', '-safe', '0', '-i', concat];
    if (firstAt > 0.01) videoIn = ['-itsoffset', firstAt.toFixed(3), ...videoIn];
  } else {
    const video = page.video()!;
    await context.close();
    await video.saveAs(webm);
    videoIn = ['-i', webm];
  }
  fs.writeFileSync(path.join(outDir, 'chapters.txt'), chapters.join('\n') + '\n');
  fs.writeFileSync(path.join(outDir, 'narration.tsv'), cues.map((c) => `${c.at.toFixed(2)}\t${c.say}`).join('\n') + '\n');

  const inputs = cues.flatMap((c) => ['-i', c.wav]);
  const delays = cues.map((c, i) => `[${i + 1}:a]adelay=${Math.round(c.at * 1000)}:all=1[a${i}]`).join(';');
  const mix = cues.map((_, i) => `[a${i}]`).join('');
  // HQ voice chain: rumble cut, less boxiness, presence, de-ess, gentle compression, faint room tone, -14 LUFS (YouTube)
  const voice = HQ
    ? 'highpass=f=80,equalizer=f=300:t=q:w=1:g=-2,equalizer=f=3500:t=q:w=1.2:g=2.5,deesser=i=0.4,acompressor=threshold=-20dB:ratio=3:attack=5:release=120:makeup=2'
    : 'anull';
  const room = HQ ? `;anoisesrc=colour=brown:amplitude=0.0035:sample_rate=48000:duration=${length.toFixed(3)},lowpass=f=3000[room]` : '';
  const voiceMix = `${mix}amix=inputs=${cues.length}:normalize=0:duration=longest,apad,${voice}`;
  const audio = HQ
    ? `${delays}${room};${voiceMix}[v];[v][room]amix=inputs=2:normalize=0:duration=first,loudnorm=I=-14:TP=-1:LRA=11[aout]`
    : `${delays};${voiceMix},loudnorm=I=-16:TP=-1.5:LRA=11[aout]`;
  const video = HQ ? ['-vf', 'fps=30', '-c:v', 'libx264', '-crf', '14', '-preset', 'slow', '-tune', 'stillimage'] : ['-c:v', 'libx264', '-crf', '20', '-preset', 'medium'];
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...videoIn, ...inputs,
    '-filter_complex', audio,
    '-map', '0:v', '-map', '[aout]', ...video, '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-t', length.toFixed(3), '-movflags', '+faststart', path.join(outDir, 'walkthrough.mp4')]);
  if (HQ) {
    const LIMIT = 'alimiter=limit=0.5:attack=3:release=60:level=false';
    // Loudness passes: measure the mix, then apply linear gain to -14 LUFS / -1 dBTP.
    // One pass can leave the AAC true peak above -0.9 dBFS; a second pass brings it under.
    const mp4 = path.join(outDir, 'walkthrough.mp4');
    const tmp = path.join(outDir, 'walkthrough.pre-loudnorm.mp4');
    for (let pass = 0; pass < 2; pass++) {
      fs.renameSync(mp4, tmp);
      const err = spawnSync('ffmpeg', ['-hide_banner', '-i', tmp, '-af', `${LIMIT},loudnorm=I=-14:TP=-1:LRA=11:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
      const m = JSON.parse(err.slice(err.lastIndexOf('{'), err.lastIndexOf('}') + 1));
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', tmp, '-c:v', 'copy', '-af',
        `${LIMIT},loudnorm=I=-14:TP=-1:LRA=11:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000`,
        '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mp4]);
      fs.rmSync(tmp);
    }
  }
  console.log(`walkthrough.mp4 ${length.toFixed(1)} s, ${cues.length} lines, ${clips.reduce((a, l) => a + l.seconds, 0).toFixed(1)} s of speech`);
  console.log(chapters.join('\n'));
});
