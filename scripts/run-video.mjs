// Video modes (1.61): which attempts keep a video. VP9 (1.64): the same recording on three Playwright versions.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { median, meta, playwright, ROOT, save, stats, tests, WORK } from './lib.mjs';

const MODES = ['off', 'on', 'retain-on-failure', 'on-first-retry', 'on-all-retries', 'retain-on-first-failure', 'retain-on-failure-and-retries'];
const MODE_REPEATS = 3;
const VERSIONS = ['1.63.0', '1.64.1', '1.65.1'];
const VERSION_REPEATS = 5;
const out = join(WORK, 'video-output');
let info;

const videos = (report) => tests(report).flatMap((t) => t.attempts.flatMap((a) => a.attachments.filter((x) => x.name === 'video').map((x) => ({ test: t.title, attempt: a.retry + 1, status: a.status, path: x.path }))));
const webmOnDisk = () => (existsSync(out) ? readdirSync(out, { recursive: true }).filter((f) => f.endsWith('.webm')).length : 0);

// What one attempt was: the 10 tests of modes.spec.ts make 15 attempts of 6 kinds
const kind = (v) => `${v.test.startsWith('passes on retry') ? 'flaky test' : v.test.startsWith('fails') ? 'failing test' : 'passing test'}, attempt ${v.attempt} (${v.status})`;

const modes = [];
for (const mode of MODES) {
  for (let repeat = 1; repeat <= MODE_REPEATS; repeat++) {
    rmSync(out, { recursive: true, force: true });
    const { exit, wallMs, report } = playwright('video', { env: { VIDEO: mode, OUTPUT_DIR: out }, args: ['modes.spec.ts'] });
    info ??= meta(report);
    const kept = videos(report).map((v) => ({ test: v.test, attempt: v.attempt, status: v.status, bytes: statSync(v.path).size }));
    const keptByKind = {};
    for (const v of kept) keptByKind[kind(v)] = (keptByKind[kind(v)] ?? 0) + 1;
    modes.push({
      mode, repeat, exit, wallMs, ...stats(report), attempts: tests(report).flatMap((t) => t.attempts).length,
      videos: kept.length, webmFilesOnDisk: webmOnDisk(), videoBytes: kept.reduce((sum, v) => sum + v.bytes, 0), keptByKind, kept,
    });
    console.log(`${mode} #${repeat}: exit ${exit}, ${kept.length} videos, ${wallMs} ms`);
  }
}

// A copy of the experiments with its own node_modules for a version other than the one in package.json
function folderFor(version) {
  if (version === JSON.parse(readFileSync(join(ROOT, 'node_modules/@playwright/test/package.json'), 'utf8')).version) return ROOT;
  const dir = join(WORK, `pw-${version}`);
  mkdirSync(dir, { recursive: true });
  for (const name of ['lib', 'experiments']) {
    rmSync(join(dir, name), { recursive: true, force: true });
    cpSync(join(ROOT, name), join(dir, name), { recursive: true });
  }
  if (!existsSync(join(dir, 'node_modules'))) {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    execFileSync('npm', ['install', '--no-audit', '--no-fund', `@playwright/test@${version}`], { cwd: dir, stdio: 'inherit' });
  }
  execFileSync('npx', ['playwright', 'install', 'chromium'], { cwd: dir, stdio: 'inherit' });
  return dir;
}

function probe(file) {
  const { streams, format } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames:format=duration', '-of', 'json', file], { encoding: 'utf8' }));
  return { codec: streams[0].codec_name, width: streams[0].width, height: streams[0].height, frames: Number(streams[0].nb_read_frames), seconds: Number(format.duration), bytes: statSync(file).size };
}

const folders = Object.fromEntries(VERSIONS.map((version) => [version, folderFor(version)]));
const versions = [];
for (let repeat = 1; repeat <= VERSION_REPEATS; repeat++) {
  for (const version of VERSIONS) {
    for (const video of ['off', 'on']) {
      rmSync(out, { recursive: true, force: true });
      const { exit, report } = playwright('video', { env: { VIDEO: video, OUTPUT_DIR: out }, args: ['codec.spec.ts'], cwd: folders[version] });
      const recorded = videos(report);
      versions.push({ requested: version, playwright: report.config.version, video, repeat, exit, testMs: tests(report)[0].attempts[0].durationMs, recording: recorded.length ? probe(recorded[0].path) : null });
      console.log(`${version} video ${video} #${repeat}: exit ${exit}`);
    }
  }
}

const summary = {
  modes: MODES.map((mode) => {
    const mine = modes.filter((r) => r.mode === mode);
    return {
      mode, runs: mine.length, exitCodes: [...new Set(mine.map((r) => r.exit))], attempts: [...new Set(mine.map((r) => r.attempts))],
      videosPerRun: mine.map((r) => r.videos), keptByKind: mine[0].keptByKind, sameKindsEveryRun: mine.every((r) => JSON.stringify(r.keptByKind) === JSON.stringify(mine[0].keptByKind)),
      medianVideoBytes: median(mine.map((r) => r.videoBytes)), medianWallMs: median(mine.map((r) => r.wallMs)),
    };
  }),
  versions: VERSIONS.map((version) => {
    const on = versions.filter((r) => r.requested === version && r.video === 'on');
    const off = versions.filter((r) => r.requested === version && r.video === 'off');
    return {
      playwright: on[0].playwright, runs: on.length, codec: [...new Set(on.map((r) => r.recording.codec))], size: [...new Set(on.map((r) => `${r.recording.width}x${r.recording.height}`))],
      medianBytes: median(on.map((r) => r.recording.bytes)), medianSeconds: median(on.map((r) => r.recording.seconds)), medianFrames: median(on.map((r) => r.recording.frames)),
      medianBytesPerSecond: Math.round(median(on.map((r) => r.recording.bytes / r.recording.seconds))),
      medianTestMsVideoOff: median(off.map((r) => r.testMs)), medianTestMsVideoOn: median(on.map((r) => r.testMs)),
    };
  }),
};

save('video', {
  meta: {
    ...info, modeRuns: { tests: 10, attemptsPerRun: 15, workers: 4, retries: 2, repeats: MODE_REPEATS },
    versionRuns: { test: 'two passes over the task board in one recording', versions: VERSIONS, repeats: VERSION_REPEATS, order: 'every version and arm once per repeat' },
  },
  summary, modes, versions,
});
