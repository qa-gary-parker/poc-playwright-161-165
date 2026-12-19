# poc-playwright-161-165

**The question:** Playwright 1.61 to 1.65 added six test-runner features for flaky and slow suites: isolated retries, test locks, `--shuffle`, test filtering from a reporter, trace snapshot options, and new video modes with a VP9 encoder. What does each one do on a seeded suite, and what does it cost?

**The answer:** isolated retries, a test lock and a reporter quarantine each turned a failing run into a passing one. `--shuffle` found 3 of 4 seeded order dependencies. Screen snapshots and the VP9 encoder made files larger.

- **Isolated retries (1.62).** 8 of 96 tests fail when 4 or more other tests are in flight. With `retryStrategy: 'immediate'`, 30 of 40 of them failed over 5 runs and every run exited 1. With `'isolated'`, 0 of 40 failed: all 40 retries ran with no other test running and passed, and every run exited 0. The cost shows when tests are broken: with 24 tests that fail on every attempt, the run took 28.6 s against 7.6 s (3.76 times).
- **Test locks (1.63).** 16 tests in 4 files write one shared value. With no protection, 11 to 12 of them failed per run. `{ lock: 'settings' }` kept them apart in 5 of 5 runs with 8 workers, in a median 5.2 s. `workers: 1` also passed and took 20.9 s. `serial` mode per file did not help: 3 failed and 5 to 7 did not run.
- **`--shuffle` (1.64).** With 1 worker, 0 of 10 runs in file order failed and 89 of 100 seeded shuffles failed. Shuffle found 3 of the 4 seeded dependencies, in 54, 46 and 49 of the 100 seeds. It never found the fourth: the two tests of a default-mode file always ran in their written order. With 1 worker a seed gave the same order and the same failures again (10 of 10). With 4 workers it gave the same failures in 9 of 10.
- **Quarantine from a reporter (1.62).** `testRun.skip()` in `Reporter.preprocess()` turned an exit 1 run into exit 0 with no change to a test file. `testRun.fail()` exited 1 because one listed test was already fixed. `--reporter=dot` on the command line replaced the reporters of the config and switched the quarantine off. `--add-reporter=dot` (1.63) kept it.
- **Trace snapshots (1.63).** `screen: true` took `trace.zip` from 646,309 to 8,137,512 bytes (12.6 times) and the test from 3.8 s to 16.1 s. `aria: true` added an `aria/` folder of 90,527 bytes. `snapshots: false` did not make the zip smaller than `{ dom: true }` on this page.
- **Video (1.61, 1.64).** The three new modes kept 5, 3 and 8 of 15 recordings; `retain-on-failure` kept 7. The VP9 files of 1.64.1 were 58% larger than the VP8 files of 1.63.0 for the same test: 446,103 against 282,889 bytes.

> Exploratory PoC, throwaway by default.

## Method

- Tools: Playwright 1.65.1 (Chromium, headless), Node v24.14.1, macOS (Darwin 24.6.0, arm64), Apple M4 Max with 14 cores. The encoder comparison also installs Playwright 1.63.0 and 1.64.1. Every results file records these in `meta`.
- The version after each feature is the release that added it, from the Playwright release notes. Everything ran on 1.65.1, except the encoder comparison.
- Each experiment is one folder in `experiments/` and one runner in `scripts/`. A runner starts `npx playwright test` once per run, reads the JSON report, and writes `results/<experiment>.json` with one row per run and a `summary` (the quarantine file has rows only).
- `lib/state-server.mjs` stands in for a shared test environment. It counts the tests in flight and holds one settings value and a key-value store. The tests of the retries, locks and shuffle experiments call it over HTTP and sleep; they open no browser.
- Wall time is the time of the whole `npx playwright test` process. In the retries, locks, trace and encoder experiments, every arm runs once per repeat, in turn.

**Isolated retries** (`experiments/retries`, `scripts/run-retries.mjs`)

- 96 tests, `fullyParallel`, 8 workers, `retries: 2`. A steady test sleeps 200 ms.
- Load scenario: every 12th test is load-sensitive. It reads the in-flight count 8 times, 25 ms apart, and fails when 4 or more other tests are in flight. 5 runs per strategy.
- Broken scenario: 0, 8, 24 or 96 tests sleep 200 ms and then fail on every attempt. 5 runs per count and strategy.
- "No other test running" is counted from the start time and duration of every attempt in the report.

**Test locks** (`experiments/locks`, `scripts/run-locks.mjs`)

