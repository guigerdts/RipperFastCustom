/**
 * Public seam of the morphology engine.
 *
 * Consumers import from this barrel only. The engine is pure: no host, DOM,
 * I/O, clock or randomness, and no dependency on the color or halftone engines.
 */

export * from './contracts';
export {
  createKernel,
  crossKernel,
  diskKernel,
  hasOriginOffset,
  MAX_KERNEL_RADIUS,
  parseKernel,
  squareKernel,
} from './kernels';
export type { ParsedKernel } from './kernels';
export { dilateMask, erodeMask } from './morphology';
export { computeOutline } from './outline';
export { expandStroke } from './stroke';
