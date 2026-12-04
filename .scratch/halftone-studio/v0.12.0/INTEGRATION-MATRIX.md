# v0.12.0 — Integration Matrix

How the eight areas connect, what flows between them, and which engine owns each
boundary. This is the document that prevents eight islands.

---

## 1. Canonical data flow

```
                 CanvasDescriptor                     (host-free: w, h, dpi, depth, alpha)
                        │
  ┌─────────────────────▼─────────────────────┐
  │ 01 PREPARATION                            │  RasterSurface → RasterSurface
  │    levels · curves · tonal range          │
  │    colour-range selection · masks         │
  │    background removal · edge cleanup      │
  └─────────────────────┬─────────────────────┘
                        │ RasterSurface (RGB, alpha preserved)
  ┌─────────────────────▼─────────────────────┐
  │ 02 COLOUR SCIENCE                         │  RasterSurface → RasterSurface
  │    space conversion · mixer · mono (E1)   │
  │    cast correction · balance              │
  └─────────────────────┬─────────────────────┘
                        │ RasterSurface
  ┌─────────────────────▼─────────────────────┐
  │ 03 GRADIENT & TONE GRADING                │  RasterSurface → RasterSurface
  │    gradient map · duotone · 1-D LUT       │  (optional stage)
  └─────────────────────┬─────────────────────┘
                        │ RasterSurface
  ┌─────────────────────▼─────────────────────┐
  │ 04 SHARPENING                             │  RasterSurface → RasterSurface
  │    halo-controlled USM · edge protection  │  (optional stage)
  └─────────────────────┬─────────────────────┘
                        │ RasterSurface
  ┌─────────────────────▼─────────────────────┐
  │ 05 SEPARATION                             │  RasterSurface → SeparatedPlanes
  │    channels · coverage · white ink        │
  │    underbase · TRC · limits · knockout    │
  └─────────────────────┬─────────────────────┘
                        │ SeparatedPlanes (u16 fixed-point per ink)
  ┌─────────────────────▼─────────────────────┐
  │ 06 SCREENING                              │  Plane → InkRaster (1-bit per ink)
  │    AM · lpi · angle · shape · lattice      │
  └─────────────────────┬─────────────────────┘
                        │ ScreeningResult + canonical snapshot
  ┌─────────────────────▼─────────────────────┐
  │ 07 PREVIEW & WORKFLOW                     │  orchestration, preset, snapshot
  └─────────────────────┬─────────────────────┘
                        │ MaterialisationPlan
  ┌─────────────────────▼─────────────────────┐
  │ 08 PHOTOSHOP INTEGRATION                  │  pixel layers only (TC1)
  └───────────────────────────────────────────┘
```

---

## 2. Area-to-area matrix

`→` means "produces input for". `↔` means "shares a contract". `✗` means "must not
depend on".

| from \ to | 01 | 02 | 03 | 04 | 05 | 06 | 07 | 08 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **01 Preparation** | — | → | → | → | → | ✗ | → | ✗ |
| **02 Colour** | ↔ | — | → | → | → | ✗ | → | ✗ |
| **03 Gradient** | ✗ | → | — | → | → | ✗ | → | ✗ |
| **04 Sharpening** | ✗ | ↔ | ↔ | — | → | ✗ | → | ✗ |
| **05 Separation** | ✗ | ↔ | ✗ | ✗ | — | → | → | ✗ |
| **06 Screening** | ✗ | ✗ | ✗ | ✗ | ↔ | — | → | ✗ |
| **07 Workflow** | ↔ | ↔ | ↔ | ↔ | ↔ | ↔ | — | → |
| **08 Photoshop** | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ↔ | — |

Reading the two prohibitions that matter:

- **Screening never consumes RGB.** Only post-separation per-ink planes. Any path
  from colour directly into screening is an architecture violation.
- **Photoshop never reaches into an engine.** The adapter consumes stage contracts
  and results; it does not call engine internals.

---

## 3. Boundary contracts

