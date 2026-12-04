# v0.12.0 — Eight-Areas Architecture

The integrated design. Eight capability areas, one pipeline, no duplicate engines.

Status: **proposal**. Nothing here is implemented.

---

## 0. Target module map

```
src/engines/
  _shared/
    raster/          canonical surface descriptor, validation, format conversion
    diagnostics/     shared diagnostic primitives (D9)
    numeric/         clamp, quantise, lerp, finite/normalised guards
  color/             EXTEND  — spaces, mixer, mono, balance, selection, difference
  halftone/          EXTEND  — separation (white ink), screening unchanged
  morphology/        KEEP    — cleanup primitives, already implemented
  prep/              NEW     — pre-separation tonal + mask composition
  gradient/          NEW     — stops, interpolation, duotone, gradient map, 1D LUT
  sharpen/           NEW     — halo-controlled output sharpening
  pipeline/          NEW     — stage contracts, orchestrator, preset evaluation
  graphics/          FROZEN  — protected WIP contracts, not edited
  export/            FROZEN  — README only, no implementation this release
```

New pure engines: **three** (`prep`, `gradient`, `sharpen`) plus one orchestration
layer (`pipeline`). Three existing engines are extended, one is kept unchanged, two
are frozen. That is not "eight modules".

### Why `prep` is a new engine and not more code in `halftone/tonal.ts`

They operate in different domains and conflating them is the bug this release is
supposed to remove:

| | `prep` | `halftone/tonal` |
| --- | --- | --- |
| Domain | image (RGB / luminance) | ink (per-channel) |
| Position | before separation | after separation |
| Purpose | creative/technical preparation | reproduction curve and ink limit |
| Failure if merged | prep curves silently alter ink TRC | TRC is mistaken for a look |

The existing `tone` contract is a *reproduction* curve. Image preparation is not.

---

## 1. Shared foundation (`src/engines/_shared/`)

### 1.1 `raster/` — canonical surface (D8)

```ts
type SampleFormat = 'u8' | 'u16' | 'f32';
type SampleLayout = 'chunky' | 'planar';

interface RasterSurface {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly format: SampleFormat;
  readonly layout: SampleLayout;
  readonly data: Uint8Array | Uint16Array | Float32Array;
}
```

Construction **validates**, and rejection is a typed diagnostic, never a repair:

| Check | Rule |
| --- | --- |
| Dimensions | positive safe integers |
| Area | `width × height ≤ MAX_SURFACE_PIXELS` |
| Dimension | `width ≤ MAX_SURFACE_DIMENSION`, `height ≤ MAX_SURFACE_DIMENSION` |
| Channels | positive integer, `≥ 1` |
| Format ↔ data | `u8`→`Uint8Array`, `u16`→`Uint16Array`, `f32`→`Float32Array` |
| Length | `data.length === width × height × channels` exactly |
| Layout | declared layout is the only interpretation; no inference |

Limits are taken from the existing declarations rather than invented:
`MAX_SURFACE_DIMENSION = 16384`, `MAX_SURFACE_PIXELS = 33_554_432`
(`graphics/contracts/surface.ts:22,29`).

**Aliasing, without touching protected files.** `MaskSource`
(`halftone/contracts/separation.ts:130-138`), `CoveragePlane`
(`morphology/contracts/mask.ts:28-32`) and the frozen `graphics` `RasterSurface`
are structural equivalents. The canonical type is declared in `_shared/raster`;
existing types become structural aliases when their owners authorize the edit.
The frozen `graphics` file is **not modified**; the divergence is registered as a
known risk, not resolved by trespass.

### 1.2 `diagnostics/` (D9)

Moved primitives only: `IssueSeverity`, `JsonValue`, `IssueContext`,
`createIssue`, `resolveOutcomeStatus`. Each engine keeps its own
`ISSUE_REGISTRY`, its own codes and its own scopes. `_shared/diagnostics` imports
nothing from any engine, so no cycle is possible.

### 1.3 `numeric/`

One implementation of `clamp01`, `quantiseU16` (`floor(x*65535+0.5)`, matching
`halftone/contracts/result.ts:25`), `lerp`, `isFiniteNumber`,
`isNormalisedValue`, `asRecord`. This removes the three copy-pasted validator
helpers listed in `EXISTING-CAPABILITIES.md` §8.4.

---

## 2. Area 01 — Image Preparation

**Disposition:** new engine `engines/prep/` + reuse of `color/selection` and
`morphology`.

