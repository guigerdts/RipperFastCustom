/**
 * Gradient definition, normalisation and LUT construction.
 *
 * Pure and host-free. Every colour conversion is delegated to Colour Science;
 * no transfer function, matrix or tolerance is redefined here. Invalid stops
 * throw instead of being silently clipped.
 */
import { isFiniteNumber } from '../_shared/numeric/guards';
import type { LabColor, RgbColor } from '../color/contracts/color';
import { convertColor } from '../color/conversion';
import { srgbDecode, srgbEncode } from '../color/spaces/srgb';

export type GradientInterpolation = 'srgb' | 'linear-rgb' | 'lab';

export interface GradientStop {
  readonly position: number;
  readonly color: RgbColor;
  readonly alpha?: number;
}

export interface GradientDefinition {
  readonly stops: readonly GradientStop[];
  readonly interpolation: GradientInterpolation;
  readonly resolution: number;
}

export interface NormalisedStop {
  readonly position: number;
  readonly color: RgbColor;
  readonly alpha: number;
}

type Triple = readonly [number, number, number];

function parseStop(value: unknown, index: number): NormalisedStop {
  const record = value as {
    readonly position?: unknown;
    readonly color?: unknown;
    readonly alpha?: unknown;
  } | null;
  if (record === null || typeof record !== 'object') {
    throw new RangeError(`Gradient stop ${index} must be an object.`);
  }
  if (!isFiniteNumber(record.position) || record.position < 0 || record.position > 1) {
    throw new RangeError(`Gradient stop ${index} position must be a finite number in [0,1].`);
  }
  const color = record.color as RgbColor | undefined;
  if (
    color === undefined ||
    color === null ||
    typeof color !== 'object' ||
    color.space !== 'rgb' ||
    !isFiniteNumber(color.r) ||
    !isFiniteNumber(color.g) ||
    !isFiniteNumber(color.b) ||
    color.r < 0 ||
    color.r > 1 ||
    color.g < 0 ||
    color.g > 1 ||
    color.b < 0 ||
    color.b > 1
  ) {
    throw new RangeError(`Gradient stop ${index} colour must be a normalised RGB value.`);
  }
  const alpha = record.alpha;
  if (alpha !== undefined && (!isFiniteNumber(alpha) || alpha < 0 || alpha > 1)) {
    throw new RangeError(`Gradient stop ${index} alpha must be a finite number in [0,1].`);
  }
  return {
    position: record.position,
    color: { space: 'rgb', r: color.r, g: color.g, b: color.b },
    alpha: alpha ?? 1,
  };
}

