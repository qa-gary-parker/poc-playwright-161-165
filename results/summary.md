# Results

Playwright 1.65.1, Node v24.14.1, darwin 24.6.0 arm64, Apple M4 Max, 14 cores. Written by `scripts/summarise.mjs`.

## Isolated retries (`retries.json`)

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

## Test locks (`locks.json`)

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

## Shuffle (`shuffle.json`)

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

## Quarantine from a reporter (`quarantine.json`)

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

## Trace snapshots (`trace.json`)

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

## Video modes (`video.json`, `modes`)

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

## Video encoder by version (`video.json`, `versions`)

One test, two passes over the task board in one recording, `video: 'on'` and `video: 'off'`. Medians of 5 runs; test times are median (lowest to highest).

| Playwright | Codec | Frame size | File size, bytes | Length | Bytes per second | Test time, video off | Test time, video on |
|---|---|---|---|---|---|---|---|
| 1.63.0 | vp8 | 800x450 | 282,889 | 6.3 s | 44,991 | 5.8 s (5.5 to 13.0) | 5.4 s (5.2 to 5.8) |
| 1.64.1 | vp9 | 800x450 | 446,103 | 6.0 s | 71,952 | 6.2 s (5.7 to 13.6) | 5.2 s (5.1 to 5.4) |
| 1.65.1 | vp9 | 800x450 | 474,931 | 6.6 s | 71,330 | 5.6 s (5.2 to 6.5) | 5.7 s (5.1 to 13.8) |

## Control: the same run 50 times (`control.json`)

The retries suite with nothing broken: 96 tests, 8 workers, `retries: 2`. No test is meant to fail or to be retried.

| Runs | Runs that exit 0 | Wall time, median (lowest to highest) | Runs over 1.5 times the median | Wall time of those runs | Runs with a failed attempt | Failed attempts | Errors of the failed attempts |
|---|---|---|---|---|---|---|---|
| 50 | 50 of 50 | 3.7 s (3.6 to 11.6) | 4 | 7.9 s, 11.6 s, 8.6 s, 11.4 s | 1 | 1 | 1 x `TypeError: fetch failed` |
