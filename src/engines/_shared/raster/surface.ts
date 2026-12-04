/**
 * The canonical raster surface descriptor (D8).
 *
 * A surface is a validated rectangular buffer whose format and layout are
 * declared, never inferred. Construction rejects on any failed check: it never
 * truncates, pads or reshapes a caller's data.
 *
 * The frozen graphics contract declares the same `{ width, height, data }`
 * coverage shape as `MaskSource`, `CoveragePlane` and `RasterSurface`. That file
 * is protected WIP and is NOT imported or edited here. `asCoverageSurface` below
 * is the one-way structural bridge: a canonical u8/one-channel surface is
 * assignable to that shape without any conversion (R3).
 */
import {
  createSharedIssue,
  toJsonValue,
  type IssueDefinition,
  type SharedIssue,
} from '../diagnostics/issue';
import { asRecord, clamp01, isFiniteNumber, quantiseU16 } from '../numeric/guards';

export const MAX_SURFACE_DIMENSION = 16384;
export const MAX_SURFACE_PIXELS = 33_554_432;

/**
 * Eight channels cover CMYK plus four spot/white inks. The pixel limit is
 * deliberately unchanged; the byte budget adds a separate guard because a
 * pixel count alone does not bound memory once channels and formats vary.
 * 256 MiB is the original 32 MiB pixel budget multiplied by eight channels.
 */
export const MAX_SURFACE_CHANNELS = 8;
export const MAX_SURFACE_BYTES = 268_435_456;

export type SampleFormat = 'u8' | 'u16' | 'f32';
export type SampleLayout = 'chunky' | 'planar';
export type RasterData = Uint8Array | Uint16Array | Float32Array;

export interface RasterSurface {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly format: SampleFormat;
  readonly layout: SampleLayout;
  readonly data: RasterData;
}

export const SURFACE_ISSUE_REGISTRY = {
  'surface.shape': { severity: 'error', scope: 'raster' },
  'surface.dimension': { severity: 'error', scope: 'raster' },
  'surface.area': { severity: 'error', scope: 'raster' },
  'surface.channels': { severity: 'error', scope: 'raster' },
  'surface.format': { severity: 'error', scope: 'raster' },
  'surface.layout': { severity: 'error', scope: 'raster' },
  'surface.length': { severity: 'error', scope: 'raster' },
  'surface.memory': { severity: 'error', scope: 'raster' },
} as const satisfies Record<string, IssueDefinition>;

export type SurfaceIssueCode = keyof typeof SURFACE_ISSUE_REGISTRY;
export type SurfaceIssue = SharedIssue & { readonly code: SurfaceIssueCode };

export type SurfaceResult =
  | { readonly ok: true; readonly surface: RasterSurface }
  | { readonly ok: false; readonly issues: readonly SurfaceIssue[] };

function failure(
  code: SurfaceIssueCode,
  message: string,
  context: { readonly offendingValue?: unknown; readonly expected?: string } = {},
): SurfaceResult {
  return {
    ok: false,
    issues: [
      createSharedIssue(SURFACE_ISSUE_REGISTRY, code, message, {
        offendingValue:
          context.offendingValue === undefined ? undefined : toJsonValue(context.offendingValue),
        expected: context.expected,
        parameter: code.slice('surface.'.length),
      }),
    ],
  };
}

function validDimension(value: unknown): value is number {
  return (
    isFiniteNumber(value) &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= MAX_SURFACE_DIMENSION
  );
}

function bytesPerSample(format: unknown): number | null {
  if (format === 'u8') return 1;
  if (format === 'u16') return 2;
  if (format === 'f32') return 4;
  return null;
}

/**
 * Total bytes a surface needs, computed with safe-integer intermediate steps
 * before any buffer is allocated. Rejects unknown formats and sizes that
 * cannot be represented exactly.
 */
export function requiredSurfaceBytes(
  width: number,
  height: number,
  channels: number,
  format: SampleFormat,
): number {
  const size = bytesPerSample(format);
  if (size === null) throw new Error('requiredSurfaceBytes requires a known sample format');
  const pixels = width * height;
  const samples = pixels * channels;
  const bytes = samples * size;
  if (
    !Number.isSafeInteger(pixels) ||
    !Number.isSafeInteger(samples) ||
    !Number.isSafeInteger(bytes)
  ) {
    throw new Error('requiredSurfaceBytes cannot represent the size as a safe integer');
  }
  return bytes;
}

/** Cross-realm-safe TypedArray kind. A plain object with a `length` is not one. */
function typedArrayKind(value: unknown): SampleFormat | null {
  if (!ArrayBuffer.isView(value)) return null;
  const tag = Object.prototype.toString.call(value);
  if (tag === '[object Uint8Array]') return 'u8';
  if (tag === '[object Uint16Array]') return 'u16';
  if (tag === '[object Float32Array]') return 'f32';
  return null;
}

