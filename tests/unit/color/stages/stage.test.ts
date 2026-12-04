import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../../src/engines/_shared/raster/surface';
import { colorStage } from '../../../../src/engines/color/stages';
import type { ColorStageParams } from '../../../../src/engines/color/stages/contracts';

function surface(): RasterSurface {
  const created = createRasterSurface({
    width: 1,
    height: 1,
    channels: 3,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array([100, 150, 200]),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const params: ColorStageParams = {
  sourceSpace: 'srgb',
  targetSpace: 'srgb',
  conversion: null,
  mono: { red: 1, yellow: 1, green: 1, cyan: 1, blue: 1, magenta: 1, constant: 0 },
  balance: null,
  gamut: { mode: 'reject' },
};

const ctx = {
  cancelled: () => false,
  progress: () => undefined,
  limits: { maxPixels: 100, maxMemoryBytes: 1000 },
  trace: () => undefined,
};

describe('color pipeline stage', () => {
  it('declares its canonical id and prerequisite', () => {
    expect(colorStage.id).toBe('color');
    expect(colorStage.version).toBe(1);
    expect(colorStage.requires).toEqual(['intake']);
  });

  it('validates configuration and estimates resources', () => {
    const validated = colorStage.validate(params);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    const estimate = colorStage.estimate(validated.value, surface());
    expect(estimate.pixels).toBe(1);
    expect(estimate.bytes).toBe(3);
  });

  it('runs and produces a validated surface', () => {
    const validated = colorStage.validate(params);
    if (!validated.ok) throw new Error('invalid params');
    const outcome = colorStage.run(surface(), validated.value, ctx);

    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(Array.from((outcome.value as RasterSurface).data as Uint8Array)).toEqual([
      150, 150, 150,
    ]);
    expect(colorStage.validateOutput(outcome.value).ok).toBe(true);
  });

  it('returns cancelled without a value when the token is already true', () => {
    const validated = colorStage.validate(params);
    if (!validated.ok) throw new Error('invalid params');
    const outcome = colorStage.run(surface(), validated.value, {
      ...ctx,
      cancelled: () => true,
    });
    expect(outcome.status).toBe('cancelled');
    expect(outcome).not.toHaveProperty('value');
  });
});
