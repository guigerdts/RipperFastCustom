# Separation Engine

Pure ink-channel separation for screen printing and DTF, integrated after
`sharpening`. It reuses Color Science, shared raster helpers, Color Science
coverage/limits/trapping and morphology. No engine is rebuilt or duplicated.

## Configuration

`SeparationParams` is fixed-shape and caller-resolved:

- `profile`: an explicit `SeparationProfile` with id, version,
  `useProfileChannels: true` and 1–8 declared ink channels. No profile is
  invented, inferred or persisted; an unresolved profile fails closed (D12).
- Channel sources: `cmyk:c|m|y|k`, `rgb:r|g|b` or `flat:<coverage in [0,1]>`.
  Ink kind (`process` | `spot`) is declared, never guessed from a name.
- `whiteInk`: explicit channel, `coverage` or `alpha-derived`, with a floor.
  White underbase is derived from coverage, never from alpha by default.
- `underbase`: `choke` uses morphological erosion; `none` copies coverage.
- `knockout`: subtracts underlying process coverage from spot/white planes.
- `limits`: caller-declared per-channel maxima and TAC (`totalMax`,
  `totalWarning`), evaluated by the existing Color Science limits engine.
- `trapping`: straight-edge geometry from Color Science plus morphological
  expansion/choke. It is not deconvolution or polygon offsetting.
- `trc`: only `null` is accepted. TRC curves are not persistable in schema v1.
- `planeFormat`: explicit `u8`, `u16` or `f32`. `u16` is canonical for screening.

## Provenance and limitations

RGB→CMYK uses the existing naive device algebra and records
`device-approximation` with `icc: false`. **It is not ICC colorimetry.** ICC
mode, profile parsing, TRC curves, profile persistence/schema v2 and overprint
are pending, never declared functional. Alpha is never a channel and is never
written as a Photoshop spot channel.

Every issue carries `details.operation` and maps to a pipeline issue with
`stage: 'separation'`. Processing is deterministic, pure, cancellation-aware,
bounded by resource limits and never mutates its input.