| Operation | Implementation | Notes |
| --- | --- | --- |
| Input black point | `prep/levels` | per-channel or luminance-linked |
| Input white point | `prep/levels` | must not crop below black point |
| Gamma / midtones | `prep/levels` | `x^(1/gamma)` with `gamma > 0` |
| Output levels | `prep/levels` | range remap, clamped |
| Curves | `prep/curves` | monotone cubic or explicit control points; **no** spline overshoot |
| Tonal range | `prep/levels` | black/white clipping report |
| Colour-range selection | `color/selection` | tolerance in ΔE or HSB, explicit |
| Tolerance | `color/selection` | same units as the selected distance |
| Background removal | **composition** | selection → mask → morphology cleanup |
| Transparency cleanup | `prep/alpha` + `morphology` | alpha threshold, defringe by erosion |
| Masks | `_shared/raster` + `morphology` | single coverage type |
| Edge cleanup | `morphology` | erode/dilate/outline, already tested |
| Shadow preparation | `prep/levels` | separate shadow lift, protects black point |
| Highlight protection | `prep/levels` | highlight roll-off, protects white point |

**Background removal is defined, not implied** (D14): colour-range selection +
tolerance + mask + morphological cleanup. There is **no semantic segmentation** and
this release makes no such claim.

**Invariants.** Dimensions and alignment preserved exactly. Alpha is never
implicitly premultiplied. `prep` never mutates its input surface.

**Host status.** Fully implementable host-free. No UXP dependency.

---

## 3. Area 02 — Colour Science

**Disposition:** extend `engines/color/`.

| Capability | Implementation | Status |
| --- | --- | --- |
| RGB | exists (`conversion.ts`) | extend to canonical surfaces |
| CIELAB | **new** `spaces/lab.ts` | D65 reference white, explicitly documented |
| HSB / HSV | **new** `spaces/hsb.ts` | distinct from HSL and from luminance |
| LCh | **new** `spaces/lch.ts` | derived from Lab |
| Conversions | `spaces/convert.ts` | round-trip tested |
| Colour difference | `difference.ts` | ΔE76 and ΔE2000; selection declares which |
| Channel mixer | `mixer.ts` | matrix on normalised channels |
| B&W per-colour mixing (E1) | `mono.ts` | weights per colour band + constant |
| Cast correction (R1) | `balance.ts` | grey-world / white-point, gain + offset |
| Tonal grading | `balance.ts` | lift/gamma/gain, temperature/tint |
| Profile management | **out of scope** (D4) | sRGB declared, ICC absent |
| Out-of-range values | `numeric/clamp` + policy | clamp at boundary, never mid-chain |

**Non-negotiable vocabulary.** Luminance (Y, linear), lightness (L\*, Lab),
HSB value (max component) and an RGB channel are four different quantities. The
design forbids using one name for another; the glossary in `results.json` records
the canonical terms.

**Precision.** Conversions compute in `f64`. Surfaces may be `u8`, `u16` or `f32`.
Per-operation tolerances supersede the original single `≤ 1e-6` statement:
`2e-6` for RGB↔XYZ (seven-decimal matrices, worst case `1.703028e-6`), `1e-6`
for Lab/LCH round-trips and the LCH achromatic threshold, `1e-12` for sRGB
transfer, RGB↔HSB and mono/balance no-ops, and `≤ 1` code value for `u8`/`u16`
materialization. See `src/engines/color/README.md` § "Tolerances by operation".

**Host status.** Fully implementable host-free.

---

## 4. Area 03 — Gradient & Tone Grading

**Disposition:** new engine `engines/gradient/`. Nothing exists today.

| Capability | Implementation |
| --- | --- |
| Gradient definitions | `definition.ts` — ordered stops, positions in `[0,1]` |
| Colour stops | `stop.ts` — colour + position |
| Alpha stops | `stop.ts` — alpha + position, independent of colour stops |
| Interpolation | `interpolate.ts` — `'srgb' \| 'linear-rgb' \| 'lab'` |
| Midpoints | `interpolate.ts` — per-segment bias, `midpoint ∈ (0,1)` |
| Duotone / tritone | `map.ts` — tonal ramp onto 2–3 colours |
| Gradient map | `map.ts` — 1-D luminance → colour |
| Tone grading | `map.ts` — composition of transfer curves + colour ramp |
| Generated LUT | `lut.ts` — **1-D LUT only** in v0.12.0 |
| Colour presets | `presets.ts` — own schema, no external assets |
| Stop normalisation | `normalise.ts` — sort, dedupe, clamp, reject NaN |
| Schema versioning | each document carries `schemaVersion` |

**Interpolation space is explicit, never implied.** Default is `linear-rgb`
(physically correct for mixing light); `srgb` is available for parity with common
editors; `lab` is available for perceptual ramps. A gradient that does not name its
space is invalid.

**The 400-gradient corpus is untrusted input.** The v0.11.0 audit found the GRD
stops do not reliably preserve positions. Therefore `normalise.ts` is mandatory on
import: sort by position, drop duplicates within tolerance, clamp to `[0,1]`,
insert missing endpoints, reject non-finite. **No raw imported stop is ever
executed.**