/** Sorts, de-duplicates (last wins) and inserts the implicit endpoints. */
export function normaliseGradient(input: {
  readonly stops: readonly unknown[];
  readonly interpolation: GradientInterpolation;
}): readonly NormalisedStop[] {
  if (!Array.isArray(input.stops) || input.stops.length === 0) {
    throw new RangeError('A gradient needs at least one stop.');
  }
  const parsed = input.stops.map((stop, index) => parseStop(stop, index));
  const sorted = parsed.slice().sort((a, b) => a.position - b.position);
  const unique: NormalisedStop[] = [];
  for (const stop of sorted) {
    const previous = unique[unique.length - 1];
    if (previous !== undefined && previous.position === stop.position) {
      unique[unique.length - 1] = stop;
    } else {
      unique.push(stop);
    }
  }
  const first = unique[0];
  const last = unique[unique.length - 1];
  if (first === undefined || last === undefined) {
    throw new RangeError('A gradient needs at least one stop.');
  }
  const result: NormalisedStop[] = [];
  if (first.position > 0) result.push({ position: 0, color: first.color, alpha: first.alpha });
  result.push(...unique);
  if (last.position < 1) result.push({ position: 1, color: last.color, alpha: last.alpha });
  return result;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function labOf(color: RgbColor): Triple {
  const converted = convertColor({ source: color, target: 'lab' });
  if (converted.status === 'rejected') {
    throw new RangeError(converted.issues[0]?.message ?? 'RGB to Lab conversion failed.');
  }
  if (converted.status === 'out-of-gamut') {
    throw new RangeError('Gradient stop cannot be represented in Lab without clipping.');
  }
  const lab = converted.color as LabColor;
  return [lab.l, lab.a, lab.b];
}

function rgbFromLab(values: Triple): Triple {
  const converted = convertColor({
    source: { space: 'lab', l: values[0], a: values[1], b: values[2] },
    target: 'rgb',
  });
  if (converted.status === 'rejected') {
    throw new RangeError(converted.issues[0]?.message ?? 'Lab to RGB conversion failed.');
  }
  if (converted.status === 'out-of-gamut') {
    throw new RangeError('Interpolated gradient colour is outside sRGB gamut.');
  }
  const rgb = converted.color as RgbColor;
  return [rgb.r, rgb.g, rgb.b];
}

function segmentAt<T extends GradientStop>(
  stops: readonly T[],
  t: number,
): {
  readonly from: T;
  readonly to: T;
  readonly local: number;
} {
  let index = 0;
  for (let i = 0; i < stops.length - 1; i += 1) {
    const stop = stops[i];
    if (stop !== undefined && t >= stop.position) index = i;
    else break;
  }
  const from = stops[index];
  const to = stops[Math.min(index + 1, stops.length - 1)];
  if (from === undefined || to === undefined)
    throw new RangeError('Gradient has no usable segment.');
  const span = to.position - from.position;
  const local = span > 0 ? (t - from.position) / span : 0;
  return { from, to, local: local < 0 ? 0 : local > 1 ? 1 : local };
}

/** Builds a flat RGB LUT of `resolution * 3` normalised components. */
export function buildGradientLut(
  definition: {
    readonly stops: readonly GradientStop[];
    readonly interpolation: GradientInterpolation;
  },
  resolution: number,
): Float32Array {
  if (!Number.isSafeInteger(resolution) || resolution < 2) {
    throw new RangeError('Gradient LUT resolution must be an integer >= 2.');
  }
  // Re-normalise defensively: a direct caller of the LUT builder must not be
  // able to bypass stop validation and smuggle clipped values into the ramp.
  const stops = normaliseGradient({
    stops: definition.stops,
    interpolation: definition.interpolation,
  });
  const labs = definition.interpolation === 'lab' ? stops.map((stop) => labOf(stop.color)) : null;
  const lut = new Float32Array(resolution * 3);
  for (let index = 0; index < resolution; index += 1) {
    const t = index / (resolution - 1);
    const { from, to, local } = segmentAt(stops, t);
    let values: Triple;
    if (labs !== null) {
      const a = labs[stops.indexOf(from)];
      const b = labs[stops.indexOf(to)];
      if (a === undefined || b === undefined)
        throw new RangeError('Gradient Lab cache is incomplete.');
      values = rgbFromLab([
        lerp(a[0], b[0], local),
        lerp(a[1], b[1], local),
        lerp(a[2], b[2], local),
      ]);
    } else if (definition.interpolation === 'linear-rgb') {
      values = [
        srgbEncode(lerp(srgbDecode(from.color.r), srgbDecode(to.color.r), local)),
        srgbEncode(lerp(srgbDecode(from.color.g), srgbDecode(to.color.g), local)),
        srgbEncode(lerp(srgbDecode(from.color.b), srgbDecode(to.color.b), local)),
      ];
    } else {
      values = [
        lerp(from.color.r, to.color.r, local),
        lerp(from.color.g, to.color.g, local),
        lerp(from.color.b, to.color.b, local),
      ];
    }
    lut[index * 3] = values[0] ?? 0;
    lut[index * 3 + 1] = values[1] ?? 0;
    lut[index * 3 + 2] = values[2] ?? 0;
  }
  return lut;
}
