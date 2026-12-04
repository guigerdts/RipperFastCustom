# Image Sharpening Engine

Halo-controlled unsharp masking for the canonical pipeline. It is image
sharpening, **not** deconvolution, ink screening or trapping. Pure,
deterministic and host-free.

## Configuration

`SharpenParams` is fixed-shape; nothing is inferred or defaulted:

- `sourceSpace` / `targetSpace`: `srgb` or `rgb-linear`.
- `amount` ≥ 0. `amount: 0` is a byte-identical no-op.
- `radiusPx` in **pixels**, `> 0` and `≤ 32`. Gaussian `sigma = radiusPx / 2`,
  window radius `ceil(radiusPx)`. There is no physical-unit conversion without dpi.
- `threshold` in `[0,1]`: minimum absolute linear detail before sharpening.
- `edgeProtection` in `[0,1]`: attenuates sharpening on strong luminance gradients.
- `haloLimit` in `[0,1]`: allowed overshoot beyond the local linear min/max.
- `noiseProtection`: softens detail near the threshold instead of a hard cut.

Fixed order: decode to linear light → separable Gaussian blur → USM detail →
noise/edge masks → halo clamp → encode. Alpha is copied verbatim and never
premultiplied. The halo window is bounded to the representable destination
domain: an f32 `rgb-linear` destination preserves extended values, every other
destination is bounded to `[0,1]`. Clipping is therefore controlled by the
declared domain, never applied silently inside an unrelated conversion.

## Capabilities and limitations

Implemented: unsharp mask, separable Gaussian blur, noise gate, luminance
edge mask, halo clamp, u8/u16/f32, resource limits, cancellation, diagnostics.

Not implemented in v0.12.0 and not claimed functional: High Pass sharpening
(absent from the specification), dpi-scaled output sharpening, deconvolution,
and ink-side trapping.