- 4 feature files, each with 12 steady tests and 4 settings tests: 64 tests, `fullyParallel`, 8 workers, no retries. A settings test writes its own value to the one shared setting, sleeps 200 ms, and expects to read its own value back.
- Modes: `none` (no protection), `workers1` (`workers: 1`), `serial-files` (the 4 settings tests of each file in a `serial` group), `one-file` (all 16 settings tests in one file, default mode), `lock` (`{ lock: 'settings' }` on each settings test), `exclusive` (`{ lock: '-exclusive-' }`, 1.65), `lock-2-projects` (the `lock` mode with two projects: 128 tests). 5 runs per mode.
- "Most settings tests at once" is the highest number of settings tests whose run times overlap.

**Shuffle** (`experiments/shuffle`, `scripts/run-shuffle.mjs`)

- 12 files with 2 tests each, no retries. 4 order dependencies are seeded:
  - A: `11-orders` reads a record that `01-users` creates. It fails when it runs first.
  - B: `12-admin` switches maintenance mode on and leaves it on. `checkout: pay` in `05-checkout` fails when it runs after it.
  - C: `06-cart`, default mode. The second test needs an array that the first test fills in the same worker.
  - D: `07-wishlist`, `mode: 'parallel'`. The second test needs a record that the first test saves.
- With 1 worker and with 4 workers: 10 runs without `--shuffle`, one run for each seed from 1 to 100 (`--shuffle <seed>`), and seeds 1 to 10 a second time.
- Each run records the tests in start order, the failed tests and the first line of each error.

**Quarantine from a reporter** (`experiments/quarantine`, `scripts/run-quarantine.mjs`)

- 12 tests in 2 files, 1 worker, no browser. 3 tests fail every time.
- `quarantine.json` names 4 tests: the 3 that fail and 1 that passes (fixed, still listed). `quarantine-reporter.ts` applies one `TestRun` action to the named tests in `preprocess()`: `skip`, `fixme`, `fail` or `exclude`.
- Every test body writes its title to a file, so "test bodies run" does not come from the report.
- One run per arm. Two more arms repeat `skip` with `--reporter=dot` and with `--add-reporter=dot`.

**Trace snapshots** (`experiments/trace`, `scripts/run-trace.mjs`)

- One test makes one pass over a local task board page (`experiments/app`): 26 actions and 14 assertions. 1 worker.
- Arms: trace off, then `trace: { mode: 'on', snapshots }` with `false`, `{ dom }`, `{ aria }`, `{ dom, aria }`, `{ dom, screen }` and `{ dom, aria, screen }`. 10 runs per arm.
- Sizes are the compressed bytes per folder inside `trace.zip`, read with `unzip -v`. Test time is the duration of the test in the report.

**Video** (`experiments/video`, `scripts/run-video.mjs`)

- Modes: 10 tests, 4 workers, `retries: 2`. 7 pass, 2 fail on every attempt, 1 fails and then passes: 15 attempts. 3 runs for each of the 7 `video` modes on 1.65.1. A kept video is a video attachment in the report; the runner also counts the `.webm` files on disk.
- Encoder: one test makes two passes over the task board. It runs on 1.63.0, 1.64.1 and 1.65.1, with `video: 'on'` and `video: 'off'`, 5 runs each. `ffprobe` reads the codec, frame size, frame count and length of each file.

**Control** (`scripts/run-control.mjs`)

- The retries suite with nothing broken, 50 runs. No test is meant to fail or to be retried. Each run records its wall time and the first line of the error of every failed attempt.

## Results

Every figure below is in `results/summary.md`, which `npm run summary` writes from the JSON files in `results/`.

### Isolated retries (`retries.json`)

96 tests, 8 workers, `retries: 2`. 8 tests fail when 4 or more other tests are in flight. 5 runs per strategy.

| `retryStrategy` | Runs that exit 0 | Load-sensitive tests failed | Load-sensitive tests flaky | Retries | Retries that passed | Retries with no other test running | Wall time, median (lowest to highest) |
|---|---|---|---|---|---|---|---|
| `immediate` | 0 of 5 | 30 of 40 | 10 of 40 | 76 | 10 | 0 | 5.2 s (4.7 to 5.9) |
| `isolated` | 5 of 5 | 0 of 40 | 40 of 40 | 40 | 40 | 40 | 5.7 s (5.6 to 10.1) |

The same 96 tests when some of them fail on every attempt. Wall time of 5 runs: median (lowest to highest). The last column divides the medians.

