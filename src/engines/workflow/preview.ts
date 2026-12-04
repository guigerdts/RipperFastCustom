/** Previews and comparisons derived only from real workflow results. */
import { asRecord, clamp01 } from '../_shared/numeric/guards';
import { createRasterSurface, readNormalized, type RasterSurface } from '../_shared/raster/surface';
import type { OutputValue } from './contracts';

export interface ChannelCoveragePreview {
  readonly channelId: string;
  readonly role: string;
  /** Continuous coverage before screening, in [0,255]. */
  readonly before: Uint8Array;
  /** Binary raster after screening, values 0 or 1. */
  readonly after: Uint8Array;
  readonly beforeMean: number;
  readonly afterMean: number;
  readonly delta: number;
}

export interface PreviewBundle {
  /** Normalised source channels before any ink separation. */
  readonly source: readonly { readonly channel: number; readonly data: Uint8Array }[];
  readonly channels: readonly ChannelCoveragePreview[];
  /** Explicit separation coverage planes, one per ink. */
  readonly masks: readonly { readonly channelId: string; readonly data: Uint8Array }[];
  readonly screeningRasters: readonly { readonly channelId: string; readonly data: Uint8Array }[];
  readonly snapshotHash: string;
}

function mean(values: Uint8Array, maximum: number): number {
  if (values.length === 0) return 0;
  let total = 0;
  for (const value of values) total += value / maximum;
  return total / values.length;
}

function toU8(data: Uint8Array | Uint16Array | Float32Array): Uint8Array {
  const output = new Uint8Array(data.length);
  for (let index = 0; index < data.length; index += 1) {
    const value = data[index] ?? 0;
    const normalised =
      data instanceof Uint16Array
        ? value / 65535
        : data instanceof Float32Array
          ? clamp01(value)
          : clamp01(value / 255);
    output[index] = Math.floor(normalised * 255 + 0.5);
  }
  return output;
}

/** Builds a before/after preview from separation planes and screening rasters. */
export function buildPreview(
  input: unknown,
  separation: unknown,
  output: OutputValue,
): PreviewBundle {
  const created = createRasterSurface(input);
  const source: { channel: number; data: Uint8Array }[] = [];
  if (created.ok) {
    const surface: RasterSurface = created.surface;
    for (let channel = 0; channel < Math.min(surface.channels, 4); channel += 1) {
      const data = new Uint8Array(surface.width * surface.height);
      let index = 0;
      for (let y = 0; y < surface.height; y += 1) {
        for (let x = 0; x < surface.width; x += 1) {
          data[index] = Math.floor(clamp01(readNormalized(surface, x, y, channel)) * 255 + 0.5);
          index += 1;
        }
      }
      source.push({ channel, data });
    }
  }

  const record = asRecord(separation);
  const rawPlanes = record?.planes;
  const planes = Array.isArray(rawPlanes)
    ? rawPlanes.map(asRecord).filter((item) => item !== undefined)
    : [];
  const rasters = output.result.rasters;

  const channels: ChannelCoveragePreview[] = [];
  const masks: { channelId: string; data: Uint8Array }[] = [];
  for (const raster of rasters) {
    const plane = planes.find((item) => item.id === raster.channelId);
    const data =
      plane !== undefined && ArrayBuffer.isView(plane.data)
        ? toU8(plane.data as Uint8Array | Uint16Array | Float32Array)
        : new Uint8Array(raster.data.length);
    const beforeMean = mean(data, 255);
    const afterMean = mean(raster.data, 1);
    masks.push({ channelId: raster.channelId, data: new Uint8Array(data) });
    channels.push({
      channelId: raster.channelId,
      role: raster.role,
      before: data,
      after: new Uint8Array(raster.data),
      beforeMean,
      afterMean,
      delta: afterMean - beforeMean,
    });
  }

  return {
    source,
    channels,
    masks,
    screeningRasters: rasters.map((raster) => ({
      channelId: raster.channelId,
      data: new Uint8Array(raster.data),
    })),
    snapshotHash: output.snapshot.hash,
  };
}
