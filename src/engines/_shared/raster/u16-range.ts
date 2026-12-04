/**
 * The single 16-bit range policy for the future UXP adapter.
 *
 * UXP's `fullRange` defaults to `false`, which addresses the reduced
 * `[0..32768]` range. The canonical u16 format is always full `[0..65535]`.
 * Every 16-bit read (`imageData.getData`) and every 16-bit write buffer
 * (`imaging.createImageDataFromBuffer`) must therefore forward these options
 * explicitly. This module is pure: the host calls themselves belong to the
 * Photoshop adapter increment and do not exist yet.
 */
export const U16_FULL_RANGE_MAX = 65535;
export const U16_REDUCED_MAX = 32768;

export interface FullRange16Options {
  readonly fullRange: true;
}

/** Returns a fresh option object for one host call. */
export function fullRange16Options(): FullRange16Options {
  return { fullRange: true };
}

/** Fails closed unless a 16-bit host call explicitly requested the full range. */
export function isFullRange16(
  options: { readonly fullRange?: boolean } | null | undefined,
): options is FullRange16Options {
  return options?.fullRange === true;
}