| Tests that always fail | Retries per run | `immediate` | `isolated` | `isolated` / `immediate` |
|---|---|---|---|---|
| 0 | 0 | 4.1 s (3.7 to 11.7) | 4.1 s (3.7 to 12.5) | 1.02 |
| 8 | 16 | 5.5 s (5.1 to 6.4) | 10.3 s (9.5 to 11.1) | 1.86 |
| 24 | 48 | 7.6 s (7.1 to 11.8) | 28.6 s (26.4 to 30.1) | 3.76 |
| 96 | 192 | 21.4 s (18.0 to 30.4) | 104.0 s (101.5 to 113.4) | 4.85 |

1 of 40 runs retried a test that is not meant to fail: `immediate`, 0 broken, run 3, 3 extra retries.

- With `immediate`, the 10 retries that passed belong to the last two load-sensitive tests of each run. Between 1 and 3 other tests were in flight when they passed.
- With `isolated`, the 8 retries of each run ran one at a time, in 7 worker processes (`workersUsedForRetries` in `retries.json`).

### Test locks (`locks.json`)

64 tests in 4 files, 8 workers. 16 of them (4 per file) change one shared value and read it back. 5 runs per mode.

| Mode | Tests | Runs that exit 0 | Settings tests failed | Settings tests not run | Most settings tests at once | Wall time, median (lowest to highest) |
|---|---|---|---|---|---|---|
| `none` | 64 | 0 of 5 | 11 to 12 | 0 | 4 | 3.0 s (3.0 to 3.2) |
| `workers1` | 64 | 5 of 5 | 0 | 0 | 1 | 20.9 s (17.9 to 23.6) |
| `serial-files` | 64 | 0 of 5 | 3 | 5 to 7 | 2 | 3.7 s (3.3 to 3.8) |
| `one-file` | 64 | 5 of 5 | 0 | 0 | 1 | 5.7 s (5.6 to 6.0) |
| `lock` | 64 | 5 of 5 | 0 | 0 | 1 | 5.2 s (5.0 to 5.6) |
| `exclusive` | 64 | 5 of 5 | 0 | 0 | 1 | 6.5 s (6.0 to 6.9) |
| `lock-2-projects` | 128 | 5 of 5 | 0 | 0 | 1 | 8.5 s (8.5 to 8.7) |

- `serial-files`: settings tests of different files still ran 2 at once. 3 failed in every run, and the 5 to 7 tests after them in their groups did not run.
- `lock-2-projects`: 32 settings tests in two projects, never 2 at once.

### Shuffle (`shuffle.json`)

12 files, 24 tests, 4 seeded order dependencies. Seeds 1 to 100. Each cell counts runs in which the dependent test failed.

| Workers | Runs without `--shuffle` that failed | Shuffled runs that failed | A: needs a record from an earlier file | B: broken by a record from a later file | C: needs the test above it, default mode | D: needs the test above it, parallel mode | Different file orders |
|---|---|---|---|---|---|---|---|
| 1 | 0 of 10 | 89 of 100 | 54 of 100 | 46 of 100 | 0 of 100 | 49 of 100 | 100 |
| 4 | 0 of 10 | 89 of 100 | 54 of 100 | 43 of 100 | 0 of 100 | 48 of 100 | 100 |

Seeds 1 to 10 run a second time:

| Workers | Same test order as the first run | Same failed tests as the first run |
|---|---|---|
| 1 | 10 of 10 | 10 of 10 |
| 4 | 0 of 10 | 9 of 10 |

Every failed test of all 240 runs, by test and first line of the error:

| Workers | Test and error | Failures |
|---|---|---|
| 1 | `checkout: pay: Error: expect(received).toBeNull()` | 52 |
| 1 | `wishlist: move item to cart: Error: expect(received).toBe(expected) // Object.is equality` | 55 |
| 1 | `orders: list orders of the user: Error: expect(received).toBe(expected) // Object.is equality` | 58 |
| 4 | `checkout: pay: Error: expect(received).toBeNull()` | 49 |
| 4 | `wishlist: move item to cart: Error: expect(received).toBe(expected) // Object.is equality` | 54 |
| 4 | `orders: list orders of the user: Error: expect(received).toBe(expected) // Object.is equality` | 57 |

- Every failure in the 240 runs is the assertion of the dependent test of A, B or D. No other test failed.
- In all 200 shuffled runs, `cart: add item` started before `cart: remove item`.
- 84 of 100 seeds gave the same failed tests with 1 worker and with 4 workers.

### Quarantine from a reporter (`quarantine.json`)

12 tests, 4 of them named in `quarantine.json`: 3 fail every time, 1 is fixed and still listed. One run per arm.

