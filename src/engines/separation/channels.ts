/** Channel coverage arithmetic and fixed-plane quantisation. */
import { clamp01, quantiseU16 } from '../_shared/numeric/guards';
import type { CmykColor, RgbColor } from '../color/contracts/color';
import type { ChannelSource, PlaneFormat, SeparationParams, WhiteInkParams } from './contracts';

export type PlaneData = Uint8Array | Uint16Array | Float32Array;

/** Coverage of one declared channel at one pixel. No name inference. */
export function channelCoverage(source: ChannelSource, rgb: RgbColor, cmyk: CmykColor): number {
  if (source.kind === 'flat') return clamp01(source.coverage);
  if (source.kind === 'rgb') return clamp01(rgb[source.channel]);
  return clamp01(cmyk[source.ink]);
}

/** White ink is an explicit channel; alpha-derived coverage stays declared. */
export function whiteCoverage(
  params: WhiteInkParams,
  byChannel: Readonly<Record<string, number>>,
  alpha: number,
): number {
  if (params.source === 'coverage') {
    return clamp01(byChannel[params.sourceChannelId ?? ''] ?? 0);
  }
  return alpha <= 0 ? 0 : clamp01(Math.max(params.coverageFloor, alpha));
}

/** Knockout subtracts the underlying process coverage sum, never below zero. */
export function knockoutCoverage(value: number, processSum: number): number {
  return clamp01(Math.max(0, value - processSum));
}

export function quantisePlane(values: Float64Array, format: PlaneFormat): PlaneData {
  if (format === 'f32') return new Float32Array(values);
  if (format === 'u16') {
    const data = new Uint16Array(values.length);
    for (let index = 0; index < values.length; index += 1)
      data[index] = quantiseU16(values[index] ?? 0);
    return data;
  }
  const data = new Uint8Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    data[index] = Math.floor(clamp01(values[index] ?? 0) * 255 + 0.5);
  }
  return data;
}

/** Converts a coverage plane to the u8 shape morphology operates on. */
export function toCoveragePlane(values: Float64Array, width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height);
  for (let index = 0; index < data.length; index += 1) {
    data[index] = Math.floor(clamp01(values[index] ?? 0) * 255 + 0.5);
  }
  return data;
}

export function knockoutTargets(params: SeparationParams): readonly string[] {
  const targets: string[] = [];
  if (params.whiteInk?.enabled === true) targets.push('white');
  if (params.underbase?.enabled === true) targets.push('underbase');
  for (const channel of params.profile.channels) {
    if (channel.kind === 'spot') targets.push(channel.id);
  }
  return targets;
}
