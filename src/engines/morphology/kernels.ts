/**
 * Structuring elements.
 *
 * A structuring element is an explicit, non-empty set of integer cell offsets
 * with its origin at `(0, 0)`. Offsets are canonicalised: duplicates are
 * rejected rather than silently merged, and the surviving offsets are sorted by
 * `dy` then `dx` so a kernel's exported identity is reproducible.
 *
 * Factories are total for valid arguments and throw `RangeError` for invalid
 * ones: a radius is programmer input, not a job input, so a bad radius is a
 * defect in the caller rather than a diagnostic about job data. Operations
 * still validate the `StructuringElement` they receive, because TypeScript does
 * not survive a cast.
 */

import type { KernelOffset, StructuringElement } from './contracts/mask';
import { createIssue, toJsonValue } from './contracts/issue';
import type { Issue } from './contracts/issue';
import { asRecord, isFiniteNumber, isNonNegativeInteger } from './validation';

/**
 * Upper bound on a kernel radius, in cells. It is a resource guard for offset
 * allocation, not a physical limit and not a claim about print resolution.
 */
export const MAX_KERNEL_RADIUS = 256;

export type ParsedKernel =
  | { readonly ok: true; readonly kernel: StructuringElement }
  | { readonly ok: false; readonly issues: readonly Issue[] };

function compareOffsets(a: KernelOffset, b: KernelOffset): number {
  return a.dy === b.dy ? a.dx - b.dx : a.dy - b.dy;
}

function canonicalise(offsets: readonly KernelOffset[]): StructuringElement {
  const sorted = [...offsets]
    .map((offset) => Object.freeze({ dx: offset.dx, dy: offset.dy }))
    .sort(compareOffsets);
  return Object.freeze({ offsets: Object.freeze(sorted) });
}

function invalidOffset(parameter: string, message: string, offendingValue: unknown): Issue {
  return createIssue('kernel.invalid_offsets', message, {
    offendingValue: toJsonValue(offendingValue),
    expected: 'finite integer offsets',
    parameter,
  });
}

/**
 * Validates any value as a structuring element and returns its canonical form.
 * A missing or empty offset set is its own code, since it means "no kernel" and
 * would make every operation undefined.
 */
export function parseKernel(value: unknown): ParsedKernel {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [invalidOffset('kernel', 'A structuring element must be an object.', value)],
    };
  }

  const rawOffsets = record.offsets;
  if (!Array.isArray(rawOffsets)) {
    return {
      ok: false,
      issues: [
        invalidOffset('offsets', 'A structuring element needs an offsets array.', rawOffsets),
      ],
    };
  }
  if (rawOffsets.length === 0) {
    return {
      ok: false,
      issues: [
        createIssue('kernel.empty', 'A structuring element needs at least one offset.', {
          offendingValue: [],
          expected: 'a non-empty set of integer offsets',
          parameter: 'offsets',
        }),
      ],
    };
  }

  const issues: Issue[] = [];
  const offsets: KernelOffset[] = [];
  const seen = new Set<string>();

  for (let index = 0; index < rawOffsets.length; index += 1) {
    const entry = asRecord(rawOffsets[index]);
    if (entry === undefined) {
      issues.push(
        invalidOffset(`offsets[${index}]`, 'A kernel offset must be an object.', rawOffsets[index]),
      );
      continue;
    }

    const { dx, dy } = entry;
    if (!isFiniteNumber(dx) || !Number.isInteger(dx)) {
      issues.push(
        invalidOffset(`offsets[${index}].dx`, 'A kernel dx must be a finite integer.', dx),
      );
      continue;
    }
    if (!isFiniteNumber(dy) || !Number.isInteger(dy)) {
      issues.push(
        invalidOffset(`offsets[${index}].dy`, 'A kernel dy must be a finite integer.', dy),
      );
      continue;
    }

    const key = `${String(dx)},${String(dy)}`;
    if (seen.has(key)) {
      issues.push(
        invalidOffset(`offsets[${index}]`, 'A kernel offset appears more than once.', {
          dx,
          dy,
        }),
      );
      continue;
    }

    seen.add(key);
    offsets.push({ dx, dy });
  }

  if (issues.length > 0) return { ok: false, issues };

  return { ok: true, kernel: canonicalise(offsets) };
}

function requireRadius(radius: number, factory: string): void {
  if (!isNonNegativeInteger(radius) || radius > MAX_KERNEL_RADIUS) {
    throw new RangeError(
      `${factory} radius must be an integer in [0, ${MAX_KERNEL_RADIUS}], received ${String(radius)}`,
    );
  }
}

function build(radius: number, include: (dx: number, dy: number) => boolean): StructuringElement {
  const offsets: KernelOffset[] = [];
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      if (include(dx, dy)) offsets.push({ dx, dy });
    }
  }
  return canonicalise(offsets);
}

/** Every offset within a square: `|dx| <= r` and `|dy| <= r`. */
export function squareKernel(radius: number): StructuringElement {
  requireRadius(radius, 'squareKernel');
  return build(radius, () => true);
}

/** The 4-connected neighbourhood at radius 1: `|dx| + |dy| <= r`. */
export function crossKernel(radius: number): StructuringElement {
  requireRadius(radius, 'crossKernel');
  return build(radius, (dx, dy) => Math.abs(dx) + Math.abs(dy) <= radius);
}

/** Every offset whose squared distance is at most `r * r`. */
export function diskKernel(radius: number): StructuringElement {
  requireRadius(radius, 'diskKernel');
  return build(radius, (dx, dy) => dx * dx + dy * dy <= radius * radius);
}

/**
 * Canonical structuring element from explicit offsets. Throws `RangeError` when
 * the offsets are empty, duplicated or not finite integers.
 */
export function createKernel(offsets: readonly KernelOffset[]): StructuringElement {
  const parsed = parseKernel({ offsets });
  if (!parsed.ok) {
    throw new RangeError(parsed.issues.map((issue) => issue.message).join(' '));
  }
  return parsed.kernel;
}

/**
 * True when `(0, 0)` belongs to the structuring element. The morphological
 * gradient needs it: without the origin the dilation and the erosion index
 * different neighbours, so their difference can be negative and would wrap in
 * an unsigned buffer.
 */
export function hasOriginOffset(kernel: StructuringElement): boolean {
  return kernel.offsets.some(({ dx, dy }) => dx === 0 && dy === 0);
}
