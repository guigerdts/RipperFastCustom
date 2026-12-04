# v0.12.0 — Existing Capabilities

What the repository actually contains, as opposed to what its documentation
claims. Every claim carries `path:line`. Line numbers were established by a static
read at `HEAD ae4a3e57e9c53b630f2eca62521918aeb64d4293`; nothing was executed.

**Reading rule for this document.** "Implemented" means *engine-level code plus
tests*. It does **not** mean *reachable by a user*. Those are different facts and
this release exists because they diverge.

---

## 0. The headline finding

| Engine | Implemented | Tested | Imported by `src/` outside itself |
| --- | --- | --- | --- |
| `halftone` | yes | yes | contracts + `hashCanonical` only |
| `color` | yes | yes | **nothing** |
| `morphology` | yes | yes | **nothing** |
| `graphics` | no — contracts only | no | nothing |
| `export` | no — README only | no | nothing |

`assembleScreeningResult` (`src/engines/halftone/result.ts:603-607`),
`convertColor` (`src/engines/color/index.ts:8-12`) and the morphology operations
(`src/engines/morphology/index.ts:9-21`) are called only from `tests/`.

The module registry exposes one `available` module and five `pending`
(`src/modules/registry.ts:10-17`). The pending modules render an explicit pending
screen rather than simulated behaviour.

---

## 1. `halftone` — implemented, host-free, unwired

**Entry point.** `assembleScreeningResult` (`src/engines/halftone/result.ts:603-607`),
documented as the single screening entry (`src/engines/halftone/README.md:11-30`).

**Supporting exports.**
`validateInputContract` (`input.ts:240`),
`validateScreeningRequest` (`contracts/validation.ts:508`),
`resolvePreview` (`preview.ts:58`),
`acceptForProduction` (`contracts/output.ts:34`),
`sealSnapshot` / `verifySnapshot` (`snapshot.ts:82`, `snapshot.ts:108`),
`hashCanonical` / `sha256Hex` (`canonical.ts:273`, `canonical.ts:198`).

**What it computes.** Input gate → request validation → separation → TRC/limits →
geometry → per-cell screening → assembly. One raster per ink channel plus a sealed
snapshot (`src/engines/halftone/README.md:32-56`; `result.ts:618-890`).

**Numeric representation — this is the important part.**

| Layer | Type | Source |
| --- | --- | --- |
| Input | `Uint8Array \| Uint16Array` | `contracts/request.ts:31` |
| Separated / tonal planes | `Uint16Array` fixed-point | `contracts/separation.ts:147-148`, `contracts/tonal.ts:51-77` |
| Sampling plane | `Float64Array` | `contracts/screening.ts:49-55` |
| Output raster | `Uint8Array`, `bitsPerPixel: 1`, values `0\|1` | `contracts/result.ts:30-40`, allocation `result.ts:497` |

Quantisation rule: `floor(x * 65535 + 0.5)` (`contracts/result.ts:25`,
`tonal.ts:80`). Geometry is double precision; canvas sizing is `floor(x + 0.5)`
(`contracts/geometry.ts:8-10`, `geometry.ts:70`).

**Determinism.** Lattice origin and phase frozen at `(0,0)`
(`contracts/geometry.ts:24-27`, `geometry.ts:78-80`, `geometry.ts:133-134`).
Tiling is a write selection, not a raster definition
(`src/engines/halftone/README.md:69-83`). Canonical SHA-256 snapshot
(`result.ts:879`, `canonical.ts:197-198`).

**Limits.** `MAX_RASTER_PIXELS = 100_000_000` (`result.ts:54`, `result.ts:693-699`).

**Cancellation.** `CancellationToken = () => boolean`
(`contracts/cancellation.ts:16`), consulted once per output row per channel
(`result.ts:453-476`) plus an entry check (`result.ts:623`). A cancelled run owns
no raster and no snapshot (`contracts/result.ts:242-246`).

**Screening capabilities.** AM only. `fm` is **typed but rejected**
(`contracts/screening.ts:4-9`, `src/engines/halftone/README.md:7-9`). Dot shapes:
`round | elliptical | square` only (`contracts/screening.ts:7-9`,
`screening.ts:78-80`).

**Tonal.** TRC interpolation, reproduction limits, four-stage summaries
(`tonal.ts:1-19`, `tonal.ts:308-309`, `contracts/tonal.ts:51-77`).

**Separation.** Modes `channel-preserving`, `linear-mixing`, `icc`
(`contracts/separation.ts:22`), the last as a caller-injected pure converter
(`contracts/separation.ts:96-127`). No ICC engine exists.

---

## 2. `color` — implemented, unused by `src/`

**Entry points** (`src/engines/color/index.ts:8-12`): `convertColor`,
`validateColorValue`, `computeInkCoverage`, `evaluateInkLimits`,
`computeTrapOffset`.