**3-D LUT is out of scope.** Generating a `.cube` from an arbitrary pipeline
requires a sampling policy and a gamut decision that deserve their own increment.

**Host status.** Fully implementable host-free.

---

## 5. Area 04 — Sharpening

**Disposition:** new engine `engines/sharpen/`. Nothing exists today.

| Capability | Implementation |
| --- | --- |
| Detail enhancement | `usm.ts` — unsharp mask in linear-light RGB |
| Amount | scalar, `≥ 0` |
| Radius | in pixels, converted from physical units at output |
| Threshold | minimum local contrast before applying |
| Edge protection | `masks.ts` — luminance-gradient mask |
| Halo suppression | `halo.ts` — clamp overshoot to local min/max |
| Output sharpening | `output.ts` — radius scaled by dpi, applied post-resize |
| Noise protection | threshold + optional detail mask |
| Transparency preservation | alpha is copied verbatim, never sharpened |

**What E5 is, honestly.** E5 is a **halo-controlled unsharp mask** with edge and
noise protection. It is **not** deconvolution. The Nik `SHP3RPS` RAW presharpener
was observed as a name and parameter vocabulary only; its kernel was never
recovered, and this design does not pretend otherwise.

**Halo suppression mechanism.** After computing the sharpened value, clamp it to
the local neighbourhood min/max expanded by a declared overshoot allowance. This
bounds ringing by construction rather than by tuning a threshold afterwards.

**Invariants.** Dimensions unchanged. Alpha unchanged. No operation on premultiplied
data without declaring it.

**Host status.** Fully implementable host-free.

---

## 6. Area 05 — Separation

**Disposition:** extend `engines/halftone/separation.ts` and
`engines/color/coverage.ts`.

| Capability | Implementation | Notes |
| --- | --- | --- |
| Per-ink separation | exists | keep |
| Channel-preserving | exists | keep |
| Linear mixing | exists | keep |
| ICC | caller-injected converter only | no engine (D4) |
| White ink | **new** `separation/white.ts` | separate channel, explicit |
| White underbase | **new** `separation/underbase.ts` | derived from coverage, not from alpha |
| Coverage | exists (`color/coverage.ts`) | reuse, extend to canonical surface |
| Per-ink TRC | exists in engine, **not persistable** | schema v2 extends |
| Ink limits / TAC | exists (`color/limits.ts`) | keep |
| Overprint | **declared, not implemented** | semantic contract only |
| Knockout | **new** `separation/knockout.ts` | subtract underlying coverage |
| Channel management | `separation/channels.ts` | canonical channel descriptors |
| Separation snapshots | reuse `halftone/snapshot.ts` | canonical hash |

**The five artefacts of a white-ink run are never conflated** (from
`SemitonosBlanco.atn`): original image, computed coverage, white coverage, mask,
rasterised result. Each is a distinct typed value in the pipeline.

**Alpha is not a spot channel.** `separation` produces *coverage data*. Whether that
coverage ever becomes a Photoshop channel is an Area 08 question with a documented
answer: `imaging.putPixels` targets pixel layers only (TC1). No code may treat
alpha as a spot channel, and no UI may label it as one.

**Host status.** Host-free. Spot-channel *writing* is pending real-Photoshop
research; it is not claimed.

---

## 7. Area 06 — Screening

**Disposition:** **keep** `engines/halftone/screening.ts` unchanged.

| Capability | Status |
| --- | --- |
| AM screening | implemented, tested |
| Frequency (lpi) | implemented |
| Angle | implemented |
| Geometry / lattice | implemented, frozen origin `(0,0)` |
| Dot shape: round / elliptical / square | implemented |
| Dot shape: cross / diamond / line | **not implemented** |
| TRC | implemented |
| Reproducibility | canonical SHA-256 snapshot |
| Raster limits | `MAX_RASTER_PIXELS = 100_000_000` |
| Memory control | cooperative cancellation per row per channel |
| FM screening | **rejected at contract level** — not "partial", not "coming" |

**Two prohibitions, restated because they are easy to violate later.**

1. No second screening engine. Any new screening behaviour is a parameter or a
   capability *inside* `halftone/screening.ts`.
2. Photoshop's `Bitmap` conversion is **not** a substitute for our screening. It may
   appear only as a comparison reference in documentation, never as the
   implementation behind a UI control.

**Compatibility with preparation and separation.** Screening consumes the
post-separation per-ink tonal plane in `u16` fixed-point. `prep` and `color` operate
on RGB before separation. The boundary is the separation stage; no stage may skip
it to feed screening from RGB directly.

**Host status.** Host-free.

---

## 8. Area 07 — Preview & Workflow

