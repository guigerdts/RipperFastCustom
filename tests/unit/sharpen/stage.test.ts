import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { runPipeline } from '../../../src/engines/pipeline/orchestrator';
import type { PipelineStage } from '../../../src/engines/pipeline/contracts/stage';
import { intakeStage, preparationStage } from '../../../src/engines/prep/stages';
import { colorStage } from '../../../src/engines/color/stages';
import { gradingStage } from '../../../src/engines/grading/stages';
import { sharpeningStage } from '../../../src/engines/sharpen/stages';

function surface(): RasterSurface {
  const created = createRasterSurface({
    width: 3,
    height: 1,
    channels: 3,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array([0, 0, 0, 128, 128, 128, 255, 255, 255]),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const sharpenParams = {
  sourceSpace: 'srgb' as const,
  targetSpace: 'srgb' as const,
  amount: 1,
  radiusPx: 1.2,
  threshold: 0,
  edgeProtection: 0,
  haloLimit: 1,
  noiseProtection: false,
};

const ctx = {
  cancelled: () => false,
  progress: () => undefined,
  limits: { maxPixels: 1000, maxMemoryBytes: 1_000_000 },
  trace: () => undefined,
};

describe('sharpening pipeline stage', () => {
  it('declares its canonical id and prerequisite', () => {
    expect(sharpeningStage.id).toBe('sharpening');
    expect(sharpeningStage.version).toBe(1);
    expect(sharpeningStage.requires).toEqual(['grading']);
  });

  it('validates, estimates, runs and cancels', () => {
    const validated = sharpeningStage.validate(sharpenParams);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    const estimate = sharpeningStage.estimate(validated.value, surface());
    expect(estimate.pixels).toBe(3);
    expect(estimate.bytes).toBe(9);

    const outcome = sharpeningStage.run(surface(), validated.value, ctx);
    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(sharpeningStage.validateOutput(outcome.value).ok).toBe(true);
    expect(Array.from((outcome.value as RasterSurface).data as Uint8Array)[3]).toBeLessThan(128);

    const cancelled = sharpeningStage.run(surface(), validated.value, {
      ...ctx,
      cancelled: () => true,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled).not.toHaveProperty('value');
  });

  it('maps invalid configuration issues with stage and operation context', () => {
    const validated = sharpeningStage.validate({ ...sharpenParams, radiusPx: 0 });
    expect(validated.ok).toBe(false);
    if (validated.ok) return;
    expect(validated.issues[0]?.context.stage).toBe('sharpening');
    expect(validated.issues[0]?.context.details).toMatchObject({ operation: 'radius' });
  });

  it('runs grading -> sharpening in the canonical pipeline order', () => {
    const pass = (id: PipelineStage['id']): PipelineStage => ({
      id,
      version: 1,
      requires: [],
      validate: () => ({ ok: true, value: {} }),
      estimate: () => ({ pixels: 3, bytes: 9 }),
      run: (input) => ({ status: 'accepted', value: input, issues: [] }),
      validateOutput: (value) => ({ ok: true, value }),
    });
    const stages = {
      intake: intakeStage,
      preparation: preparationStage,
      color: colorStage,
      grading: gradingStage,
      sharpening: sharpeningStage,
      separation: pass('separation'),
      screening: pass('screening'),
      output: pass('output'),
    };
    const input = surface();
    const before = Array.from(input.data as Uint8Array);
    const request = {
      input,
      stages: {
        intake: {},
        preparation: {},
        color: {
          sourceSpace: 'srgb',
          targetSpace: 'srgb',
          conversion: null,
          mono: null,
          balance: null,
          gamut: { mode: 'reject' },
        },
        grading: {
          sourceSpace: 'srgb',
          targetSpace: 'srgb',
          tone: null,
          curves: null,
          gradient: null,
        },
        sharpening: sharpenParams,
        separation: {},
        screening: {},
        output: {},
      },
      context: ctx,
    };

    const result = runPipeline(request, stages);

    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect(result.stages.map((record) => record.stage)).toEqual([
      'intake',
      'preparation',
      'color',
      'grading',
      'sharpening',
      'separation',
      'screening',
      'output',
    ]);
    expect(Array.from((result.value as RasterSurface).data as Uint8Array)[3]).toBeLessThan(128);
    expect(Array.from(input.data as Uint8Array)).toEqual(before);
  });
});
