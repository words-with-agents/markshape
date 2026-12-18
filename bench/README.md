# Benchmarks

Run with `pnpm bench` (`vp test bench --run --experimental.viteModuleRunner=false`). Each number below is the median of three runs on the same machine.

## Environment

- **Machine**: AMD Ryzen 7 255 w/ Radeon 780M Graphics (8 cores / 16 threads, x86_64 Linux)
- **Node**: v24.21.0
- **Date**: 2026-12-18

## Baseline

### Core (`safeParse`)

| Case                                                    |             Small |             Medium |              Large |
| ------------------------------------------------------- | ----------------: | -----------------: | -----------------: |
| `trail-card`                                            |  10.8 µs (108k/s) |  22.7 µs (47.1k/s) |  72.4 µs (14.5k/s) |
| `tabs` (nested `children`: 2 / 12 / 50 routes)          | 17.4 µs (67.4k/s) |  77.3 µs (14.4k/s) | 430.0 µs (2.48k/s) |
| `table` (5 / 50 / 200 rows)                             | 20.9 µs (51.0k/s) | 153.6 µs (6.80k/s) | 586.4 µs (1.74k/s) |
| `variant` (prop)                                        |   3.9 µs (298k/s) |    6.4 µs (173k/s) |  17.6 µs (60.7k/s) |
| `chart` (`variant` + `pipe(custom)`: 5 / 50 / 200 rows) | 28.0 µs (39.2k/s) | 150.7 µs (6.90k/s) | 620.7 µs (1.64k/s) |
| `diff` (`pipe(block, custom)`: 5 / 50 / 250 lines)      |   6.2 µs (175k/s) |    6.7 µs (167k/s) |    6.3 µs (174k/s) |
| `trail-card` (`partial: true`)                          |   9.3 µs (118k/s) |  17.7 µs (61.3k/s) |  42.2 µs (25.0k/s) |
| `tabs` (`partial: true`)                                |   9.3 µs (130k/s) |  38.1 µs (29.3k/s) | 218.0 µs (4.96k/s) |
| `table` (`partial: true`)                               | 20.6 µs (51.3k/s) | 146.9 µs (6.94k/s) | 603.3 µs (1.69k/s) |
| `chart` (`partial: true`)                               | 22.1 µs (49.1k/s) | 147.3 µs (7.33k/s) | 544.2 µs (1.91k/s) |
| `diff` (`partial: true`)                                |   5.2 µs (223k/s) |    5.4 µs (218k/s) |    5.4 µs (219k/s) |

### Streaming (`comark().read({ partial: true })` + `safeParse({ partial: true })`)

| Stream                          |             Total | Per increment |
| ------------------------------- | ----------------: | ------------: |
| Small (40 increments, 2.1 KB)   |   6.09 ms (177/s) |        152 µs |
| Medium (100 increments, 6.1 KB) | 27.52 ms (36.5/s) |        275 µs |
| Large (200 increments, 14.5 KB) | 119.58 ms (8.4/s) |        598 µs |

Single-increment scaling across the 14.5 KB fence:

| Length         | Time per increment |   Ops/s |
| -------------- | -----------------: | ------: |
| 25% (3.6 KB)   |           331.7 µs | 3,494/s |
| 50% (7.3 KB)   |           591.4 µs | 1,892/s |
| 75% (10.9 KB)  |           838.5 µs | 1,375/s |
| 100% (14.5 KB) |         1,016.3 µs | 1,089/s |

Each increment grows linearly with prefix length (`~70 µs/KB`), making a full stream `O(n²)` in document length.

### Adapters (`read` vs `safeParse`)

| Case                                     |        Small (10) |       Medium (40) | Large (100, ~50 KB) |
| ---------------------------------------- | ----------------: | ----------------: | ------------------: |
| `comark().read` (5.3 / 21.0 / 52.6 KB)   | 0.55 ms (2.80k/s) |   1.52 ms (739/s) |     4.36 ms (256/s) |
| `safeParse` on comark blocks             | 0.15 ms (8.72k/s) | 0.63 ms (1.99k/s) |     1.50 ms (795/s) |
| `markdown().read` (5.9 / 23.3 / 58.3 KB) |   6.96 ms (147/s) | 28.52 ms (36.6/s) |   68.72 ms (14.6/s) |
| `safeParse` on markdown sections         | 0.15 ms (8.29k/s) | 0.61 ms (2.04k/s) |     1.52 ms (788/s) |

### Write, stringify, prompt, JSON Schema & define-time

| Case                                                 |              Small |             Medium |              Large |
| ---------------------------------------------------- | -----------------: | -----------------: | -----------------: |
| `write` (trail-card / 12-route tabs / 200-row table) |  18.6 µs (56.2k/s) | 116.1 µs (8.89k/s) |   1,587 µs (657/s) |
| `stringify` (small / medium / large nodes)           |  12.8 µs (81.7k/s) |  65.3 µs (16.0k/s) | 325.2 µs (3.18k/s) |
| `library().prompt()` (3 / 20 / 100 blocks)           |  40.6 µs (25.7k/s) | 270.3 µs (3.80k/s) |   1,597 µs (645/s) |
| `toJsonSchema` (trail-card / tabs / chart)           |   0.9 µs (1.22M/s) |    1.8 µs (593k/s) |    3.8 µs (279k/s) |
| Define block schemas (10 / 50 / 100)                 |  20.9 µs (52.6k/s) |  96.3 µs (10.9k/s) | 189.4 µs (5.50k/s) |
| `library()` validating examples (10 / 50 / 100)      | 124.3 µs (9.59k/s) | 572.1 µs (1.93k/s) |   1,078 µs (983/s) |

### Reference: plain props validation (markshape vs Valibot vs Zod)

| Props             |       markshape |          Valibot |              Zod |
| ----------------- | --------------: | ---------------: | ---------------: |
| Small (2 props)   | 2.1 µs (675k/s) | 0.1 µs (7.08M/s) | 0.1 µs (13.2M/s) |
| Medium (10 props) | 3.1 µs (369k/s) | 0.5 µs (2.31M/s) | 0.2 µs (4.33M/s) |
| Large (25 props)  | 6.3 µs (172k/s) |  2.3 µs (444k/s) |  2.3 µs (457k/s) |
