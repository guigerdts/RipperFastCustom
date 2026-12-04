# Colour pipeline stage

Integration of Colour Science v2 with the I3.1 pipeline core. No new colour
algorithm lives here; the stage owns ordering, validation and materialisation
policy only.

## Configuration

`ColorStageParams` is fixed-shape and fully explicit:

- `sourceSpace` / `targetSpace`: `srgb` or `rgb-linear`, never inferred.
- `conversion`: `null` or `{ target }` with `rgb | xyz | lab | lch | hsb`.
- `mono`: `null` or real `MonoWeights` consumed by `toMonochrome`.
- `balance`: `null` or real `BalanceParams` consumed by `balanceColor`.
- `gamut`: mandatory `GamutPolicy` (`reject`, `clip` with `acknowledged:true`, or `preserve-f32`).

Operation order is fixed in code: conversion → mono → balance. The stage
requires `intake`; it consumes preparation output when that stage is present.

## Gamut

- `reject`: an extended result aborts with a stage-scoped issue.
- `clip`: requires `acknowledged:true` and clamps in the carrier domain before
  encoding; no hidden clipping.
- `preserve-f32`: requires an f32 target. `ExtendedLinearRgb` is preserved only
  into `rgb-linear`; `ExtendedRgbColor` only into encoded `srgb`. Raw samples are
  written through `writeSample` and never labelled as the other domain.

## Diagnostics and invariants

Colour issues are mapped into pipeline issues with `details.operation` and the
original colour code. The stage is pure, deterministic, host-free, validates
resource estimates, checks cancellation, and never mutates the input surface.
All pixel access uses the shared raster helpers.

## Non-goals

No ICC, no ΔE2000, no Photoshop, no profile persistence, no second colour engine.
