# Benchmarks

Run with `pnpm bench` (`vp test bench --run --experimental.viteModuleRunner=false`). Each number below is the median of three runs on the same machine.

## Environment

- **Machine**: AMD Ryzen 7 255 w/ Radeon 780M Graphics (8 cores / 16 threads, x86_64 Linux)
- **Node**: v24.21.0
- **Date**: 2026-12-18

## Profile findings (baseline, `node --cpu-prof`)

1. **`safeParse` on 200-row `table` + 200-row `chart` (2,861 samples)**:
   - `soundNodes` / `soundNode` (`src/nodes.ts`): **37.3% total** (24.3% + 7.4% + 3.5% + 2.0% self) — allocated a fresh copy of every node and children array only to discard it when sound.
   - `readTable` (`src/parse.ts`): **24.6% total** (12.7% self) — re-filtered `row.children` inside the column loop (`O(rows × cols²)`) and built `Place` objects + path strings per cell even without issues.
   - `runChecks` / Proxy `get` (`src/parse.ts`): **10.6% total** (3.0% self in `Proxy` trap) — inserted an empty `Set` into `refused` on clean blocks, wrapping clean outputs in a `Proxy` on every check.
   - Garbage collector: **6.0% self**.
2. **Streaming 200 increments of a 14.5 KB fence (2,614 samples)**:
   - `comark` `runParse` / `markdown-exit`: **50.7% total** — Comark only reuses completed top-level nodes, so one open fence re-parsed the whole prefix on every token (`O(n²)`).
   - `src/comark.ts` (`read` 16.6%, `flow` 12.4%, `element` 11.9%, `phrasing` 8.2%): re-converted the entire tree on every increment.
   - `safeParse` (`src/parse.ts`): **12.4% total** (`soundNodes` 6.7%).
   - Garbage collector: **10.7% self**.
3. **`write` 200-row table + `comark().read` 52.6 KB (3,564 samples)**:
   - `escape` (`src/stringify.ts`): **17.8% total** (15.6% self) — ran 12 regex `.replace()` passes and `split("\n").map().join("\n")` on every plain text cell.
   - `fields` (`src/write.ts`): **12.4% self** — allocated `new Map(Object.entries(record))` inside the column loop for every cell.
   - Small 2-prop `frontmatter` profile (1,196 samples): `readBlock` 26.7% self + `readProps` 14.5% self + GC 17.1% from per-call `Map`/`Set`/`Place`/`Context` allocations and `limitOf` eager message formatting.

## Baseline vs After

### Core (`safeParse`)

| Case                                                   |    Baseline (S / M / L) |      After (S / M / L) |     Large speedup |
| ------------------------------------------------------ | ----------------------: | ---------------------: | ----------------: |
| `trail-card`                                           |   10.8 / 22.7 / 72.4 µs |    4.9 / 9.1 / 21.9 µs |          **3.3x** |
| `tabs` (2 / 12 / 50 nested routes)                     |  17.4 / 77.3 / 430.0 µs |  7.5 / 27.3 / 123.5 µs |          **3.5x** |
| `table` (5 / 50 / 200 rows)                            | 20.9 / 153.6 / 586.4 µs |  8.9 / 57.7 / 221.0 µs |          **2.7x** |
| `variant` (prop)                                       |     3.9 / 6.4 / 17.6 µs |     2.8 / 3.1 / 6.5 µs |          **2.7x** |
| `chart` (`variant` + `pipe(check)`: 5 / 50 / 200 rows) | 28.0 / 150.7 / 620.7 µs | 11.9 / 57.6 / 224.6 µs |          **2.8x** |
| `diff` (`pipe(block, check)`: 5 / 50 / 250 lines)      |      6.2 / 6.7 / 6.3 µs |     4.4 / 4.3 / 4.3 µs |          **1.5x** |
| `trail-card` (`partial: true`)                         |    9.3 / 17.7 / 42.2 µs |    4.9 / 7.7 / 14.4 µs |          **2.9x** |
| `tabs` (`partial: true`)                               |   9.3 / 38.1 / 218.0 µs |   6.1 / 15.4 / 70.3 µs |          **3.1x** |
| `table` (`partial: true`)                              | 20.6 / 146.9 / 603.3 µs |  9.5 / 57.0 / 229.1 µs |          **2.6x** |
| `chart` (`partial: true`)                              | 22.1 / 147.3 / 544.2 µs |  8.5 / 46.9 / 200.1 µs |          **2.7x** |
| `diff` (`partial: true`)                               |      5.2 / 5.4 / 5.4 µs |     4.1 / 4.2 / 5.6 µs | noise (S/M ~1.3x) |

### Streaming (`comark().read({ partial: true })` + `safeParse({ partial: true })`)

| Stream                          | Baseline total (per inc) | After total (per inc) |  Speedup |
| ------------------------------- | -----------------------: | --------------------: | -------: |
| Small (40 increments, 2.1 KB)   |         6.09 ms (152 µs) |      4.78 ms (120 µs) | **1.3x** |
| Medium (100 increments, 6.1 KB) |        27.52 ms (275 µs) |     14.12 ms (141 µs) | **1.9x** |
| Large (200 increments, 14.5 KB) |       119.58 ms (598 µs) |     27.55 ms (138 µs) | **4.3x** |

