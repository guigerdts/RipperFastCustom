# Gradient & Tone Grading Engine

Pure grading operations for the canonical pipeline. No colour algorithm is
rebuilt here: gradient Lab interpolation and sRGB transfer functions are
delegated to Colour Science. No ICC, no ΔE2000, no change to the D65 matrices
or approved tolerances.

## Configuration

`GradingParams` is fixed-shape and fully explicit:

- `sourceSpace` / `targetSpace`: `srgb` or `rgb-linear`, never inferred.
- `tone`: `null` or `{ lift, gamma, gain }` with lift in `[0,1]`, gamma positive, gain non-negative.
- `curves`: `null` or a monotone point list (`x` strictly increasing, `y` non-decreasing).
- `gradient`: `null` or `{ stops, interpolation, resolution }` with `srgb`, `linear-rgb` or `lab` interpolation.

Operation order is fixed in code: **tone → curves → gradient**. Grading curves
are distinct from preparation curves (which run before colour) and from ink
TRC (which runs after separation). The stage requires `color` and consumes its
real output.

## Diagnostics and invariants

Every issue carries an `operation` discriminator (`tone`, `curves`, `gradient`,
`grading`) and is mapped to a pipeline issue with `stage: 'grading'` and the
original grading code. The engine is deterministic, validates dimensions,
channels, formats u8/u16/f32, resource limits and non-finite inputs, checks
cancellation at the stage boundary, and never mutates the input surface.
Out-of-gamut Lab interpolation is rejected, never silently clipped.

## Non-goals

Duotone/tritone presets, gradient preset persistence, 3-D LUT, Photoshop
integration and ink TRC all remain out of scope.
