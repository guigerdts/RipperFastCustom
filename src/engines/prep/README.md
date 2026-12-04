# Image Preparation engine

Pure, host-free preparation operations over the canonical `RasterSurface`, plus
`intake` and `preparation` adapters for the I3.1 pipeline core. No Photoshop,
no UXP, no profile persistence, no semantic segmentation.

## Integrated operations

| Operation                                     | Implementation    | Notes                                      |
| --------------------------------------------- | ----------------- | ------------------------------------------ |
| Input black/white point, gamma, output levels | `levels.ts`       | device-space per channel; alpha copied     |
| Shadow preparation / highlight protection     | `levels.ts`       | optional `shadowLift` / `highlightRolloff` |
| Curves                                        | `curves.ts`       | monotone piecewise-linear; no overshoot    |
| Colour-range selection                        | `selection.ts`    | Lab or HSB distance, reuses Colour Science |
| Tolerance                                     | `selection.ts`    | explicit non-negative distance threshold   |
| Background removal                            | `selection.ts`    | selection → mask → morphology → alpha      |
| Alpha cleanup                                 | `alpha.ts`        | threshold + defringe by existing erosion   |
| Masks and edge cleanup                        | morphology engine | reused, never reimplemented                |

`tonalRange` is declared in the preset schema but **not implemented** in I3.2;
a non-null value is rejected rather than simulated.

## Invariants

- Deterministic iteration in fixed channel/row order.
- Input surfaces are never mutated; every operation returns a NEW validated surface.
- Alpha is copied unless alpha cleanup or background removal explicitly changes it.
- All surface creation goes through `_shared/raster.createRasterSurface`.
- Diagnostics use the shared carrier primitives with a prep-owned registry and
  `context.operation`; pipeline stages map them to stage-scoped pipeline issues.

## Non-goals

No ICC, no Photoshop integration, no halftone TRC reuse for image levels, no
semantic background segmentation, no UI.
