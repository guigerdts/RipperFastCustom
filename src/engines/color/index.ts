/**
 * Public seam of the color engine.
 *
 * Consumers import from this barrel only. The engine is pure: no host, DOM,
 * I/O, clock or randomness, and no dependency on the halftone engine.
 */

export * from './contracts';
export * from './spaces/constants';
export { srgbDecode, srgbEncode } from './spaces/srgb';
export {
  RGB_XYZ_ROUND_TRIP_TOLERANCE,
  rgbToXyz,
  xyzToRgb,
  type RgbToXyzResult,
  type XyzToRgbResult,
} from './spaces/xyz';
export { labToXyz, xyzToLab, type LabConversionResult, type LabToXyzResult } from './spaces/lab';
export {
  LCH_ACHROMATIC_THRESHOLD,
  labToLch,
  lchToLab,
  normalizeHue,
  type LchConversionResult,
  type LchToLabResult,
} from './spaces/lch';
export {
  RGB_HSB_ROUND_TRIP_TOLERANCE,
  hsbToRgb,
  lchToHsb,
  rgbToHsb,
  type HsbToRgbResult,
  type LchToHsbResult,
  type RgbToHsbResult,
} from './spaces/hsb';
export { deltaE76, type DeltaEResult } from './spaces/difference';
export { toMonochrome, type MonoResult, type MonoWeights } from './operations/mono';
export {
  balanceColor,
  type BalanceParams,
  type BalanceResult,
  type GreyWorldBalance,
  type ManualBalance,
  type WhitePointBalance,
} from './operations/balance';
export {
  materializeColorToSurface,
  readColorFromSurface,
  type SurfaceAdapterIssue,
  type SurfaceColorSpace,
  type SurfaceMaterializationResult,
  type SurfaceReadResult,
  type SurfaceTarget,
} from './adapters/surface';
export * from './stages';
export { convertColor, validateColorValue } from './conversion';
export { computeInkCoverage } from './coverage';
export { evaluateInkLimits } from './limits';
export { computeTrapOffset } from './trapping';
