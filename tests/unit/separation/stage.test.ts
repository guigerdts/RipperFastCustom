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
import { separationStage } from '../../../src/engines/separation/stages';
import type { SeparationParams } from '../../../src/engines/separation/contracts';

function surface(): RasterSurface {
  const created = createRasterSurface({
    width: 1,
    height: 1,
    channels: 3,
    format: 'f32',
    layout: 'chunky',
    data: new Float32Array([1, 0, 0]),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const params: SeparationParams = {
  profile: {
    id: 'stage-profile',
    version: 1,
    useProfileChannels: true,
    channels: [
      { id: 'c', inkName: 'cyan', kind: 'process', source: { kind: 'cmyk', ink: 'c' } },
      { id: 'm', inkName: 'magenta', kind: 'process', source: { kind: 'cmyk', ink: 'm' } },
      { id: 'y', inkName: 'yellow', kind: 'process', source: { kind: 'cmyk', ink: 'y' } },
      { id: 'k', inkName: 'black', kind: 'process', source: { kind: 'cmyk', ink: 'k' } },
    ],
  },
  whiteInk: null,
  underbase: null,
  knockout: null,
  trc: null,
  limits: null,
  trapping: null,
  planeFormat: 'f32',
};

const ctx = {
  cancelled: () => false,
  progress: () => undefined,
  limits: { maxPixels: 1000, maxMemoryBytes: 1_000_000 },
  trace: () => undefined,
};

describe('separation pipeline stage', () => {
  it('declares its canonical id and prerequisite', () => {
    expect(separationStage.id).toBe('separation');
    expect(separationStage.version).toBe(1);
    expect(separationStage.requires).toEqual(['sharpening']);
  });

  it('validates, estimates, runs, cancels and validates output', () => {
    const validated = separationStage.validate(params);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    expect(separationStage.estimate(validated.value, surface())).toEqual({ pixels: 1, bytes: 12 });

    const outcome = separationStage.run(surface(), validated.value, ctx);
    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(separationStage.validateOutput(outcome.value).ok).toBe(true);

    const cancelled = separationStage.run(surface(), validated.value, {
      ...ctx,
      cancelled: () => true,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled).not.toHaveProperty('value');
  });

  it('maps invalid configuration with stage and operation context', () => {
    const validated = separationStage.validate({ ...params, trc: { c: {} } });
    expect(validated.ok).toBe(false);
    if (validated.ok) return;
    expect(validated.issues[0]?.context.stage).toBe('separation');
    expect(validated.issues[0]?.context.details).toMatchObject({ operation: 'trc' });
  });

  it('runs sharpening -> separation in the canonical pipeline order', () => {
    const pass = (id: PipelineStage['id']): PipelineStage => ({
      id,
      version: 1,
      requires: [],
      validate: () => ({ ok: true, value: {} }),
      estimate: () => ({ pixels: 1, bytes: 12 }),
      run: (input) => ({ status: 'accepted', value: input, issues: [] }),
      validateOutput: (value) => ({ ok: true, value }),
    });
    const stages = {
      intake: intakeStage,
      preparation: preparationStage,
      color: colorStage,
      grading: gradingStage,
      sharpening: sharpeningStage,
      separation: separationStage,
      screening: pass('screening'),
      output: pass('output'),
    };
    const input = surface();
    const before = Array.from(input.data as Float32Array);
    const result = runPipeline(
      {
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
          sharpening: {
            sourceSpace: 'srgb',
            targetSpace: 'srgb',
            amount: 0,
            radiusPx: 1,
            threshold: 0,
            edgeProtection: 0,
            haloLimit: 0,
            noiseProtection: false,
          },
          separation: params,
          screening: {},
          output: {},
        },
        context: ctx,
      },
      stages,
    );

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
    expect(Array.from(input.data as Float32Array)).toEqual(before);
  });
});
