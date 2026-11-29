/**
 * Morphology contract.
 *
 * v1 is discrete cell morphology over one coverage plane. It is not continuous
 * geometry and not image processing: there is no polygon offsetting, no
 * sub-cell accuracy claim, no anti-aliasing and no colour sampling. Each cell
 * holds one integer coverage sample, and every result is exact at cell
 * resolution.
 *
 * The plane shape mirrors `MaskSource` in the halftone separation contract —
 * `width`, `height` and a row-major `Uint8Array` in `[0, 255]` — so a mask
 * channel can be routed through this engine without a schema change, and a
 * future graphics engine can allocate the same buffer shape. Coverage `0` means
 * no ink; `255` means full coverage. Intermediate values are valid and are
 * treated by the lattice operations, never binarised.
 *
 * A structuring element is an explicit set of integer offsets whose origin is
 * `(0, 0)`. Both operations read the same offset set: erosion requires every
 * offset to land on coverage, dilation translates the plane by each offset. For
 * an asymmetric element the dilation uses the reflected offsets, which is the
 * set-theoretic definition and makes the erosion/dilation duality hold with a
 * reflected kernel.
 */

import type { Issue } from './issue';

/** A rectangular plane of row-major coverage samples in `[0, 255]`. */
export interface CoveragePlane {
  readonly width: number;
  readonly height: number;
  /** `width * height` samples, row-major, one integer per cell. */
  readonly data: Uint8Array;
}

/** One offset of a structuring element, in cells, relative to the origin. */
export interface KernelOffset {
  readonly dx: number;
  readonly dy: number;
}

/**
 * A structuring element: a non-empty set of integer cell offsets with its
 * origin at `(0, 0)`. Offsets are canonicalised (deduplicated, sorted by `dy`
 * then `dx`) so kernel identity is reproducible.
 */
export interface StructuringElement {
  readonly offsets: readonly KernelOffset[];
}

/**
 * How samples outside the canvas are treated.
 *
 * - `empty`: outside coverage is 0, so erosion shrinks border features and
 *   dilation cannot grow past the canvas. This is the default and matches a
 *   job canvas with no ink beyond its edge.
 * - `full`: outside coverage is 255, so erosion keeps border features and
 *   dilation fills to the edge. Use it only when the caller models the mask as
 *   cropped from a larger ink field.
 */
export const BOUNDARY_POLICIES = ['empty', 'full'] as const;

export type BoundaryPolicy = (typeof BOUNDARY_POLICIES)[number];

export interface MorphologyOptions {
  /** Defaults to `'empty'` when omitted. */
  readonly outside?: BoundaryPolicy;
}

export const MORPHOLOGY_OPERATIONS = ['erode', 'dilate', 'outline', 'expand-stroke'] as const;

export type MorphologyOperation = (typeof MORPHOLOGY_OPERATIONS)[number];

/**
 * A computed operation owns a full plane and names the operation that produced
 * it; a rejected operation owns diagnostics only, so no partial plane escapes.
 */
export type MorphologyResult =
  | {
      readonly status: 'computed';
      readonly operation: MorphologyOperation;
      readonly mask: CoveragePlane;
      readonly issues: readonly Issue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly Issue[] };