| Arm | Exit code | Tests in the JSON report | Skipped | Unexpected | Test bodies run | The 3 broken tests | The fixed test |
|---|---|---|---|---|---|---|---|
| no quarantine | 1 | 12 | 0 | 3 | 12 | failed, unexpected | passed, expected |
| skip | 0 | 12 | 4 | 0 | 8 | skipped, skipped | skipped, skipped |
| fixme | 0 | 12 | 4 | 0 | 8 | skipped, skipped | skipped, skipped |
| fail | 1 | 12 | 0 | 1 | 12 | failed, expected | passed, unexpected |
| exclude | 0 | 8 | 0 | 0 | 8 | not in the report | not in the report |
| skip, with --reporter=dot on the command line | 1 | no JSON report |  |  | 12 | no JSON report | no JSON report |
| skip, with --add-reporter=dot on the command line | 0 | 12 | 4 | 0 | 8 | skipped, skipped | skipped, skipped |

- `skip` and `fixme` gave the same counts. The annotation on the test differs: `skip` or `fixme`.
- `fail` ran all 12 bodies. The fixed test passed, which counts as unexpected, so the run exited 1.
- `--reporter=dot` replaced both reporters of the config: no JSON report, and all 12 bodies ran.

### Trace snapshots (`trace.json`)

One test, one pass over the task board: 26 actions, 14 assertions. `trace: { mode: 'on', snapshots }`. Medians of 10 runs; sizes are bytes inside the zip, after compression.

| `snapshots` | trace.zip | Event logs | Film strip (`screencast/`) | `aria/` | `screenshots/` | Files in `screenshots/` | Test time, median (lowest to highest) |
|---|---|---|---|---|---|---|---|
| trace off |  |  |  |  |  |  | 3.7 s (3.4 to 4.0) |
| `false` | 650,165 | 9,208 | 631,677 | 0 | 0 | 0 | 3.7 s (3.4 to 4.7) |
| `{ dom }` | 646,309 | 22,306 | 613,341 | 0 | 0 | 0 | 3.8 s (3.1 to 6.7) |
| `{ aria }` | 740,305 | 10,756 | 614,229 | 90,527 | 0 | 0 | 3.7 s (3.5 to 10.8) |
| `{ dom, aria }` | 754,304 | 23,845 | 613,623 | 90,527 | 0 | 0 | 4.2 s (3.7 to 9.8) |
| `{ dom, screen }` | 8,137,512 | 28,252 | 2,983,534 | 0 | 5,072,323 | 105 | 16.1 s (14.3 to 20.1) |
| `{ dom, aria, screen }` | 8,269,080 | 29,548 | 3,012,309 | 90,690 | 5,068,849 | 105 | 14.8 s (14.1 to 21.1) |

- With `screen: true`, `screenshots/` holds 105 files, and `screencast/` holds 139 or 140 files against 30 without it (`medianEntries` in `trace.json`).

### Video modes (`video.json`, `modes`)

10 tests, `retries: 2`, 15 attempts: 7 tests pass, 2 fail on all 3 attempts, 1 fails and then passes. Videos kept per kind of attempt, the same in all 3 runs of a mode unless marked.

| `video` | Videos kept | passing test, attempt 1 (passed) | failing test, attempt 1 (failed) | failing test, attempt 2 (failed) | failing test, attempt 3 (failed) | flaky test, attempt 1 (failed) | flaky test, attempt 2 (passed) | Median bytes |
|---|---|---|---|---|---|---|---|---|
| `off` | 0 of 15 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| `on` | 15 of 15 | 7 | 2 | 2 | 2 | 1 | 1 | 4,538,336 |
| `retain-on-failure` | 7 of 15 | 0 | 2 | 2 | 2 | 1 | 0 | 2,002,424 |
| `on-first-retry` | 3 of 15 | 0 | 0 | 2 | 0 | 0 | 1 | 808,073 |
| `on-all-retries` | 5 of 15 | 0 | 0 | 2 | 2 | 0 | 1 | 1,395,440 |
| `retain-on-first-failure` | 3 of 15 | 0 | 2 | 0 | 0 | 1 | 0 | 815,377 |
| `retain-on-failure-and-retries` | 8 of 15 | 0 | 2 | 2 | 2 | 1 | 1 | 1,943,083 |

- `on-all-retries` kept every attempt after the first. `retain-on-first-failure` kept the failed first attempts only. `retain-on-failure-and-retries` kept every failed attempt and the passing retry of the flaky test.

### Video encoder by version (`video.json`, `versions`)

