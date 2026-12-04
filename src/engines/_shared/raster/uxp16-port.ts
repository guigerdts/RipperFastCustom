/**
 * Typed UXP port for 16-bit image data.
 *
 * The option types require the literal `true` for `fullRange`, so omitting it
 * or passing `false` is a compile-time error at the adapter seam. The factory
 * forwards those options to an injected host object; `ensureFullRange16`
 * checks values that arrive through an untyped boundary at runtime.
 *
 * This module is pure and host-free. It PROVES TypeScript contracts only.
 * No Photoshop call is executed here and no Photoshop behaviour is verified:
 * PS-V remains zero until a real host run exists.
 */
import { fullRange16Options, isFullRange16, type FullRange16Options } from './u16-range';

export interface Uxp16ReadOptions extends FullRange16Options {
  readonly chunky: boolean;
}

export interface Uxp16CreateOptions extends FullRange16Options {
  readonly width: number;
  readonly height: number;
  readonly components: number;
  readonly colorSpace: string;
  readonly chunky: boolean;
}

/** The real UXP surface, whose options are optional and default to reduced range. */
export interface Uxp16Host {
  readonly getData: (options: {
    readonly chunky?: boolean;
    readonly fullRange?: boolean;
  }) => Promise<Uint16Array>;
  readonly createImageDataFromBuffer: (
    buffer: Uint16Array,
    options: {
      readonly width: number;
      readonly height: number;
      readonly components: number;
      readonly colorSpace: string;
      readonly chunky?: boolean;
      readonly fullRange?: boolean;
    },
  ) => Promise<unknown>;
}

export interface Uxp16Port {
  readonly read16: (options: Uxp16ReadOptions) => Promise<Uint16Array>;
  readonly create16: (buffer: Uint16Array, options: Uxp16CreateOptions) => Promise<unknown>;
}

export function read16Options(chunky: boolean): Uxp16ReadOptions {
  return { ...fullRange16Options(), chunky };
}

export function create16Options(
  width: number,
  height: number,
  components: number,
  colorSpace: string,
  chunky: boolean,
): Uxp16CreateOptions {
  return { ...fullRange16Options(), width, height, components, colorSpace, chunky };
}

/** Fails closed for untyped values crossing the host boundary. */
export function ensureFullRange16<T extends { readonly fullRange?: boolean }>(
  options: T,
): T & FullRange16Options {
  if (!isFullRange16(options)) {
    throw new Error('16-bit image data requires fullRange: true');
  }
  return options as T & FullRange16Options;
}

/** Wraps the host so every 16-bit call carries fullRange:true explicitly. */
export function createUxp16Port(host: Uxp16Host): Uxp16Port {
  return {
    read16: (options) => host.getData({ chunky: options.chunky, fullRange: options.fullRange }),
    create16: (buffer, options) =>
      host.createImageDataFromBuffer(buffer, {
        width: options.width,
        height: options.height,
        components: options.components,
        colorSpace: options.colorSpace,
        chunky: options.chunky,
        fullRange: options.fullRange,
      }),
  };
}