**Disposition:** new pure layer `engines/pipeline/` + extension of
`halftone/preview.ts` and `halftone/snapshot.ts`. Persistence stays in
`modules/halftone-studio/profiles/`.

| Capability | Implementation |
| --- | --- |
| Deterministic preview | `pipeline/preview.ts`, delegating policy to `halftone/preview.ts:58` |
| Preview resolution | explicit, declared per run, recorded in the snapshot |
| Snapshots | reuse `sealSnapshot` / `verifySnapshot` (`snapshot.ts:82,108`) |
| Operation history | **not in v0.12.0** — snapshots, not undo |
| Production presets | `pipeline/preset/` — see `PRESET-SCHEMA.md` |
| Workflow orchestration | `pipeline/orchestrator.ts` — fixed stage order |
| Processing state | `PipelineState` discriminated union |
| Progress | stage-level progress events, injected sink |
| Safe cancellation | cooperative `CancellationToken`, checked per stage and per row |
| Error handling | typed `PipelineIssue`, fail-closed |
| Reproducibility | canonical hash over inputs + resolved preset + profile |
| Before/after comparison | **not in v0.12.0** |

**Stage order is code, not data** (D11):

```
intake → preparation → color → grading → sharpening → separation → screening → output
```

Optional stages are skipped by `null`, never by reordering.

**Dependency injection.** The pipeline receives its engines and its host port as
injected contracts. It imports no UXP, no filesystem, no UI (D10). This is what makes
the whole workflow testable under Ubuntu with fakes.

**Host status.** Host-free.

---

## 9. Area 08 — Photoshop Integration

**Disposition:** new adapters under `src/adapters/photoshop/`. The only host-aware
layer.

| Capability | Documented UXP API | Status |
| --- | --- | --- |
| Read document pixels | `imaging.getPixels` | documented; adapter **not implemented** |
| Read layer pixels | `imaging.getPixels({ layerID })` | documented; adapter **not implemented** |
| Read pixel buffer | `PhotoshopImageData.getData({ chunky, fullRange })` | documented; adapter **not implemented** |
| Inspect document | DOM: dimensions, resolution, mode, depth | partially declared, not called |
| Create pixel layer | `document.createPixelLayer` | documented; adapter **not implemented** |
| Write pixels | `imaging.putPixels` | documented; adapter **not implemented** |
| Create image data | `imaging.createImageDataFromBuffer` | documented; adapter **not implemented** |
| Spot Channel write | **none documented** | **research only, not a feature** |
| Export | no validated path | **not implemented** |

### 9.1 The 16-bit rule (D8, operator condition)

The engine works in `[0..65535]`. Photoshop's `fullRange` defaults to **`false`**,
meaning the reduced range `[0..32768]`. Every 16-bit path must therefore set it
explicitly:

- **Read:** `imageData.getData({ fullRange: true })`
- **Write:** `imaging.createImageDataFromBuffer(buffer, { …, fullRange: true })`

The adapter is the *only* place allowed to make this decision. Consequence of
getting it wrong: silent halving of tonal precision — a defect that looks like a
bad separation, not like a bug.

### 9.2 Materialisation contract (TC1)

`imaging.putPixels` writes **only into a pixel layer**. Named consequence: spot
channels cannot be materialised through this path, and the product must not present
them as materialised.

Materialisation therefore means: create one pixel layer per ink, in a declared
order, with a declared name, at a declared opacity, on top of the untouched
original. The original document layer is never overwritten.

### 9.3 Version compatibility

`dist/` targets Photoshop 24.4+ (manifest API v2); `dist-legacy/` targets
22.0–24.3. Adapters must feature-detect, not assume: the existing capability surface
(`src/adapters/photoshop/capabilities.ts`) is the model to extend.

**Host status.** UXP-documented, adapter-pending, **unverified in Photoshop**.

---

## 10. Dependency rules

```
_shared        ← imports nothing from engines
engines/*      ← may import _shared and other engines, never adapters/modules/UI
pipeline       ← may import every engine, never adapters/UI
adapters       ← may import engine types and the host SDK
modules / ui   ← may import pipeline, adapters, profiles
```

Forbidden and testable:

- Any `engines/**` file importing `photoshop`, `uxp`, `fs`, DOM globals.
- Any `adapters/**` file importing `ui/**`.
- Any `pipeline/**` file importing `ui/**`, `fs`, or `uxp`.

---

## 11. What this architecture deliberately does not build

- An eighth-plus engine for "composition" — `_shared/raster` covers it.
- A second screening engine.
- A second tonal system — `prep` prepares, `halftone/tonal` reproduces.
- An ICC engine.
- A semantic background remover.
- A 3-D LUT generator.
- An export encoder.
- A spot-channel writer.
- Any dependence on Nik assets, Adobe Looks, or ATN parameter values.