**What it computes.** Naive device RGB↔CMYK algebra, identity conversion, spot
identity preservation/refusal (`conversion.ts:1-20`, `conversion.ts:181`);
per-channel coverage with process/spot subtotals and an uncapped total
(`coverage.ts:1-11`); caller-declared ink limits and TAC (`limits.ts:1-12`);
straight-edge trapping offset (`trapping.ts:1-13`).

**Numeric.** Normalised JS `number` in `[0,1]`. No 8/16-bit samples. No rounding,
no clamping. This was the v1 contract, with a `1e-12` device round-trip. v2 keeps
that tolerance for sRGB transfer and RGB↔HSB, but adds per-operation tolerances:
`2e-6` for RGB↔XYZ, `1e-6` for Lab/LCH round-trips and the achromatic threshold,
and `1e-12` for mono/balance no-ops. See `src/engines/color/README.md` §
"Tolerances by operation".

**Determinism.** Pure; no clock, randomness or I/O. Diagnostics sorted by declared
channel id (`src/engines/color/README.md:183-193`).

**Critical gap for v0.12.0.** There is **no Lab, no HSB/HSV, no LCh**. Only device
RGB↔CMYK. `README.md:31-32` states the colour engine does "no pixel work".

---

## 3. `morphology` — implemented, unused by `src/`

**Entry points** (`src/engines/morphology/index.ts:9-21`): kernel factories,
`dilateMask`, `erodeMask`, `computeOutline`, `expandStroke`.

**What it computes.** Discrete min/max lattice erosion/dilation
(`morphology.ts:1-19`, `morphology.ts:127`, `morphology.ts:138`); morphological
gradient outline (`outline.ts:1-23`); disk stroke expansion (`stroke.ts:1-14`).

**Numeric.** `CoveragePlane = { width, height, data: Uint8Array }` in `[0,255]`,
integer samples, never binarised (`contracts/mask.ts:28-32`). Integer cell offsets.
`MAX_KERNEL_RADIUS = 256` (`kernels.ts:25`).

**Explicit non-capabilities** (`src/engines/morphology/README.md:13-20`,
ADR-0015:36-38): no open/close/thinning, no sub-cell geometry, no unit conversion.

---

## 4. `graphics` — contract-only protected WIP

No `index.ts`, no implementation, no consumer, no test.

| File | Declares |
| --- | --- |
| `contracts/surface.ts:31-37` | `RasterSurface`; bounds `MAX_SURFACE_DIMENSION = 16384`, `MAX_SURFACE_PIXELS = 33_554_432` (`:22`, `:29`) |
| `contracts/mask.ts:19-52` | `MaskKind`, `Mask`, `MASK_OPERATIONS`, `MaskResult` |
| `contracts/rect.ts:21-46` | `Rect`, `RectFillOptions`, `PixelRead` |
| `contracts/issue.ts:11-42` | graphics issue registry and scopes |

Not exported by any barrel; reachable only by deep import. **Do not modify** (D3).

`contracts/surface.ts:11` contains the prose `no document.` that trips the
architecture-boundary regex — see `IMPLEMENTATION-ROADMAP.md` §6.

---

## 5. `export` — absent

`src/engines/export/README.md:1-7` only. Declares a serialisation responsibility
with no code. **Stub. Not a capability.**

---

## 6. Tonal / profile / persistence layer

**Production profile schema v1.** `ProductionProfileDocument`
(`src/modules/halftone-studio/profiles/model.ts:141-154`):

```
schemaVersion: 1
id, version, processKind
metadata { name, description, createdAt, updatedAt }
output { dpi, allowedResolutions | null }
constraints { minimumCellPixels | null, minimumInputSamplesPerScreenLine | null }
separation { channel-preserving{channelMap} | linear-mixing{matrix} }
channels[] { id, inkName, dataKind, displayColor|null,
             screening { lpi, angle, dotShape } }
```

Gate: `schema.ts:1-22` rejects missing/newer/unsupported versions; migration is an
explicit chain, empty in v1 (`parse.ts:32-43`). Serialisation: fixed key order and
two-space indent for reproducible bytes (`serialization.ts:1-57`). Persistence:
one `<id>.json` per profile behind `ProfileFileSystem`
(`persistence.ts:30-96`, `persistence.ts:137-321`).

**Deliberate exclusions from v1** (`model.ts:24-31`): TRC, ink limits, ICC, ink
amounts, overprint, trapping.

**Engine profile is wider than the persisted schema.** Optional `trc`, `limits`,
`separation`, `processAttributes` exist in `engines/halftone/contracts/profile.ts:19-58`
but cannot be persisted. This is a real, load-bearing gap.

**No preset exists.** `model.ts:14-16` says "presets, if they ever exist". There is
no preset type, module, repository or UI anywhere in `src/`.