One test, two passes over the task board in one recording, `video: 'on'` and `video: 'off'`. Medians of 5 runs; test times are median (lowest to highest).

| Playwright | Codec | Frame size | File size, bytes | Length | Bytes per second | Test time, video off | Test time, video on |
|---|---|---|---|---|---|---|---|
| 1.63.0 | vp8 | 800x450 | 282,889 | 6.3 s | 44,991 | 5.8 s (5.5 to 13.0) | 5.4 s (5.2 to 5.8) |
| 1.64.1 | vp9 | 800x450 | 446,103 | 6.0 s | 71,952 | 6.2 s (5.7 to 13.6) | 5.2 s (5.1 to 5.4) |
| 1.65.1 | vp9 | 800x450 | 474,931 | 6.6 s | 71,330 | 5.6 s (5.2 to 6.5) | 5.7 s (5.1 to 13.8) |

- The 1.65.1 files were 68% larger than the 1.63.0 files: 474,931 against 282,889 bytes.

### Control: the same run 50 times (`control.json`)

The retries suite with nothing broken: 96 tests, 8 workers, `retries: 2`. No test is meant to fail or to be retried.

| Runs | Runs that exit 0 | Wall time, median (lowest to highest) | Runs over 1.5 times the median | Wall time of those runs | Runs with a failed attempt | Failed attempts | Errors of the failed attempts |
|---|---|---|---|---|---|---|---|
| 50 | 50 of 50 | 3.7 s (3.6 to 11.6) | 4 | 7.9 s, 11.6 s, 8.6 s, 11.4 s | 1 | 1 | 1 x `TypeError: fetch failed` |

- In one of the 4 slow runs a steady test failed once with `TypeError: fetch failed` and passed on retry. A steady test only calls the local state server and sleeps.

## Limits

- One machine, and other programs were running on it. Each results file records the load average after its first run.
- The suites are seeded. The tests of the retries, locks and shuffle experiments sleep and call a local server. Counts such as 30 of 40 come from the seeded rules (4 or more tests in flight, 8 workers, 200 ms tests). They are not rates for a real suite.
- A run can stall for several seconds on this machine, and the cause was not found. In the control, 4 of 50 runs took 7.9 to 11.6 s against a median of 3.7 s, and one of them had a failed call to the local state server. The same shows in the other data: single runs far above their median in the retries, trace and encoder tables, and 1 of 40 runs of the broken scenario with 3 retries of tests that are not meant to fail.
- Wall times include the start of the process. Outside the control, each is a median of 5 runs. The tables show the lowest and the highest run.
- Shuffle: seeds 1 to 100 on 12 files. How often a seed finds a dependency depends on the shape of the suite. With 4 workers, two runs of the same seed started the tests in a different order in 10 of 10 seeds.
- An earlier run of the shuffle experiment did not record errors and is not in `results/`; the run in `results/` replaced it. In that run, 3 of the 20 runs without `--shuffle` failed: `cart: remove item` once with 1 worker and `wishlist: move item to cart` twice with 4 workers. The cause is not known.
- Quarantine: one run per arm.
- Trace and video: one page, Chromium only, an 800x450 video frame. File sizes depend on what the page shows. CPU use and video quality were not measured, so the release note's CPU and quality claims for VP9 were not tested.
- The encoder comparison does not show what recording costs in test time. The median with video on was lower than with video off on 1.63.0 and 1.64.1 and 0.1 s higher on 1.65.1, and the video-off run always comes first.

## Run it

```bash
npm ci
npx playwright install chromium
npm run measure   # every experiment, about 60 minutes; rewrites results/
npm run summary   # rebuilds results/summary.md from the JSON files
```

- One experiment: `npm run retries`, `locks`, `shuffle`, `quarantine`, `trace`, `video` or `control`.
- The trace runner needs `unzip`. The video runner needs `ffprobe` and installs Playwright 1.63.0 and 1.64.1 into `work/`.
- On a laptop, keep the machine awake for the run, for example `caffeinate -i npm run measure` on macOS.

## License

MIT

<!-- links:start -->
## Links

- Write-up: [Playwright 1.61-1.65: Isolated Retries Cut Failed Tests From 30 to 0](https://garyparker.dev/blog/playwright-161-165-suite-health)
- Video: [youtu.be/SD3-8nSN-5M](https://youtu.be/SD3-8nSN-5M)
- More experiments: [garyparker.dev/measured](https://garyparker.dev/measured)
- Newsletter: [garyparker.dev/newsletter](https://garyparker.dev/newsletter)
<!-- links:end -->
