# Morphology engine

Pure, host-independent discrete morphology for prepress cleanup. The engine answers
four questions and nothing else:

1. Which cells lose coverage when a region shrinks (erosion)?
2. Which cells gain coverage when a region grows (dilation)?
3. Which cells form the boundary band of a region (outline)?
4. Which cells are covered by a stroke of a given radius (stroke expansion)?

## What this engine is, and what it is not

This is **discrete cell morphology**: a lattice min/max filter over one coverage plane.
It is not continuous geometry and it is not image processing.

- There is no polygon offsetting, no path flattening, no joins and no sub-cell accuracy.
  A result is exact at cell resolution, never between cells.
- There is no anti-aliasing, no resampling, no colour sampling and no raster painting.
  The engine consumes and produces integer coverage buffers; it never touches a document.
- There is no unit conversion. Every distance is an integer number of cells
  (`docs/DOMAIN-MODEL.md` I9: no silent geometry rounding, no implicit unit conversion).

A caller that needs millimetres converts to cells before calling and records that
conversion outside this engine.

## Implemented in v1

| Area     | Implemented                                                               |
| -------- | ------------------------------------------------------------------------- |
| Erosion  | `min` over the structuring element; coverage shrinks                      |
| Dilation | `max` over the reflected element; coverage grows                          |
| Outline  | Morphological gradient `dilate − erode` (binary band or coverage range)   |
| Stroke   | Dilation by a discrete disk of integer radius in cells (`r = 0` identity) |
| Kernels  | Square, cross and disk factories plus a canonical custom constructor      |

## Representation

```ts
interface CoveragePlane {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array; // width * height, row-major, one sample per cell
}
```

Coverage is an integer in `[0, 255]`: `0` is no ink, `255` is full coverage.
Intermediate values are valid and are treated by the lattice operations, never
binarised. `0` and `255` are conventions for "empty" and "full", not a claim that
the plane is binary.

The shape deliberately mirrors `MaskSource` in the halftone separation contract
(`width`, `height`, `Uint8Array`), so a mask channel can be routed through this
engine without a new profile field, and a future graphics engine can allocate the
same buffer shape. The engine does not import the halftone or colour engines.

## Structuring element

A `StructuringElement` is an explicit, non-empty set of integer offsets with its
origin at `(0, 0)`. Offsets are canonicalised — duplicates are rejected, not
merged, and the surviving offsets are sorted by `dy` then `dx` — so a kernel's
identity is reproducible.

```ts
squareKernel(1); // 3x3 block, 8-connected at radius 1
crossKernel(1); // 4-connected plus
diskKernel(2); // discrete disk, dx^2 + dy^2 <= 4
createKernel([
  { dx: 0, dy: 0 },
  { dx: 1, dy: 0 },
]); // custom, asymmetric
```

Adjacency is defined by the kernel, never assumed: a square kernel is 8-connected
at radius 1, a cross kernel is 4-connected. `MAX_KERNEL_RADIUS` is `256` cells; it
is a resource guard for offset allocation, not a physical limit and not a claim
about print resolution. Factory calls with an invalid radius throw `RangeError`:
a radius is programmer input, not job input. Operations still validate the kernel
they receive, because a type annotation does not survive a cast.

## Operations

Let `m` be the plane and `B` the structuring element.

```
erosion(x)  = min over b in B of m(x + b)
dilation(x) = max over b in B of m(x - b)
outline(x)  = dilation(x) - erosion(x)
stroke(r)   = dilation by diskKernel(r)
```

The subtraction in the dilation index is the set-theoretic definition, so an
asymmetric element dilates by its reflected offsets. That is what makes the
erosion/dilation duality hold:

```
erode_B(m, outside = 'empty')  ===  255 - dilate_reflect(B)(255 - m, outside = 'full')
```

The outline requires a kernel that contains the origin. With the origin present
the dilation is never below the sample and the erosion never above it, so the
difference is never negative and no clamp is applied. A kernel without the origin
indexes different neighbours in each pass and can make the difference negative;
such a kernel is rejected (`operation.kernel_without_origin`) instead of silently
wrapping in the unsigned buffer.

## Canvas boundary

The output always has the input dimensions. Out-of-canvas samples are explicit:

| `outside`           | Outside value | Effect                                                      |
| ------------------- | ------------- | ----------------------------------------------------------- |
| `'empty'` (default) | `0`           | Erosion shrinks border features; dilation stops at the edge |
| `'full'`            | `255`         | Erosion keeps border features; dilation fills to the edge   |

Use `'full'` only when the caller models the plane as cropped from a larger ink
field. With `'empty'`, a feature touching the canvas edge is treated as ending
there — which is what an outline at the canvas border will show.

## Public seam

Consumers import from the module barrel only:

```ts
import {
  computeOutline,
  createKernel,
  crossKernel,
  dilateMask,
  erodeMask,
  expandStroke,
} from './index';
```

Every entry point returns a discriminated envelope. A rejected operation owns
diagnostics only, so a partially computed plane never escapes:

```ts
const result = erodeMask(plane, crossKernel(1), { outside: 'empty' });
if (result.status === 'computed') {
  // result.mask, result.operation
} else {
  // result.issues
}
```

Validation never coerces and never clamps: dimensions must be positive safe
integers whose product equals `data.length`, the buffer must be a `Uint8Array`,
the kernel must be non-empty with finite integer offsets, the boundary must be a
declared policy, and a stroke radius must be a non-negative integer within the
documented bound. Every failing input is reported together, not one at a time.

## Precision and determinism

Operations are exact and discrete: `Math.min` and `Math.max` over integer samples,
no floating-point arithmetic in any result, no rounding. The same input produces
the same output. An input plane is never mutated; a computed result owns a new
buffer.

## Domain integration

`ProductionProfileDocument` is unchanged: no schema field, no migration. The
engine operates on one coverage plane at a time, so dynamic N-channel documents,
spot inks and `tone`/`mask` data kinds are respected without assuming CMYK. A
mask channel is a `CoveragePlane` candidate; a tone channel must be converted to
coverage by the caller. The colour and halftone contracts and hashes are not
touched.

## Explicitly not in v1

- **Open and close.** They compose erosion and dilation; the composition is
  available through two calls, but no named operation is claimed.
- **Thinning / skeletonisation.** Absent. It needs a different algorithm family
  and a defined tie-breaking rule that v1 does not specify.
- **Grayscale reconstruction, watershed, distance transforms.** Absent.
- **Continuous geometry.** No polygon or path offsetting, no joins, no arc
  reconstruction, no sub-cell coordinates.
- **Unit conversion.** No DPI, millimetre, point or pixel conversion. Radius and
  offsets are cells.
- **Any host, document or raster-painting behaviour.** No Photoshop, UXP, DOM,
  filesystem, network, clock or randomness.

## Tests

`tests/unit/morphology/` covers erosion and dilation (symmetric and asymmetric),
kernel families and their bounds, outline, stroke expansion, empty and invalid
input, extreme values, canvas borders, determinism, input immutability, the
mathematical properties (duality with reflected kernels, extensivity and
anti-extensivity, monotonicity, composition into the summed kernel), the public
barrel, and engine purity.
