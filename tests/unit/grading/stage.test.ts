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

function surface(): RasterSurface {
  const created = createRasterSurface({
    width: 1,
    height: 1,
    channels: 3,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array([128, 128, 128]),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const gradingParams = {
  sourceSpace: 'srgb',
  targetSpace: 'srgb',
  tone: { lift: 0, gamma: 2, gain: 1 },
  curves: null,
  gradient: null,
};

const ctx = {
  cancelled: () => false,
  progress: () => undefined,
  limits: { maxPixels: 100, maxMemoryBytes: 1000 },
  trace: () => undefined,
};

describe('grading pipeline stage', () => {
  it('declares its canonical id and prerequisite', () => {
    expect(gradingStage.id).toBe('grading');
    expect(gradingStage.version).toBe(1);
    expect(gradingStage.requires).toEqual(['color']);
  });

  it('validates, estimates, runs and cancels', () => {
    const validated = gradingStage.validate(gradingParams);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    expect(gradingStage.estimate(validated.value, surface())).toEqual({ pixels: 1, bytes: 3 });

    const outcome = gradingStage.run(surface(), validated.value, ctx);
    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(Array.from((outcome.value as RasterSurface).data as Uint8Array)).toEqual([64, 64, 64]);

    const cancelled = gradingStage.run(surface(), validated.value, {
      ...ctx,
      cancelled: () => true,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled).not.toHaveProperty('value');
  });

  it('runs colour -> grading in the canonical pipeline order', () => {
    const pass = (id: PipelineStage['id']): PipelineStage => ({
      id,
      version: 1,
      requires: [],
      validate: () => ({ ok: true, value: {} }),
      estimate: () => ({ pixels: 1, bytes: 3 }),
      run: (input) => ({ status: 'accepted', value: input, issues: [] }),
      validateOutput: (value) => ({ ok: true, value }),
    });
    const stages = {
      intake: intakeStage,
      preparation: preparationStage,
      color: colorStage,
      grading: gradingStage,
      separation: pass('separation'),
      screening: pass('screening'),
      output: pass('output'),
    };
    const input = surface();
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
        grading: gradingParams,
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
      'separation',
      'screening',
      'output',
    ]);
    expect(Array.from((result.value as RasterSurface).data as Uint8Array)).toEqual([64, 64, 64]);
  });
});
