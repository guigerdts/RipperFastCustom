/**
 * Tone adjustment and grading curves.
 *
 * These are image-grading operations applied after colour. They are distinct
 * from preparation curves (before colour) and from ink TRC (after separation).
 * Pure, deterministic and host-free; invalid input throws instead of clamping.
 */
import { isFiniteNumber } from '../_shared/numeric/guards';

export interface ToneParams {
  readonly lift: number;
  readonly gamma: number;
  readonly gain: number;
}

export interface GradingCurvePoint {
  readonly x: number;
  readonly y: number;
}

/** Fixed order: lift → gamma → gain. */
export function applyTone(value: number, tone: ToneParams): number {
  if (!isFiniteNumber(value) || value < 0 || value > 1) {
    throw new RangeError('Tone input must be a finite number in [0,1].');
  }
  if (!isFiniteNumber(tone.lift) || tone.lift < 0 || tone.lift > 1) {
    throw new RangeError('Tone lift must be finite in [0,1].');
  }
  if (!isFiniteNumber(tone.gamma) || tone.gamma <= 0) {
    throw new RangeError('Tone gamma must be finite and positive.');
  }
  if (!isFiniteNumber(tone.gain) || tone.gain < 0) {
    throw new RangeError('Tone gain must be finite and non-negative.');
  }
  const lifted = value + tone.lift * (1 - value);
  return Math.pow(lifted, tone.gamma) * tone.gain;
}

/** Evaluates a monotone piecewise-linear grading curve. */
export function applyGradingCurve(value: number, points: readonly GradingCurvePoint[]): number {
  if (!isFiniteNumber(value)) throw new RangeError('Grading curve input must be finite.');
  if (!Array.isArray(points) || points.length < 2) {
    throw new RangeError('A grading curve needs at least two points.');
  }
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    if (
      point === undefined ||
      !isFiniteNumber(point.x) ||
      !isFiniteNumber(point.y) ||
      point.x < 0 ||
      point.x > 1 ||
      point.y < 0 ||
      point.y > 1
    ) {
      throw new RangeError('Grading curve points must be finite in [0,1].');
    }
    if (index > 0) {
      const previous = points[index - 1];
      if (previous !== undefined && (point.x <= previous.x || point.y < previous.y)) {
        throw new RangeError(
          'Grading curve must be monotone: x increases and y does not decrease.',
        );
      }
    }
  }
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) throw new RangeError('Grading curve is empty.');
  const clamped = value < 0 ? 0 : value > 1 ? 1 : value;
  if (clamped <= first.x) return first.y;
  if (clamped >= last.x) return last.y;
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (a === undefined || b === undefined) continue;
    if (clamped >= a.x && clamped <= b.x) {
      const span = b.x - a.x;
      const t = span > 0 ? (clamped - a.x) / span : 0;
      return a.y + (b.y - a.y) * t;
    }
  }
  return last.y;
}
