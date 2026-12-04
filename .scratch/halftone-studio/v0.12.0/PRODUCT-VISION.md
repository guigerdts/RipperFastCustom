# v0.12.0 — Product Vision

**RipperFastCustom — Professional Prepress & Halftone System**

Audit/design baseline: `master` @ `ae4a3e57e9c53b630f2eca62521918aeb64d4293`.
Document date: 2026-12-03. Status: **design proposal, not implemented, not approved for code.**

---

## 1. What v0.12.0 is

v0.12.0 turns a collection of well-tested but unreachable pure engines into one
reachable prepress product.

It is **not** a new project. It is **not** a rewrite. It is **not** eight plugins.

The single sentence that defines the release:

> A screen-printing and DTF operator can load a document, apply a reproducible
> prepress recipe, see a deterministic preview, and materialise the separated,
> screened result into Photoshop — using engines that already exist.

## 2. The problem this release solves

Static analysis found a specific, uncomfortable fact:

| Engine | Implemented | Tested | Reachable from the product |
| --- | --- | --- | --- |
| `halftone` | yes | yes | **no** |
| `color` | yes | yes | **no** |
| `morphology` | yes | yes | **no** |
| `graphics` | no (contracts only) | no | no |
| `export` | no (README only) | no | no |

`assembleScreeningResult`, `convertColor`, `dilateMask` and friends are called
**only from `tests/`**. The only `halftone-studio` import from the engine layer is
the contract barrel plus `hashCanonical`. The UI renders an explicit
"preview unavailable" placeholder.

So the product gap is not algorithmic. It is **connectivity**: no intake, no
orchestration, no preset, no preview render, no materialisation. v0.12.0 closes
exactly that gap, and only then adds the missing algorithmic capabilities.

## 3. The eight areas are one system

The eight areas are **capability slices of one pipeline**, not eight engines:

```
                 ┌──────────────────────────────────────────┐
  document  ───► │ 01 Image Preparation                     │
                 │ 02 Colour Science                        │
                 │ 03 Gradient & Tone Grading               │
                 │ 04 Sharpening                            │
                 │ 05 Separation                            │
                 │ 06 Screening                             │
                 │ 07 Preview & Workflow  (orchestrates)    │
                 └──────────────────────────────────────────┘
                                   │
                                   ▼
                 ┌──────────────────────────────────────────┐
                 │ 08 Photoshop Integration (adapters)      │
                 └──────────────────────────────────────────┘
```

Areas 01–06 are **pure, host-free stages**. Area 07 is the **orchestrator and
preset evaluator**, also pure. Area 08 is the **only** host-aware layer.

Reuse map (no duplication allowed):

| Area | Disposition | Home |
| --- | --- | --- |
| 01 Image Preparation | **extend** tonal; **compose** colour selection + morphology | `engines/halftone/tonal.ts`, `engines/color/selection.ts`, `engines/morphology/` |
| 02 Colour Science | **extend** | `engines/color/` |
| 03 Gradient & Tone Grading | **new** | `engines/gradient/` |
| 04 Sharpening | **new** | `engines/sharpen/` |
| 05 Separation | **extend** | `engines/halftone/separation.ts`, `engines/color/coverage.ts` |
| 06 Screening | **keep** unchanged | `engines/halftone/screening.ts` |
| 07 Preview & Workflow | **extend** preview/snapshot; **new** pipeline + preset | `engines/halftone/preview.ts`, `engines/halftone/snapshot.ts`, `engines/pipeline/` |
| 08 Photoshop Integration | **new** adapters | `adapters/photoshop/` |

Two genuinely new pure engines (`gradient`, `sharpen`), one new pure layer
(`pipeline`), one new adapter surface. Everything else is extension or reuse.

## 4. Product invariants

These hold for every release from v0.12.0 onward. They are architectural, not
aspirational.

1. **Host independence.** No file under `src/engines/` imports `photoshop`, `uxp`,
   any DOM global, or any filesystem module. Enforced by
   `tests/compatibility/architecture-boundary.test.ts`.
2. **Deterministic logic.** Same input + same parameters + same platform ⇒
   identical output. Golden tests pin it per platform. Cross-architecture
   bit-exactness is **not** promised (see D5).
3. **No simulated capability.** An unimplemented feature renders an explicit
   pending state. A functional-looking control with no engine behind it is a
   defect, not a placeholder.
4. **Fixed pipeline order.** Invalid stage orderings are **unexpressible** in the
   preset format, not merely rejected at runtime (see D11).
5. **Fail closed.** An unresolvable profile, an unknown stage version, or a
   broken preset aborts the run. It never silently substitutes defaults.
6. **Truthful capability reporting.** Every host-touching capability carries its
   real status: documented / implemented / measured / verified in Photoshop.
7. **Working colour space is sRGB.** No ICC engine in v0.12.0 (see D4).

## 5. Non-goals for v0.12.0

Explicitly out of scope. Not "later this release" — out of this release.

- ICC profile parsing, rendering intents, or chromatic adaptation.
- Spot Channel writing through UXP (`imaging.putPixels` targets pixel layers only).
- Semantic / ML background segmentation.
- FM screening. It stays rejected at the contract level.
- Portable preset+profile bundles.
- Any Nik Collection asset, preset, texture, or binary.
- Any Adobe proprietary Look or ATN action values treated as universal defaults.
- Photoshop-verified claims of any kind on this machine.

## 6. Non-destructive and destructive, stated plainly

"Non-destructive" is used precisely in this project:

- The **engine** is non-destructive: it never mutates its input buffers; every
  stage returns new surfaces.
- The **pipeline** is non-destructive to the user's document until an explicit
  materialisation step.
- **Materialisation creates layers.** It does not overwrite the user's original
  layer, and it does not write channels.

Anything that destroys or overwrites must be named as such in its own contract.

## 7. Definition of success

v0.12.0 succeeds when all of the following are true and demonstrable:

1. A preset describing preparation → colour → grading → sharpening → separation →
   screening → output validates strictly and runs end to end.
2. The same preset on the same input produces byte-identical output on the same
   platform, twice, in separate processes.
3. The pipeline is reachable from the application: a user action triggers it.
4. A deterministic preview of a real document is rendered, at a declared
   resolution, from real pixels.
5. The result is materialised into Photoshop **pixel layers**, one per ink, with
   `fullRange: true` on every 16-bit path.
6. Every capability that requires Photoshop is reported as *pending host
   validation*, never as working.
7. `npm run check` is green — which requires resolving the
   `architecture-boundary` false positive first (see `IMPLEMENTATION-ROADMAP.md`).
8. No protected WIP file, stash entry, or existing document is modified.

## 8. Version identity

The repository currently declares `0.1.0` in `package.json`, `manifest.json`,
`manifest-legacy.json` and `src/constants/app.ts`, while `ROADMAP.md` speaks of
`v0.2.0`. The `v0.12.0` label in this directory is a **work-track identifier**,
not a package version. Aligning every version string is its own increment and
requires authorization; it is registered as a contradiction in
`results.json`, not silently changed here.
