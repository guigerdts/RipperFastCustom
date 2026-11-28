# Color engine

Pure, host-independent color and ink arithmetic for prepress. The engine answers
four questions and nothing else:

1. What is this color in another device space?
2. How much ink does each channel put down, and what is the total?
3. Does that total or a single channel exceed a declared limit?
4. Where does a straight ink boundary move when it is trapped?

## Implemented in v1

| Area       | Implemented                                                               |
| ---------- | ------------------------------------------------------------------------- |
| Conversion | RGB <-> CMYK device algebra; identity conversion; spot identity preserved |
| Coverage   | Per-channel coverage, process/spot subtotals, total coverage (uncapped)   |
| Ink limits | Per-channel maxima, hard total (TAC), advisory total, stable diagnostics  |
| Trapping   | Straight-edge offset by a signed distance along the outward normal        |

## Explicitly not in v1

These are refused or absent, never approximated silently:

- **ICC colorimetry.** No profile is read, applied or claimed. Every transform
  records `colorimetry: 'device-approximation'` and `icc: false`. The schema
  (`ProductionProfileDocument`) has no ICC field, and this engine does not add
  one.
- **Spot ink characterization.** A spot ink holds its identity and tint. It is
  never converted to RGB or CMYK, because doing so needs a measured ink
  characterization that the domain does not model yet.
- **Pixel work.** No rasterization, sampling, morphology or image export. The
  engine consumes and produces numbers, not images.
- **Trapping geometry beyond one edge.** No polygon offsetting, joins, miter
  construction or corner handling. A caller with a path splits it into edges.
- **Universal ink limits.** v1 ships no default values. A limit exists only when
  the caller declares one.

## Public seam

Consumers import from the module barrel only:

```ts
import {
  computeInkCoverage,
  computeTrapOffset,
  convertColor,
  evaluateInkLimits,
  validateColorValue,
} from './index';
```

Every entry point returns a discriminated envelope. A rejected operation owns
diagnostics only, so a partially computed value never escapes:

```ts
const result = convertColor({ source: { space: 'rgb', r: 1, g: 0, b: 0 }, target: 'cmyk' });
if (result.status === 'converted') {
  // result.color, result.transform
}
```

## Conversions

All channel values are normalised device numbers in `[0, 1]`. The engine does
not accept 8-bit or 16-bit samples; the adapter that reads a document
normalises them.

RGB -> CMYK:

```
k = 1 - max(r, g, b)
c = (1 - r - k) / (1 - k), likewise m and y, when k < 1
when k === 1: c = m = y = 0 (exactly the black case)
```

CMYK -> RGB:

```
r = (1 - c) * (1 - k), likewise g from m and b from y
```

Properties, all tested:

- **No rounding and no clamping.** Out-of-range or non-finite channels are
  rejected (`color.channel_out_of_range`, `color.non_finite_channel`) before any
  arithmetic runs. Clipping is a caller decision, never a hidden engine side
  effect.
- **Round-trip precision.** Converting RGB -> CMYK -> RGB recovers the input
  within `1e-12` (the documented tolerance), including near-black samples.
- **Identity is explicit.** Same-space conversion returns a copy with the
  `identity` transform and `colorimetry: 'none'`.
- **Spot stays spot.** `spot -> spot` preserves `inkName` and `tint`. Any
  cross-space request involving a spot ink is rejected
  (`color.spot_conversion_unsupported`) rather than guessed.
- **Provenance is carried.** RGB <-> CMYK results name the
  `device-rgb-cmyk` transform and its version, so the distinction from
  colorimetry cannot be lost downstream.

## Ink coverage

```ts
const result = computeInkCoverage([
  { channelId: 'c', inkName: 'cyan', kind: 'process', coverage: 0.3 },
  { channelId: 's1', inkName: 'spot-orange', kind: 'spot', coverage: 0.2 },
]);
```

- Coverage is per ink channel, never assumed to be four CMYK channels. A
  job with one channel and a job with twelve are both valid.
- The caller classifies each channel as `process` or `spot`; the engine never
  infers a kind from an ink name.
- The report preserves input order and carries coverage plus a percentage per
  channel, process and spot subtotals, and an uncapped total.
- `totalCoverage` always equals the sum of the subtotals in the same report; it
  is not accumulated a second time.
- An empty job is valid and yields zero totals. Duplicate channel ids,
  unknown kinds, blank identifiers and out-of-range coverage are rejected.

