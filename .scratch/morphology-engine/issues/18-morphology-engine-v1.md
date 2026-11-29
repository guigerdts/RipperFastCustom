---
Type: task
Status: closed
Feature: morphology-engine
Ticket: 18
---

# 18 — Morphology engine v1 (screen printing and DTF)

Implement the pure morphology kernel under `src/engines/morphology/`: erosion, dilation,
outline and stroke expansion over discrete coverage planes. No UI, no Photoshop, no raster
painting, no Graphics Engine.

## Specs

- **S1 (purity).** TypeScript strictly typed: no `any`, no host (`photoshop`/`uxp`), no DOM,
  no Node APIs, no filesystem, no network, no global state, no clocks, no randomness. Enforced
  by `tests/compatibility/architecture-boundary.test.ts`.
- **S2 (separation).** Contracts, algorithms and the public API live in separate modules; the
  public seam is a small typed barrel.
- **S3 (operations).** v1 provides erosion, dilation, outline (morphological gradient) and
  stroke expansion. Open/close/thinning are future work and are not claimed as implemented.
- **S4 (representation).** Input and output are `CoveragePlane`: `width`, `height`, and a
  row-major `Uint8Array` with one integer coverage sample per cell in `[0, 255]`. This mirrors
  `MaskSource` in the halftone separation contract, so a mask channel can be routed through
  the engine without a new profile field, and a future Graphics Engine can allocate the same
  buffer shape.
- **S5 (structuring element).** A `StructuringElement` is an explicit set of integer offsets
  with its origin at `(0, 0)`. Factories: square, cross, disk (integer radius), and a canonical
  constructor for custom offsets. Offsets are deduplicated and canonically ordered. No implicit
  kernel.
- **S6 (adjacency).** Adjacency is defined by the kernel, not assumed. A square kernel is
  8-connected for radius 1; a cross kernel is 4-connected.
- **S7 (units).** All distances are integer cells. The engine does not convert DPI, mm, points
  or pixels; no implicit unit conversion (DOMAIN-MODEL I9). Stroke radius is in cells.
- **S8 (canvas boundary).** The output always has the input dimensions. Out-of-canvas samples
  are explicit: `outside: 'empty'` (0 coverage, the default) or `outside: 'full'` (255).
- **S9 (valid parameters).** Dimensions are positive safe integers whose product equals
  `data.length`. Kernels are non-empty sets of finite integer offsets without duplicates.
  Radii are non-negative integers up to a documented resource bound. Boundary policies are a
  closed set.
- **S10 (empty input).** An all-zero plane is valid and produces an all-zero plane under the
  default boundary. A zero-dimension plane is invalid, never a silent empty result.
- **S11 (precision).** Operations are discrete and exact: min/max over integer samples, no
  floating-point arithmetic in any result, no rounding, no clamping other than the documented
  morphological gradient. Deterministic output for the same input.
- **S12 (geometric vs pixel).** v1 is discrete cell morphology, not continuous geometry and
  not image processing: there is no polygon offsetting, no sub-cell accuracy claim, no
  anti-aliasing, no colour sampling and no raster painting. Results are cell-accurate.
- **S13 (domain integration).** `ProductionProfileDocument` is unchanged: no schema field, no
  migration. Dynamic N channels, spot inks, `tone` and `mask` data kinds are respected by
  operating on one coverage plane at a time; channels are never assumed to be CMYK. Color and
  halftone contracts and hashes are not modified.
- **S14 (no cycles).** `morphology` imports nothing from `color` or `halftone`; the dependency
  direction stays engines-to-nothing.
- **S15 (docs).** README, ROADMAP, product-scope-inventory, ARCHITECTURE and an ADR record what
  is implemented, what is approximate and what is future work.
- **S16 (gates).** `npm run check`, focused tests, full suite, modern and legacy build,
  `git diff --check`, GGA per commit. No `--no-verify`, no disabled gates, no deleted tests, no
  force-push. `HEAD == origin/master` and a clean tree at the end.

## Tasks

- T1 — contracts (issue registry, mask/kernel/result types) and validation. **Done** — `bb64ee7`.
- T2 — kernel factories with canonical offsets. **Done** — `78223b0`.
- T3 — erosion and dilation core with boundary policy. **Done** — `fab5683`.
- T4 — outline (morphological gradient). **Done** — `1b68b16`.
- T5 — stroke expansion (disk dilation by radius in cells). **Done** — `1b68b16`.
- T6 — tests under `tests/unit/morphology/`. **Done** — `03d3dde`, `5c11e18`, `bb46134`,
  `4263a29` (91 tests).
- T7 — docs: README, ADR-0015, ROADMAP, ARCHITECTURE, product-scope-inventory. **Done** — this
  commit.
- T8 — gates, commits, push and final report. **Done** — see L5; push verified in the delivery
  report.

## Log

- L1 (request, normative summary): implement Morphology Engine v1 for serigraphy and DTF on
  `master`; pure engine under `src/engines/morphology/`; no Photoshop/UXP/DOM/Node/fs/network;
  no `any`; separate contracts/algorithms/public API; implement erosion, dilation, outline and
  stroke expansion; formally define representation, kernel, neighbourhood, units, borders,
  parameters, empty input and precision; distinguish geometric from pixel operations; define
  graphics-compatible mask contracts without implementing Graphics Engine; respect dynamic
  channels, spot inks, tone and mask; do not alter Color/Halftone contracts or hashes; no CMYK
  assumption; no circular dependencies; small typed seam; exhaustive tests including duality
  and erosion/dilation relations, determinism, no mutation and purity; update README,
  ARCHITECTURE, DOMAIN-MODEL (if applicable), product-scope-inventory and ROADMAP; out of scope
  UI, host integration, document manipulation, full rasterization, Graphics Engine, export and
  ICC; run real gates and GGA per commit; integrate safely and report; never simulate an
  independent review.
- L2: preflight clean at `8f60e54`; no morphology code exists yet; halftone `MaskSource` uses
  `width`/`height`/`Uint8Array` coverage `0..255`, which v1 mirrors.
- L3: representation decision — `CoveragePlane` mirrors halftone `MaskSource`; discrete cell
  morphology with integer cell units, no continuous geometry and no unit conversion
  (DOMAIN-MODEL I9). `ProductionProfileDocument`, colour contracts and halftone hashes are
  untouched.
- L4: the outline requires the origin in the kernel. Without it the two passes index different
  neighbours, `dilate - erode` can be negative and would wrap in the `Uint8Array`; such a kernel
  is rejected (`operation.kernel_without_origin`) instead of clamped. Duality is pinned with a
  reflected kernel for asymmetric elements.
- L5: focused tests 91 passed / 5 files; architecture boundary 6 passed; `npm run check` 942
  passed / 5 skipped, 67 files passed / 2 skipped; `npm run build` clean (modern + legacy,
  152.2 kB); `git diff --check` clean; GGA PASSED on every commit. A few strict-mode responses
  were ambiguous; each was retried with the identical commit, never disabled.
- L6: `MAX_KERNEL_RADIUS` is 256 cells — a resource guard for offset allocation, not a physical
  limit and not a print-resolution claim.
- L7: limitations kept explicit — open/close/thinning and skeletonisation are not named
  operations, there is no continuous geometry, no unit conversion and no raster painting. Real
  Photoshop validation is impossible on Linux and remains pending. `subagent` is denied by the
  runtime, so no independent technical review was performed or simulated.