---

## 7. Adapters and host surface

**Declared but never called.** `getPixels` exists only as a type declaration
(`src/types/host.d.ts:58-61`) and a feature detection
(`src/adapters/photoshop/capabilities.ts:107-108`).
`docs/ARCHITECTURE.md:203` marks it "documented · never called";
`docs/COMPATIBILITY.md:206` confirms.

**Absent write path.** No `createPixelLayer`, no `putPixels`, no channel write, no
`batchPlay`, no export encoder
(`docs/COMPATIBILITY.md:207-221`, `docs/ARCHITECTURE.md:208-209`,
`docs/ARCHITECTURE.md:219-220`).

**Preview contradiction.** `resolvePreview` is wired into the engine
(`result.ts:643`) and has a production-acceptance gate
(`contracts/output.ts:34-62`), but no preview render reaches the UI:
`PreviewPanel` is an explicit unavailable placeholder
(`src/ui/screens/halftone-studio/parts.ts:256-308`, `src/i18n/en.ts:158-164`).

---

## 8. Duplications to consolidate (D7, D8, D9)

### 8.1 Five buffer representations

1. Input `Uint8Array | Uint16Array` — `halftone/contracts/request.ts:31`
2. `Uint16Array` fixed-point tonal/separation —
   `halftone/contracts/separation.ts:148`, `halftone/contracts/tonal.ts:51-77`
3. `Float64Array` sampling — `halftone/contracts/screening.ts:52`
4. `Uint8Array` 1-bit raster — `halftone/contracts/result.ts:30-40`
5. `Uint8Array` coverage — `morphology/contracts/mask.ts:28-32`,
   `graphics/contracts/surface.ts:31-37`

There is no canonical pixel-buffer type anywhere.

### 8.2 The same shape declared three times

`{ width, height, data: Uint8Array }` appears as `MaskSource`
(`halftone/contracts/separation.ts:130-138`), `CoveragePlane`
(`morphology/contracts/mask.ts:28-32`) and `RasterSurface`
(`graphics/contracts/surface.ts:31-37`). The graphics comment admits the mirroring
(`surface.ts:5-8`). No shared type exists.

### 8.3 Four diagnostic systems

`IssueSeverity`, `JsonValue`, `IssueContext`, `ISSUE_REGISTRY`, `createIssue`,
`resolveOutcomeStatus` are re-declared per engine: halftone
(`halftone/contracts/issue.ts:11-59`, `:131`, `:180`), colour
(`color/contracts/issue.ts:13-47`, `:87`, `:132`), morphology
(`morphology/contracts/issue.ts:11-42`, `:68`, `:109`), graphics
(`graphics/contracts/issue.ts:11-42`, `:76`, `:117`). The comments cite cycle
avoidance (`color/contracts/issue.ts:4-11`).

### 8.4 Vocabulary duplication

- `ChannelDataKind = 'tone' | 'mask'` (`halftone/contracts/profile.ts:16`) vs
  `PROFILE_DATA_KINDS` (`profiles/model.ts:51-53`).
- `SEPARATION_MODES` includes `icc` (`halftone/contracts/separation.ts:22`); the
  module list excludes it (`profiles/model.ts:46`). Intentional; the adapter is a
  hand-written bridge.
- `isFiniteNumber`, `isNormalizedValue`, `asRecord` copied in
  `halftone/contracts/validation.ts:11-18`, `color/validation.ts:10-17`,
  `morphology/validation.ts:16-23`.

---

## 9. Test surface (configuration only — not executed)

From `package.json:11-21` and `vitest.config.ts:1-10`:

| Command | Effect |
| --- | --- |
| `npm run test` | `vitest run`, include `tests/**/*.test.ts`, `happy-dom` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | `eslint .` |
| `npm run format:check` | `prettier --check .` |
| `npm run check` | typecheck && lint && format:check && test |
| `npm run build` | `node scripts/build.mjs` |
| `npm run package` | check && build |
| `npm run validate:manifest` | `vitest run tests/compatibility` |

Layout: `tests/unit/` (~51 files), `tests/acceptance/` (9), `tests/performance/`
(6), `tests/compatibility/` (3), `tests/integration/` (1, skipped).

**Baseline is NOT claimed green.** `npm run check` cannot pass while
`graphics/contracts/surface.ts:11` trips the boundary rule.

---

## 10. What this establishes for the design

1. The algorithmic core is real and testable; the product layer is missing.
2. Two capabilities must be built from nothing: gradients/grading and sharpening.
3. One structural gap blocks three areas: there is no canonical raster type and no
   raster composition primitive that is ours to implement.
4. Colour science must gain Lab/HSB/LCh before Area 02 can be called done.
5. The profile schema must widen before TRC, limits and white ink can be persisted.
