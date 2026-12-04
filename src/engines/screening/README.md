# Screening Engine

Pure adapter from separated ink planes to the existing halftone AM screening
pipeline. No screening algorithm is reimplemented here.

## Configuration

`ScreeningParams` is fixed-shape:

- `profileId`, `profileVersion`, `processKind` identify the caller-resolved
  production profile. Nothing is invented or persisted.
- `dpi` (output) and `ppi` (input) are explicit; no unit is inferred.
- `channels` declares `channelId`, `lpi`, `angle`, `dotShape` and `method: 'am'`
  per ink. Dot shapes are `round`, `elliptical` and `square`.
- `trc` and `limits` are optional pass-throughs of **existing** halftone
  contracts. This adapter never authors a curve or an angle.
- `fm` is rejected with `screening.fm_unsupported`; it is a typed contract only
  in halftone v1 and is never silently downgraded to AM.

## How it reuses halftone

Each separated plane becomes an explicit u8 `MaskSource`. A minimal continuous
tone envelope satisfies the existing input gate and canvas geometry; actual ink
coverage comes exclusively from the masks, never from interpreted RGB. A
caller-derived `channel-preserving` separation declaration supplies the snapshot
identity, with a real hash from halftone's pure canonicaliser. Rasterisation,
cell geometry, tonal chain, canonical snapshot and cancellation are delegated to
`assembleScreeningResult`.

## Capabilities and limitations

Implemented: AM per channel, angles/LPI, dot shapes, multi-channel rasters,
existing TRC/limits pass-through, deterministic canonical snapshots, resource
bounds, cancellation, stage/operation diagnostics and separation→screening
integration.

Pending: FM support, TRC authoring, profile creation/persistence, Photoshop
output. Ink coverage is never equated with RGB and alpha is never a channel.
