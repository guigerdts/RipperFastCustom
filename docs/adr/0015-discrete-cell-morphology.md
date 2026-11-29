# Morphology v1 is discrete cell morphology over coverage planes

The morphology engine sits under separation cleanup for serigraphy and DTF: choke and
expansion are modelled in the domain (`GLOSSARY.md`), and the graphics engine is planned on
top of it. The domain also states two constraints that decide the representation:
`docs/DOMAIN-MODEL.md` I9 forbids silent geometry rounding and implicit unit conversion, and
I7 keeps a DTF white mask as an ink channel with data kind `mask`, not as colour. A continuous
geometry engine would need path offsetting, joins and a unit system the repository does not
model; a "pixel" engine would need a raster pipeline the graphics engine has not defined.

**Decision.**

1. v1 operates on `CoveragePlane`: `width`, `height` and a row-major `Uint8Array` of integer
   coverage samples in `[0, 255]`. This is discrete cell morphology, exact at cell resolution.
   It is not continuous geometry and not image processing.
2. The plane shape mirrors `MaskSource` in the halftone separation contract. A mask channel can
   therefore be routed through the engine without a schema change, and a future graphics engine
   can allocate the same buffer shape. The engine imports neither the colour nor the halftone
   engine.
3. A structuring element is an explicit, non-empty set of integer offsets with its origin at
   `(0, 0)`, canonicalised by deduplication and sorting. Adjacency is defined by the kernel,
   never assumed. Square, cross and disk factories cover the useful neighbourhoods; a custom
   constructor covers the rest.
4. Operations are `min`/`max` lattice filters: erosion, dilation, the morphological gradient as
   outline, and dilation by a discrete disk as stroke expansion. No floating-point arithmetic
   appears in a result and no value is clamped.
5. The outline requires a kernel containing the origin. Without it the two passes index
   different neighbours and the difference can be negative, which would wrap in the unsigned
   buffer; such a kernel is rejected rather than silently clamped.
6. The canvas boundary is an explicit policy: `'empty'` (0 coverage, the default) or `'full'`
   (255). The output always keeps the input dimensions. Out-of-canvas behaviour is never
   implicit.
7. All distances are integer cells. The engine performs no DPI, millimetre, point or pixel
   conversion (I9). A caller that needs a physical expansion converts before calling and records
   that conversion outside the engine.
8. Open, close, thinning and skeletonisation are not claimed. They need either a composition
   the caller can already express or an algorithm family and tie-breaking rule v1 does not
   specify.

**Why.** Each choice keeps a claim proportional to its evidence. Integer lattice operations are
exactly reproducible and testable without a document, a display or a raster pipeline. Mirroring
`MaskSource` avoids inventing a second mask representation. Refusing unit conversion preserves
the domain invariant instead of burying an assumption in a helper. Rejecting an origin-less
kernel is more honest than clamping a difference that is not a gradient.

**Consequences.**

- The engine can be wired to a mask channel today, but the graphics engine still has to
  allocate and paint the plane; no document path exists yet.
- A caller needing continuous or sub-cell geometry must flatten and quantise it first, and owns
  that error budget.
- The kernel radius bound (`MAX_KERNEL_RADIUS = 256` cells) is a resource guard; a larger
  physical reach must be expressed by downsampling the plane, not by raising the bound.
- Tests pin exact cell fixtures and algebraic properties (duality with reflected kernels,
  extensivity, monotonicity, composition into the summed kernel), not print appearance.