| Boundary | Contract | Owner | Format |
| --- | --- | --- | --- |
| host → intake | `CanvasDescriptor` + `RasterSurface` | `_shared/raster` | `u8`/`u16`/`f32`, chunky |
| 01 → 02 | `RasterSurface` (RGB or Grey, alpha preserved) | `_shared/raster` | validated |
| 02 → 03 | `RasterSurface` + declared space | `color/spaces` | `lab` internally, out as `srgb` |
| 03 → 04 | `RasterSurface` | `_shared/raster` | validated |
| 04 → 05 | `RasterSurface` | `_shared/raster` | validated |
| 05 → 06 | `SeparatedPlanes` (`u16` per ink) | `halftone/contracts/separation` | fixed-point `[0..65535]` |
| 06 → 07 | `ScreeningResult` + snapshot | `halftone/contracts/result` | `bitDepth: 1` |
| 07 → 08 | `MaterialisationPlan` | `pipeline/materialisation` | pixel layers, ordered |
| 08 → document | `putPixels` into a created pixel layer | adapter | `fullRange: true` on 16-bit |

---

## 4. Reuse ledger — what each area reuses instead of rebuilding

| Area | Reuses | Does not rebuild |
| --- | --- | --- |
| 01 | `morphology` (erode/dilate/outline), `color` selection, `_shared/raster` | no new morphology |
| 02 | existing `conversion.ts`, `coverage.ts`, `limits.ts`, `trapping.ts` | no second colour algebra |
| 03 | `color/spaces` for interpolation, `_shared/raster` | no second colour conversion |
| 04 | `_shared/raster`, `morphology` for mask cleanup | no second blur primitive |
| 05 | `halftone/separation`, `color/coverage`, `color/limits`, `halftone/snapshot` | no second separation |
| 06 | `halftone/screening`, `halftone/geometry`, `halftone/tonal` | **no second screening engine** |
| 07 | `halftone/preview`, `halftone/snapshot`, `halftone/canonical` | no second snapshot/hash |
| 08 | `adapters/photoshop/capabilities` feature detection | no invented descriptors |

---

## 5. Contract-sharing rules

1. **One type per concept.** `RasterSurface` is the only pixel buffer type.
   `MaskSource` / `CoveragePlane` are structural aliases, not parallel truths.
2. **One diagnostic primitive set.** Registries stay per engine (D9).
3. **One quantisation rule.** `floor(x*65535+0.5)` lives in `_shared/numeric` and
   nowhere else.
4. **One hash.** `halftone/canonical.ts` is the only canonical serialiser.
5. **One retry of nothing.** No stage retries itself; the orchestrator decides.

---

## 6. Where each of the eight areas is testable

| Area | Ubuntu, host-free | Needs documented UXP | Needs real Photoshop |
| --- | --- | --- | --- |
| 01 Preparation | **yes, fully** | no | no |
| 02 Colour | **yes, fully** | no | no |
| 03 Gradient | **yes, fully** | no | no |
| 04 Sharpening | **yes, fully** | no | no |
| 05 Separation | **yes** (engine) | no | spot-channel *writing* only |
| 06 Screening | **yes, fully** | no | no |
| 07 Workflow | **yes**, with fake host port | no | no |
| 08 Photoshop | contract + fake | read/write/layer APIs | **all real behaviour** |

This is the answer to "what can be fully proven in Ubuntu": areas 01–07 and the
contract surface of 08. Everything that touches a real document is pending.

---

## 7. Failure propagation

| Failure | Owner | Effect |
| --- | --- | --- |
| Buffer invariant violated | `_shared/raster` | abort before any stage runs |
| Preset invalid / unknown version | `pipeline/preset` | abort, no partial run |
| Profile unresolved | `pipeline` | fail closed (D12) |
| Stage limit exceeded (raster, kernel) | the stage | typed issue, abort |
| Cancellation observed | the stage | abort, own no output |
| Host read fails | adapter | abort, no partial materialisation |
| Host write fails mid-way | adapter | abort; report which layers were created |

There is **no partial success**. A pipeline run either produces a complete result
plus snapshot, or produces nothing but a typed issue list.

---

## 8. Ordering guarantees the design depends on

1. Separation precedes screening, always. There is no RGB→screening path.
2. Preparation precedes colour, because selection masks must exist before any
   colour transform changes the values they were selected from.
3. Grading precedes sharpening, because sharpening amplifies edges that grading can
   move; the reverse order sharpens artefacts that are then recoloured.
4. Sharpening precedes separation, because sharpening operates on the continuous
   image, not on ink planes.
5. Materialisation follows screening, because it consumes final rasters.
6. Snapshot sealing follows the last compute stage and precedes materialisation, so
   the recorded hash describes exactly what is written.
