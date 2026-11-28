import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { arch, cpus, loadavg, platform, release } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const WORK = join(ROOT, 'work');
mkdirSync(WORK, { recursive: true });

// One `playwright test` process. cwd decides which installed Playwright version runs.
export function playwright(experiment, { env = {}, args = [], cwd = ROOT } = {}) {
  const json = join(WORK, `${experiment}-report.json`);
  rmSync(json, { force: true });
  const started = Date.now();
  const res = spawnSync('npx', ['playwright', 'test', '-c', `experiments/${experiment}`, ...args], {
    cwd, env: { ...process.env, ...env, JSON_OUT: json }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  });
  const wallMs = Date.now() - started;
  const report = existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : null;
  return { exit: res.status, wallMs, report };
}

// Every test of a JSON report with its attempts; times are ms from the start of the run
export function tests(report) {
  const t0 = Date.parse(report.stats.startTime);
  const out = [];
  const walk = (suite, file) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        out.push({
          file, title: spec.title, project: test.projectName, outcome: test.status, annotations: test.annotations,
          attempts: test.results.map((r) => ({
            retry: r.retry, status: r.status, worker: r.workerIndex, startMs: Date.parse(r.startTime) - t0, durationMs: Math.round(r.duration), attachments: r.attachments,
          })),
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, file);
  };
  for (const suite of report.suites) walk(suite, suite.file);
  return out;
}

// Every attempt that did not pass, with the first line of its error
export function failures(report) {
  const out = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        for (const r of test.results) {
          if (r.status === 'passed' || r.status === 'skipped') continue;
          out.push({ title: spec.title, retry: r.retry, status: r.status, error: (r.error?.message ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0] });
        }
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  report.suites.forEach(walk);
  return out;
}

export const stats = (report) => ({ expected: report.stats.expected, unexpected: report.stats.unexpected, flaky: report.stats.flaky, skipped: report.stats.skipped });

// The most attempts of `mine` that were running at one moment
export function maxAtOnce(mine) {
  return Math.max(0, ...mine.map((a) => mine.filter((b) => b.startMs <= a.startMs && a.startMs < b.startMs + b.durationMs).length));
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function meta(report) {
  return {
    playwright: report.config.version, node: process.version, os: `${platform()} ${release()} ${arch()}`, cpu: `${cpus()[0].model}, ${cpus().length} cores`,
    // Other programs were running on the machine; this is its 1-minute load average after the first run
    loadAverage: Number(loadavg()[0].toFixed(1)), date: new Date().toISOString().slice(0, 10),
  };
}

export function save(name, data) {
  mkdirSync(join(ROOT, 'results'), { recursive: true });
  writeFileSync(join(ROOT, 'results', `${name}.json`), JSON.stringify(data, null, 1) + '\n');
  console.log(`results/${name}.json written`);
}
