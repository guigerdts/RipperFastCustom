import { describe, expect, it } from 'vitest';
import { balanceColor, type BalanceParams } from '../../../../src/engines/color/operations/balance';

const rgb = (r: number, g: number, b: number) => ({ space: 'rgb' as const, r, g, b });
const manual = (
  overrides: Partial<Extract<BalanceParams, { mode: 'manual' }>> = {},
): BalanceParams => ({
  mode: 'manual',
  gain: [1, 1, 1],
  offset: [0, 0, 0],
  gamma: [1, 1, 1],
  temperature: 0,
  tint: 0,
  ...overrides,
});
const codes = (issues: readonly { code: string }[]) => issues.map((issue) => issue.code);

describe('balanceColor', () => {
  it('applies grey-world gain derived from sourceWhite', () => {
    const result = balanceColor(rgb(0.5, 1, 1), {
      mode: 'grey-world',
      sourceWhite: rgb(0.5, 1, 1),
      targetGrey: 0.5,
    });

    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color).toEqual(rgb(0.5, 0.5, 0.5));
  });

  it('rejects a zero sourceWhite channel', () => {
    const result = balanceColor(rgb(0.5, 1, 1), {
      mode: 'grey-world',
      sourceWhite: rgb(0, 1, 1),
      targetGrey: 0.5,
    });

    expect(result.status).toBe('rejected');
  });

  it('applies white-point gain and offset', () => {
    const result = balanceColor(rgb(0.9, 0.9, 0.9), {
      mode: 'white-point',
      sourceBlack: rgb(0.1, 0.1, 0.1),
      sourceWhite: rgb(0.9, 0.9, 0.9),
      targetBlack: rgb(0, 0, 0),
      targetWhite: rgb(1, 1, 1),
    });

    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.r).toBeCloseTo(1, 12);
    expect(result.color.g).toBeCloseTo(1, 12);
    expect(result.color.b).toBeCloseTo(1, 12);
  });

  it('rejects a non-increasing white-point interval', () => {
    const result = balanceColor(rgb(0.5, 0.5, 0.5), {
      mode: 'white-point',
      sourceBlack: rgb(0.9, 0.1, 0.1),
      sourceWhite: rgb(0.8, 0.9, 0.9),
      targetBlack: rgb(0, 0, 0),
      targetWhite: rgb(1, 1, 1),
    });

    expect(result.status).toBe('rejected');
  });

  it('treats manual identity parameters as a no-op', () => {
    const input = rgb(0.3, 0.4, 0.5);
    const result = balanceColor(input, manual());
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color).toEqual(input);
  });

  it('folds temperature and tint into the channel gains', () => {
    const result = balanceColor(rgb(0.5, 0.5, 0.5), manual({ temperature: 0.5, tint: -0.5 }));
    expect(result.status).toBe('converted');
    if (result.status !== 'converted') return;
    expect(result.color.r).toBeCloseTo(0.75, 12);
    expect(result.color.g).toBeCloseTo(0.75, 12);
    expect(result.color.b).toBeCloseTo(0.25, 12);
  });

  it('accepts offset limits and rejects gain and gamma at zero', () => {
    const low = balanceColor(rgb(1, 1, 1), manual({ offset: [-1, -1, -1] }));
    const high = balanceColor(rgb(0, 0, 0), manual({ offset: [1, 1, 1] }));
    expect(low.status).toBe('converted');
    expect(high.status).toBe('converted');

    const zeroGain = balanceColor(rgb(0.5, 0.5, 0.5), manual({ gain: [0, 1, 1] }));
    const zeroGamma = balanceColor(rgb(0.5, 0.5, 0.5), manual({ gamma: [0, 1, 1] }));
    expect(zeroGain.status).toBe('rejected');
    expect(zeroGamma.status).toBe('rejected');
  });

  it('rejects temperature and tint at and beyond their open limits', () => {
    for (const overrides of [
      { temperature: 1 },
      { temperature: -1 },
      { tint: 1 },
      { tint: -1 },
      { temperature: 1.1 },
    ]) {
      const result = balanceColor(rgb(0.5, 0.5, 0.5), manual(overrides));
      expect(result.status).toBe('rejected');
    }
  });

  it('returns out-of-gamut before applying gamma when c1 is negative', () => {
    const result = balanceColor(
      rgb(0, 0.5, 0.5),
      manual({ offset: [-0.5, 0, 0], gamma: [2, 2, 2] }),
    );

    expect(result.status).toBe('out-of-gamut');
    if (result.status !== 'out-of-gamut') return;
    expect(result.extended.space).toBe('rgb-extended');
    expect(result.extended.r).toBe(-0.5);
    expect(result.extended.overflow).toContain('r');
  });

  it('returns out-of-gamut when gamma pushes a channel above one', () => {
    const result = balanceColor(rgb(1, 0, 0), manual({ gain: [2, 1, 1], gamma: [2, 1, 1] }));

    expect(result.status).toBe('out-of-gamut');
    if (result.status !== 'out-of-gamut') return;
    expect(result.extended.space).toBe('rgb-extended');
    expect(result.extended.r).toBe(4);
  });

  it('is a no-op for derived parameters that compute to identity', () => {
    const input = rgb(0.3, 0.4, 0.5);
    const grey = balanceColor(input, {
      mode: 'grey-world',
      sourceWhite: rgb(0.5, 0.5, 0.5),
      targetGrey: 0.5,
    });
    const white = balanceColor(input, {
      mode: 'white-point',
      sourceBlack: rgb(0.1, 0.1, 0.1),
      sourceWhite: rgb(0.9, 0.9, 0.9),
      targetBlack: rgb(0.1, 0.1, 0.1),
      targetWhite: rgb(0.9, 0.9, 0.9),
    });

    expect(grey.status).toBe('converted');
    expect(white.status).toBe('converted');
    if (grey.status !== 'converted' || white.status !== 'converted') return;
    expect(grey.color).toEqual(input);
    expect(white.color).toEqual(input);
  });

  it('rejects non-finite RGB and parameter components', () => {
    const badInput = balanceColor(rgb(Number.NaN, 0, 0), manual());
    const badGain = balanceColor(rgb(0.5, 0.5, 0.5), manual({ gain: [Number.NaN, 1, 1] }));

    expect(badInput.status).toBe('rejected');
    expect(badGain.status).toBe('rejected');
    if (badInput.status !== 'rejected' || badGain.status !== 'rejected') return;
    expect(codes(badInput.issues)).toContain('color.non_finite_channel');
    expect(codes(badGain.issues)).toContain('color.non_finite_channel');
  });
});