Single-increment scaling across the 14.5 KB fence (alternating real tail token):

| Length         |   Baseline |    After |  Speedup |
| -------------- | ---------: | -------: | -------: |
| 25% (3.6 KB)   |   331.7 µs | 113.5 µs | **2.9x** |
| 50% (7.3 KB)   |   591.4 µs | 165.8 µs | **3.6x** |
| 75% (10.9 KB)  |   838.5 µs | 170.0 µs | **4.9x** |
| 100% (14.5 KB) | 1,016.3 µs | 223.2 µs | **4.6x** |

### Adapters (`read` vs `safeParse`)

| Case                                     | Baseline (10 / 40 / 100) |   After (10 / 40 / 100) |                   Large change |
| ---------------------------------------- | -----------------------: | ----------------------: | -----------------------------: |
| `comark().read` (5.3 / 21.0 / 52.6 KB)   |    0.55 / 1.52 / 4.36 ms |   0.54 / 1.63 / 4.75 ms |    within noise (parser-bound) |
| `safeParse` on comark blocks             |    0.15 / 0.63 / 1.50 ms |   0.05 / 0.21 / 0.59 ms |                       **2.6x** |
| `markdown().read` (5.9 / 23.3 / 58.3 KB) |  6.96 / 28.52 / 68.72 ms | 9.54 / 35.25 / 79.85 ms | within noise (micromark-bound) |
| `safeParse` on markdown sections         |    0.15 / 0.61 / 1.52 ms |   0.05 / 0.21 / 0.51 ms |                       **3.0x** |

### Write, stringify, prompt, JSON Schema & define-time

| Case                                                 |     Baseline (S / M / L) |       After (S / M / L) | Large speedup |
| ---------------------------------------------------- | -----------------------: | ----------------------: | ------------: |
| `write` (trail-card / 12-route tabs / 200-row table) |  18.6 / 116.1 / 1,587 µs |   7.0 / 37.3 / 173.6 µs |      **9.1x** |
| `stringify` (small / medium / large nodes)           |   12.8 / 65.3 / 325.2 µs |    4.4 / 17.3 / 90.7 µs |      **3.6x** |
| `library().prompt()` (3 / 20 / 100 blocks)           |  40.6 / 270.3 / 1,597 µs | 27.5 / 198.7 / 994.1 µs |      **1.6x** |
| `toJsonSchema` (trail-card / tabs / chart)           |       0.9 / 1.8 / 3.8 µs |      0.9 / 1.6 / 4.6 µs |  within noise |
| Define block schemas (10 / 50 / 100)                 |   20.9 / 96.3 / 189.4 µs |  19.2 / 85.0 / 165.3 µs |     **1.15x** |
| `library()` validating examples (10 / 50 / 100)      | 124.3 / 572.1 / 1,078 µs | 65.6 / 281.0 / 540.9 µs |      **2.0x** |

`library()` is gone since these numbers were taken: `prompt(blocks)` validates the examples of a schema the first time it sees it and not again, so the `prompt()` case in `bench/tools.bench.ts` measures the `library().prompt()` row.

### Reference: plain props validation (markshape vs Valibot vs Zod)

| Props             |                 markshape (baseline -> after) |          Valibot |              Zod |
| ----------------- | --------------------------------------------: | ---------------: | ---------------: |
| Small (2 props)   | 2.1 µs (675k/s) -> **0.5 µs (2.42M/s, 3.6x)** | 0.1 µs (7.28M/s) | 0.1 µs (12.7M/s) |
| Medium (10 props) |  3.1 µs (369k/s) -> **1.6 µs (677k/s, 1.8x)** | 0.5 µs (2.22M/s) | 0.3 µs (3.72M/s) |
| Large (25 props)  | 6.3 µs (172k/s) -> **5.5 µs (193k/s, 1.12x)** |  2.4 µs (436k/s) |  2.5 µs (431k/s) |

## Bundle size (esbuild `--bundle --format=esm --minify`, gzip level 9)

| Entry                                                                   | Minified |  Gzipped |
| ----------------------------------------------------------------------- | -------: | -------: |
| `markshape` full (`dist/index.mjs`)                                     | 42.21 kB | 15.16 kB |
| `markshape` `{ block, string, heading, safeParse }`                     | 24.18 kB |  9.43 kB |
| `markshape` `{ block, string, heading, toJsonSchema }` (no `safeParse`) | 25.54 kB |  9.88 kB |
| `valibot` `{ object, string, safeParse }` (reference)                   |  2.62 kB |  1.10 kB |
| `zod/v4-mini` `{ object, string }` (reference)                          | 12.11 kB |  4.31 kB |

Tree-shaking drops `write`, `stringify`, `prompt`, `toJsonSchema`, `config`, and unused atoms cleanly. Two design choices keep the small bundle at 9.43 kB gzip:

1. Monolithic dispatch in `src/parse.ts` (18.6 kB of the 24.2 kB small bundle) pulls every atom's reader (`table`, `entry`, `code`, a nested block, `array`, `variant`, `flag`, `bound`, Standard Schema, all `pipe` actions) because atoms are pure frozen data objects without per-atom reader functions.
2. `block()` attaches `"~standard".validate` closing over `readBlock`, so even `{ block, string, heading, toJsonSchema }` without `safeParse` pulls all of `src/parse.ts`.
