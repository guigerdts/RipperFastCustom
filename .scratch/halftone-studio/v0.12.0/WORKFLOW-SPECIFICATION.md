# v0.12.0 — Workflow Specification

The production workflow: stage contracts, invariants, cancellation, memory and
determinism. Pure and host-free (D10). This document is normative: an implementation
that disagrees with it is wrong, not merely different.

---

## 1. Workflow shape

```
intake → preparation → color → grading → sharpening → separation → screening → output
```

| Stage | Required | Skippable by | Reason |
| --- | --- | --- | --- |
| `intake` | yes | — | nothing runs without a validated canvas |
| `preparation` | no | `null` | optional creative/technical prep |
| `color` | no | `null` | optional colour transform |
| `grading` | no | `null` | optional look |
| `sharpening` | no | `null` | optional and explicitly so |
| `separation` | **yes** | — | screening consumes ink planes |
| `screening` | **yes** | — | the product's output is a screen |
| `output` | yes | — | policy: preview vs production |

Order is fixed in code. A preset cannot reorder stages, duplicate a stage, or
introduce a stage that does not exist (D11). An unknown stage key is an error, not
an extension point.

---

## 2. Stage contract (uniform)

Every stage implements exactly this shape:

```ts
interface StageContract<In, Out, Params> {
  readonly id: StageId;                 // 'preparation' | 'color' | ...
  readonly version: number;             // per-stage schema version
  readonly requires: readonly StageId[];// declared prerequisites
  validate(params: unknown): ValidationResult<Params>;
  estimate(params: Params, input: In): ResourceEstimate;
  run(
    input: In,
    params: Params,
    ctx: StageContext
  ): StageOutcome<Out>;
}
```

`StageContext` is the only channel for side concerns:

```ts
interface StageContext {
  readonly cancelled: () => boolean;      // cooperative token
  readonly progress: (fraction: number) => void; // 0..1 within the stage
  readonly limits: ResourceLimits;        // pixels, kernel radius, memory budget
  readonly trace: (event: StageTraceEvent) => void; // diagnostics only
}
```

No stage may read a clock, a random source, the filesystem, or the host SDK.

---

## 3. Per-stage declarations

### 3.1 `intake`

| Field | Value |
| --- | --- |
| Input | `CanvasDescriptor` + `RasterSurface` |
| Output | validated `IntakeResult` |
| Contracts | `_shared/raster`, `halftone/input.ts:240` (existing gate) |
| Params | `{ requireAlpha: boolean; acceptedDepths: [8,16,32] }` |
| Dependencies | none |
| Errors | `BufferInvariant`, `UnsupportedDepth`, `DimensionLimit`, `AlphaMissing` |
| Limits | `MAX_SURFACE_PIXELS = 33_554_432` |
| Cancellation | entry check only (fast) |
| Memory | input is referenced, never copied |
| Determinism | pure |

### 3.2 `preparation`

| Field | Value |
| --- | --- |
| Input | `RasterSurface` |
| Output | `RasterSurface` (same dimensions, same alpha) |
| Params | `LevelsParams`, `CurveParams`, `TonalRangeParams`, `SelectionParams`, `CleanupParams` |
| Dependencies | none |
| Errors | `NonMonotoneCurve`, `InvalidTolerance`, `MaskDimensionMismatch` |
| Limits | no upscale; area unchanged |
| Cancellation | per row batch |
| Memory | one working surface + mask surfaces |
| Determinism | pure; monotone curve evaluated by a fixed polynomial |

Invariants: alpha preserved byte-for-byte unless `transparencyCleanup` is
explicitly enabled; dimensions never change; no implicit colour-space conversion.

### 3.3 `color`

| Field | Value |
| --- | --- |
| Input | `RasterSurface` + `sourceSpace` |
| Output | `RasterSurface` + `targetSpace` |
| Params | `{ targetSpace, mixer?, mono?, balance? }` |
| Dependencies | `preparation` if that stage is present |
| Errors | `UnknownSpace`, `MixerDimension`, `UnrepresentableValue` |
| Limits | none beyond surface |
| Cancellation | per row batch |
| Memory | one working surface |
| Determinism | `f64` arithmetic; documented rounding at the output boundary |

Invariant: a value outside the source gamut is clamped **at the output boundary**,
never mid-chain, and the clamp count is reported.

### 3.4 `grading`

| Field | Value |
| --- | --- |
| Input | `RasterSurface` |
| Output | `RasterSurface` |
| Params | `{ gradient, interpolation, duotone?, gradientMap?, lut? }` |
| Dependencies | `color` if present, else `preparation`, else `intake` |
| Errors | `InvalidStop`, `NonFiniteStop`, `UnknownInterpolation`, `LutShape` |
| Limits | LUT resolution ≤ 65 536 entries (1-D) |
| Cancellation | per row batch |
| Memory | LUT is `O(resolution)`, not `O(pixels)` |
| Determinism | LUT built once per run, then applied identically |

Invariant: imported stops are normalised before use; the raw imported order is
never authoritative.

### 3.5 `sharpening`

| Field | Value |
| --- | --- |
| Input | `RasterSurface` |
| Output | `RasterSurface` |
| Params | `{ amount, radius, threshold, edgeProtection, haloLimit, noiseProtection }` |
| Dependencies | `grading` / `color` / `preparation` as present |
| Errors | `InvalidRadius`, `HaloLimitOutOfRange` |
| Limits | radius ≤ declared maximum; kernel memory bounded |
| Cancellation | per row batch |
| Memory | two working surfaces (source + blurred) |
| Determinism | separable blur with fixed kernel construction |

Invariants: dimensions unchanged; alpha copied verbatim; **amount `0` must be a
byte-identical no-op**, verified by test.

### 3.6 `separation`

