import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { intakeStage, preparationStage } from '../../../src/engines/prep/stages';

function surface(values: readonly number[]): RasterSurface {
  const created = createRasterSurface({
    width: 1,
    height: 1,
    channels: 3,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array(values),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const ctx = {
  cancelled: () => false,
  progress: () => undefined,
  limits: { maxPixels: 100, maxMemoryBytes: 1000 },
  trace: () => undefined,
};

describe('preparation pipeline stages', () => {
  it('declares canonical ids and prerequisites', () => {
    expect(intakeStage.id).toBe('intake');
    expect(intakeStage.requires).toEqual([]);
    expect(preparationStage.id).toBe('preparation');
    expect(preparationStage.requires).toEqual(['intake']);
  });

  it('intake validates and passes a surface through without mutation', () => {
    const input = surface([64, 128, 192]);
    const validated = intakeStage.validate({});
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const outcome = intakeStage.run(input, validated.value, ctx);
    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(outcome.value).toBe(input);
    expect(Array.from(input.data as Uint8Array)).toEqual([64, 128, 192]);
  });

  it('preparation applies levels and validates its output', () => {
    const input = surface([64, 128, 192]);
    const params = {
      levels: { inputBlack: 0, inputWhite: 1, gamma: 2, outputBlack: 0, outputWhite: 1 },
    };
    const validated = preparationStage.validate(params);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const estimate = preparationStage.estimate(validated.value, input);
    expect(estimate.pixels).toBe(1);
    expect(estimate.bytes).toBe(3);

    const outcome = preparationStage.run(input, validated.value, ctx);
    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(Array.from((outcome.value as RasterSurface).data as Uint8Array)).toEqual([
      128, 181, 221,
    ]);

    const outputCheck = preparationStage.validateOutput(outcome.value);
    expect(outputCheck.ok).toBe(true);
  });

  it('reports invalid operation params with operation context', () => {
    const validated = preparationStage.validate({
      levels: { inputBlack: 0.8, inputWhite: 0.2, gamma: 1, outputBlack: 0, outputWhite: 1 },
    });
    expect(validated.ok).toBe(false);
    if (validated.ok) return;
    expect(validated.issues[0]?.context.details).toMatchObject({ operation: 'levels' });
  });
});