/** Validates and creates a surface. No conversion and no repair is performed. */
export function createRasterSurface(input: unknown): SurfaceResult {
  const record = asRecord(input);
  if (record === undefined) {
    return failure('surface.shape', 'A raster surface must be a plain object.');
  }

  const { width, height, channels, format, layout, data } = record;

  if (!validDimension(width)) {
    return failure(
      'surface.dimension',
      'Surface width must be a positive safe integer within the dimension limit.',
      { offendingValue: width, expected: `1..${MAX_SURFACE_DIMENSION}` },
    );
  }
  if (!validDimension(height)) {
    return failure(
      'surface.dimension',
      'Surface height must be a positive safe integer within the dimension limit.',
      { offendingValue: height, expected: `1..${MAX_SURFACE_DIMENSION}` },
    );
  }
  if (width * height > MAX_SURFACE_PIXELS) {
    return failure('surface.area', 'Surface area exceeds the accepted pixel limit.', {
      offendingValue: width * height,
      expected: `<= ${MAX_SURFACE_PIXELS}`,
    });
  }
  if (!isFiniteNumber(channels) || !Number.isSafeInteger(channels) || channels < 1) {
    return failure('surface.channels', 'Surface channels must be a positive safe integer.', {
      offendingValue: channels,
      expected: '>= 1',
    });
  }
  if (channels > MAX_SURFACE_CHANNELS) {
    return failure('surface.channels', 'Surface channels exceed the declared cap.', {
      offendingValue: channels,
      expected: `<= ${MAX_SURFACE_CHANNELS}`,
    });
  }
  if (format !== 'u8' && format !== 'u16' && format !== 'f32') {
    return failure('surface.format', 'Surface format must be u8, u16 or f32.', {
      offendingValue: format,
      expected: 'u8 | u16 | f32',
    });
  }
  const requiredBytes = requiredSurfaceBytes(width, height, channels, format);
  if (requiredBytes > MAX_SURFACE_BYTES) {
    return failure('surface.memory', 'Surface exceeds the declared byte budget.', {
      offendingValue: requiredBytes,
      expected: `<= ${MAX_SURFACE_BYTES}`,
    });
  }
  if (layout !== 'chunky' && layout !== 'planar') {
    return failure('surface.layout', 'Surface layout must be chunky or planar.', {
      offendingValue: layout,
      expected: 'chunky | planar',
    });
  }

  const kind = typedArrayKind(data);
  if (kind !== format) {
    return failure('surface.format', 'Buffer type disagrees with the declared format.', {
      offendingValue: Object.prototype.toString.call(data),
      expected: format,
    });
  }
  const typed = data as RasterData;

  const expectedLength = width * height * channels;
  if (typed.length !== expectedLength) {
    return failure('surface.length', 'Buffer length must equal width * height * channels.', {
      offendingValue: typed.length,
      expected: String(expectedLength),
    });
  }

  return {
    ok: true,
    surface: { width, height, channels, format, layout, data: typed },
  };
}

function sampleIndex(surface: RasterSurface, x: number, y: number, channel: number): number {
  if (
    !Number.isSafeInteger(x) ||
    !Number.isSafeInteger(y) ||
    !Number.isSafeInteger(channel) ||
    x < 0 ||
    x >= surface.width ||
    y < 0 ||
    y >= surface.height ||
    channel < 0 ||
    channel >= surface.channels
  ) {
    throw new RangeError('Sample coordinates are outside the surface.');
  }
  return surface.layout === 'chunky'
    ? (y * surface.width + x) * surface.channels + channel
    : channel * surface.width * surface.height + y * surface.width + x;
}

/** Reads one raw code value from a declared layout. */
export function readSample(surface: RasterSurface, x: number, y: number, channel: number): number {
  const value = surface.data[sampleIndex(surface, x, y, channel)];
  if (value === undefined) throw new RangeError('Sample index is outside the buffer.');
  return value;
}

/** Reads one sample normalised to `[0, 1]`; f32 values are returned verbatim. */
export function readNormalized(
  surface: RasterSurface,
  x: number,
  y: number,
  channel: number,
): number {
  const value = readSample(surface, x, y, channel);
  if (surface.format === 'u8') return value / 255;
  if (surface.format === 'u16') return value / 65535;
  return value;
}

/** Writes one normalised sample, clamping and quantising for the declared format. */
export function writeNormalized(
  surface: RasterSurface,
  x: number,
  y: number,
  channel: number,
  normalized: number,
): void {
  const value = clamp01(normalized);
  const code =
    surface.format === 'u8'
      ? Math.floor(value * 255 + 0.5)
      : surface.format === 'u16'
        ? quantiseU16(value)
        : value;
  surface.data[sampleIndex(surface, x, y, channel)] = code;
}

/** Writes a raw sample verbatim. Used only where no conversion is taking place. */
export function writeSample(
  surface: RasterSurface,
  x: number,
  y: number,
  channel: number,
  value: number,
): void {
  surface.data[sampleIndex(surface, x, y, channel)] = value;
}

/**
 * One-way structural bridge to the protected graphics coverage shape.
 * Returns `null` when the canonical surface is not a single-channel u8 plane.
 */
export function asCoverageSurface(
  surface: RasterSurface,
): { readonly width: number; readonly height: number; readonly data: Uint8Array } | null {
  if (surface.format !== 'u8' || surface.channels !== 1) return null;
  return { width: surface.width, height: surface.height, data: surface.data as Uint8Array };
}