| Field | Value |
| --- | --- |
| Input | `RasterSurface` + resolved `ProductionProfile` |
| Output | `SeparatedPlanes` (`u16` per ink) + `CoverageReport` |
| Params | `{ channels, whiteInk?, underbase?, trc?, limits?, knockout? }` |
| Dependencies | all present upstream stages |
| Errors | `ProfileUnresolved` (fail closed), `ChannelCountMismatch`, `InkLimitExceeded` |
| Limits | channel count bounded by profile; TAC validated |
| Cancellation | per channel, then per row |
| Memory | one plane per ink |
| Determinism | fixed-point `u16`, single quantisation rule |

Invariant: alpha is **not** a channel. White ink is an explicit channel, not a
repurposed alpha.

### 3.7 `screening`

| Field | Value |
| --- | --- |
| Input | `SeparatedPlanes` |
| Output | `ScreeningResult` (one 1-bit raster per ink) + canonical snapshot |
| Params | `{ lpi, angle, dotShape }` per channel |
| Dependencies | `separation` (**required**) |
| Errors | `RasterLimitExceeded`, `UnsupportedDotShape`, `InvalidLpi` |
| Limits | `MAX_RASTER_PIXELS = 100_000_000` |
| Cancellation | per output row per channel (existing behaviour) |
| Memory | one output raster per ink |
| Determinism | frozen lattice origin `(0,0)`; canonical SHA-256 |

Invariant: `fm` remains rejected. A request for FM returns a typed error, not a
silent fallback to AM.

### 3.8 `output`

| Field | Value |
| --- | --- |
| Input | `ScreeningResult` + snapshot |
| Output | `PipelineResult` (`preview` or `production`) |
| Params | `{ mode: 'preview' \| 'production', previewResolution }` |
| Dependencies | `screening` |
| Errors | `PreviewResolutionInvalid`, `ProductionNotAccepted` |
| Limits | preview resolution ≤ production resolution |
| Cancellation | entry check |
| Memory | none additional |
| Determinism | snapshot hash recorded, not recomputed differently |

`production` mode requires the existing acceptance gate
(`halftone/contracts/output.ts:34-62`). `preview` mode never claims production
acceptance.

---

## 4. Pipeline state machine

```ts
type PipelineState =
  | { kind: 'idle' }
  | { kind: 'validating' }
  | { kind: 'running'; stage: StageId; fraction: number }
  | { kind: 'succeeded'; result: PipelineResult }
  | { kind: 'cancelled'; at: StageId }
  | { kind: 'failed'; issues: PipelineIssue[] };
```

Legal transitions only: `idle → validating → running ↔ running → {succeeded |
cancelled | failed}`. A `succeeded` state is terminal for that run. Re-running
requires a new run object; state is never reused.

---

## 5. Cancellation

- The token is `() => boolean`, matching the existing
  `halftone/contracts/cancellation.ts:16`.
- Checked at stage entry, then per row batch inside the stage.
- A cancelled run **owns nothing**: no result, no snapshot, no materialisation plan.
- Cancellation is not an error. It produces `kind: 'cancelled'` with the stage name.
- Cancellation never leaves a partially written host layer: materialisation is
  atomic per layer and aborts before starting if cancelled.

---

## 6. Memory policy

| Rule | Value |
| --- | --- |
| Peak working set | `≤ 4 × surface bytes` outside screening |
| Screening peak | `input planes + output rasters + one row buffer` |
| Surface cap | `33_554_432` pixels |
| Raster cap | `100_000_000` pixels (screening) |
| Preview | must use `targetSize`-style downscale at intake, never post-hoc shrink |

A stage that cannot fit its estimate under `ResourceLimits` fails **before**
allocating, with `ResourceEstimate.exceeded`.

---

## 7. Determinism requirements (D5)

Testable, per platform:

1. Two runs of the same preset over the same bytes produce identical output bytes.
2. Two runs produce identical snapshot hashes.
3. Stage ordering is not observable in output.
4. Iteration order over channels and rows is fixed and documented.
5. No `Math.random`, no `Date`, no `performance.now`, no locale-dependent sorting.
6. Floating-point reductions are performed in a fixed order.

Not promised: identical bytes between different architectures.

---

## 8. Error model

```ts
interface PipelineIssue {
  readonly stage: StageId;
  readonly code: string;         // engine-scoped registry code
  readonly severity: 'error' | 'warning';
  readonly message: string;      // English, user-safe
  readonly context?: JsonValue;  // bounded, no secrets, no pixel dumps
}
```

Rules:

- An `error` aborts the run. There is no partial success.
- A `warning` never changes output; it is reported alongside a successful result.
- Codes come from the owning engine's registry, resolved through
  `_shared/diagnostics` primitives (D9).
- No issue ever contains a raw pixel buffer or an absolute path.

---

## 9. Progress

- Reported as `(stage, fraction ∈ [0,1])` through an injected sink.
- Fractions are monotone within a stage and never exceed `1`.
- The orchestrator maps stage completion into an overall fraction using declared
  stage weights; it does not invent weights at runtime.
- Progress is best-effort and carries no determinism guarantee.

---

## 10. The "reachable from the application" requirement (TC2)

A stage is not "done" because its engine passes tests. It is done when this chain
exists and a user action reaches it:

```
UI action → plugin store → pipeline.run(preset, profile, hostPort) → result
   → preview render (real pixels) → materialisation plan → adapter → pixel layers
```

Acceptance for reachability, per area:

| Area | Reachable when |
| --- | --- |
| 01–06 | a preset stage backed by the area can be selected in the UI and changes the preview |
| 07 | a preset can be saved, loaded, validated and executed from the UI |
| 08 | a run materialises into named pixel layers in a real document |

Until then, the UI must show the area's real status, not a working-looking control.
