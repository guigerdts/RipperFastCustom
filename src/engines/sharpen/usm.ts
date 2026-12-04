/** Unsharp-mask detail in linear light. No clamping happens here. */
import { isFiniteNumber } from '../_shared/numeric/guards';

export interface UsmOptions {
  readonly amount: number;
  readonly threshold: number;
  readonly noiseProtection: boolean;
}

/** Noise gate: 0 below threshold, soft ramp to `2 * threshold`, 1 above. */
export function noiseGate(detail: number, threshold: number, noiseProtection: boolean): number {
  if (!isFiniteNumber(detail) || !isFiniteNumber(threshold) || threshold < 0) {
    throw new RangeError('Noise gate needs a finite detail and a non-negative threshold.');
  }
  const magnitude = Math.abs(detail);
  if (magnitude < threshold) return 0;
  if (!noiseProtection || threshold === 0 || magnitude >= threshold * 2) return 1;
  return (magnitude - threshold) / threshold;
}

/** `original + amount * detail * gate`, with detail = original - blurred. */
export function unsharpMask(original: number, blurred: number, options: UsmOptions): number {
  if (!isFiniteNumber(original) || !isFiniteNumber(blurred)) {
    throw new RangeError('Unsharp mask needs finite linear samples.');
  }
  if (!isFiniteNumber(options.amount) || options.amount < 0) {
    throw new RangeError('Unsharp amount must be finite and non-negative.');
  }
  const detail = original - blurred;
  const gate = noiseGate(detail, options.threshold, options.noiseProtection);
  return original + options.amount * detail * gate;
}
