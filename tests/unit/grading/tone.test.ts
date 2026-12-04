import { describe, expect, it } from 'vitest';
import { applyGradingCurve, applyTone } from '../../../src/engines/grading/tone';

describe('grading tone and curves', () => {
  it('applies identity tone parameters exactly', () => {
    expect(applyTone(0.5, { lift: 0, gamma: 1, gain: 1 })).toBe(0.5);
  });

  it('applies gamma after lift and before gain', () => {
    expect(applyTone(0.5, { lift: 0, gamma: 2, gain: 1 })).toBe(0.25);
    expect(applyTone(0.5, { lift: 0.2, gamma: 1, gain: 1 })).toBeCloseTo(0.6, 12);
    expect(applyTone(0.5, { lift: 0, gamma: 1, gain: 2 })).toBe(1);
  });

  it('rejects invalid tone parameters', () => {
    expect(() => applyTone(0.5, { lift: -0.1, gamma: 1, gain: 1 })).toThrow(/lift/);
    expect(() => applyTone(0.5, { lift: 0, gamma: 0, gain: 1 })).toThrow(/gamma/);
    expect(() => applyTone(0.5, { lift: 0, gamma: 1, gain: -1 })).toThrow(/gain/);
  });

  it('evaluates monotone grading curves without overshoot', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 0.5, y: 1 },
      { x: 1, y: 1 },
    ];

    expect(applyGradingCurve(0.25, points)).toBeCloseTo(0.5, 12);
    expect(applyGradingCurve(0.75, points)).toBeCloseTo(1, 12);
  });

  it('rejects non-monotone grading curves', () => {
    expect(() =>
      applyGradingCurve(0.5, [
        { x: 0, y: 0 },
        { x: 0.5, y: 1 },
        { x: 1, y: 0.5 },
      ]),
    ).toThrow(/monotone/);
  });
});