## Ink limits and total area coverage

```ts
const limits = evaluateInkLimits(coverageReport, {
  channelMax: { k: 0.9 },
  totalMax: 3.0,
  totalWarning: 2.4,
});
```

- Every field of the declaration is optional. A missing field means "not
  declared", never zero. A `null` declaration completes with no diagnostics.
- Comparisons are strict: a value exactly equal to its limit passes.
- An exceeded hard per-channel or hard total limit is an `error` and the result
  is `violated` — a valid statement about a non-producible job. Only an invalid
  declaration is `rejected`.
- An exceeded advisory total is a `warning`; the result stays `completed`.
- When both a hard total and an advisory total are exceeded, only the hard error
  is reported, so one condition produces one diagnostic.
- Rejected declarations include a limit outside `[0, 1]` for a channel, a
  negative or non-finite limit, a limit naming a channel that is not in the
  report, and an advisory total above the hard total (which could never be
  observed on its own).

## Trapping (math only)

```ts
const result = computeTrapOffset({
  from: { x: 0, y: 0 },
  to: { x: 10, y: 0 },
  parameters: { operation: 'choke', inkSide: 'left', distance: 0.5 },
});
```

The operation moves a directed edge `from -> to` along its normal. All
conventions are explicit, because a trap that is off by one side is worse than
no trap at all:

- Coordinates and `distance` share one unit. The engine performs no unit
  conversion; using the same unit is the caller's responsibility.
- With a right-handed coordinate system, `left` is 90 degrees
  counter-clockwise from `from -> to`. A caller whose y axis points down must
  account for the flip when choosing `inkSide`.
- `normal` points away from the declared ink side. `signedDistance` is positive
  for `expand` and negative for `choke`.
- `expand` grows the ink region: the boundary moves away from it. `choke`
  shrinks it.
- `distance` must be finite and non-negative (`trap.invalid_distance`); the
  direction comes from `operation`, not from a sign.
- A zero distance returns the original endpoints with an exact zero
  displacement. An edge whose endpoints coincide is rejected
  (`trap.degenerate_edge`); there is no invented minimum length.
- No joins, corners or polygons are constructed.

## Diagnostics

`contracts/issue.ts` owns a closed registry. A code is declared once with fixed
severity and scope, and `createIssue` throws on an unregistered code, so no
module invents vocabulary at the call site. Errors reject an operation;
warnings and info allow it to complete.

Codes are grouped by scope: `color.*` (conversion), `coverage.*` (coverage
input), `ink.*` (limits and TAC), `trap.*` (trapping geometry).

## Determinism and numerics

- No clocks, randomness, ambient state or I/O. Same input, same output.
- No input is mutated; frozen inputs are valid.
- No premature rounding: values are carried at full precision and percentage
  fields are derived once.
- The only documented tolerance is `1e-12` for conversion round-trips. Limit
  comparisons are exact and strict, not tolerant.
- No property-order dependence in results: channel order follows the caller's
  input order, and limit checks iterate declared channel ids in sorted order so
  diagnostics are stable.

## Boundary rules

This directory is an engine and follows `src/engines/README.md`:

- no `photoshop` or `uxp` imports;
- no DOM access;
- no file, network or plugin-storage I/O;
- no clocks and no randomness;
- typed public functions, no `any`;
- no dependency on the sibling `halftone` engine (color is the lower layer).

These rules are enforced by `tests/compatibility/architecture-boundary.test.ts`
and by `tests/unit/color/contracts.test.ts`, not by convention.

## Relationship to production profiles

`ProductionProfile` and `ProductionProfileDocument` already model N ink
channels with `id`, ink identity, `dataKind`, `displayColor` and `separation`;
ADR-0005 settles that channels are independent inks, not a fixed CMYK set. The
color engine consumes the same shape of data (channel id, ink name, kind,
coverage) and introduces no parallel profile contract, no schema change and no
new persisted field. Mapping a profile's channels into coverage samples stays in
the caller; the engine does no document reading.

## Tests

`tests/unit/color/` covers reference conversion values (black, white, primaries,
secondaries, mixed samples), range and finiteness rejection, round-trip
precision, transform provenance, spot preservation and refusal, single/multi/
dynamic channel coverage, uncapped totals, empty jobs, per-channel and total
limits below/at/above, advisory warnings, invalid declarations, trapping
orientation, zero distance, degenerate edges, determinism, frozen-input purity,
registry integrity, barrel exports and engine purity.
