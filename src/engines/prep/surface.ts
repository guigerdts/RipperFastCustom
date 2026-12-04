/** Internal surface helpers. All creation goes through the shared validator. */
import {
  createRasterSurface,
  type RasterSurface,
  type SampleFormat,
} from '../_shared/raster/surface';

function bufferFor(format: SampleFormat, length: number): Uint8Array | Uint16Array | Float32Array {
  if (format === 'u8') return new Uint8Array(length);
  if (format === 'u16') return new Uint16Array(length);
  return new Float32Array(length);
}

/** Creates a NEW validated surface with the same geometry/format and optional channel count. */
export function createLike(source: RasterSurface, channels = source.channels): RasterSurface {
  const length = source.width * source.height * channels;
  const created = createRasterSurface({
    width: source.width,
    height: source.height,
    channels,
    format: source.format,
    layout: source.layout,
    data: bufferFor(source.format, length),
  });
  if (!created.ok) throw new Error(created.issues[0]?.message ?? 'invalid surface');
  return created.surface;
}

/** Validates that a value is a canonical surface. */
export function asSurface(value: unknown): RasterSurface | null {
  const created = createRasterSurface(value);
  return created.ok ? created.surface : null;
}
