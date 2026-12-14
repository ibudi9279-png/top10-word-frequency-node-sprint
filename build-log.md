# Build log — top10-word-frequency-node-sprint

Competition: u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636
(Fastest Top-10 Word Frequency Sprint in Node, $2, deadline 2026-12-18T02:00Z).
Kit verified: all 19 files sha256-match kit.json; kit.json sha256 equals the
`?format=json` manifest. Kit contract: entrypoint is main.ts run as
`node main.ts` on Node 22 (not main.mjs), reads the single file in
$MAKEFUN_INPUT_DIR (default /input), writes $MAKEFUN_OUTPUT_DIR/<id>.out
(default /output), 1.5s cap per case, hidden inputs about 0.8-4 MB,
least CPU wins.

## Design candidates benchmarked (in-process, median/min ms, shared VM noisy)

Variants on practice (1.37 MB) / 88k-distinct / 430k short words /
4.6 MB long words / 38k tie / prose:
- latin1 split + Map + sort-ish selection: slowest (practice ~83-96 ms).
- regex match + Map: practice ~52-87 ms.
- byte scan + open-addressing hash table, exact compare per repeat:
  practice ~15-19 ms, but long-word case pays a full compare per repeat.
- packed base-27 code in a Map: distinct-heavy case collapses (~177 ms).
- chosen hybrid: direct counters for 1-3 letters; exact base-32 packed
  codes (32^10 = 2^50) for 4-10 letters in an open-addressing typed-array
  table (identity is the code itself, no string, no compare); words over
  10 letters hash only their suffix during the same scan (prefix already
  packed) into a second table and confirm with an exact byte comparison,
  so engineered hash collisions cannot merge words.
  In-process medians (quiet-ish runs): practice ~14-17 ms, distinct
  ~19-20 ms, short ~10.7 ms, long (4.6 MB) ~23-25 ms, tie ~14 ms,
  prose ~14-15 ms.
- Slot mix compared: imul-based mixes vs ((code/32|0) ^ (code|0)) & mask;
  the cheap xor mix was as fast or faster on every case, kept.
- Table sized next pow2 >= bytes/12 (min 16384, max 524288), grows at
  70% load by rehashing the distinct-slot list; long table likewise.
- Top-10 selection inlines primitive candidates (no per-distinct
  allocation), lexicographic byte compare only on count ties at the
  threshold or during insertion.

## Correctness

- grade-local (process driver): 4/4 examples, 100/100 points, byte-identical
  regrade.
- Brute-force cross-check vs regex+Map reference: 76 cases (sample, empty,
  whitespace-only, constructor, prefix ties ab/aba/abab/abb/abc/b,
  3000-letter words sharing a 2999-letter prefix, counts past 65535,
  60 random small-alphabet tie-heavy cases with mixed whitespace,
  8 larger prose/long-word cases), each run twice byte-identical: all pass.

## Revision after first test

Added `process.exit(0)` after the synchronous write so Node teardown is not
paid on the CPU clock; grade-local still 4/4, 100/100.

## Subprocess timing (startup + run, median of 9, VM heavily loaded)

Empty Node program alone: ~184 ms median on this loaded VM, so absolute
numbers are inflated; net of that, practice ~56-90 ms, short ~35 ms,
long (4.13 MB) ~47-65 ms. In-process numbers above are the cleaner signal.
