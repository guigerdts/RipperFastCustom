/**
 * Public seam of the color engine.
 *
 * Consumers import from this barrel only. The engine is pure: no host, DOM,
 * I/O, clock or randomness, and no dependency on the halftone engine.
 */

export * from './contracts';
export { convertColor, validateColorValue } from './conversion';
export { computeInkCoverage } from './coverage';
export { evaluateInkLimits } from './limits';
export { computeTrapOffset } from './trapping';
