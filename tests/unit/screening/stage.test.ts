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
import { separationStage, applySeparation } from '../../../src/engines/separation';
import { screeningStage } from '../../../src/engines/screening/stages';
import type { ScreeningParams } from '../../../src/engines/screening/contracts';

function surface(size = 32): RasterSurface {
  const created = createRasterSurface({
    width: size,
    height: size,
    channels: 3,
    format: 'f32',
    layout: 'chunky',
    data: new Float32Array(size * size * 3).fill(0.5),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const separationParams = {
  profile: {
    id: 'screen-profile',
    version: 1,
    useProfileChannels: true as const,
    channels: [
      {
        id: 'c',
        inkName: 'cyan',
        kind: 'process' as const,
        source: { kind: 'cmyk' as const, ink: 'c' as const },
      },
    ],
  },
  whiteInk: null,
  underbase: null,
  knockout: null,
  trc: null,
  limits: null,
  trapping: null,
  planeFormat: 'u8' as const,
};

const params: ScreeningParams = {
  profileId: 'screen-profile',
  profileVersion: '1',
  processKind: 'screen-printing',
  dpi: 300,
  ppi: 300,
  channels: [
    {
      channelId: 'c',
      method: 'am',
      lpi: 55,
      angle: 15,
      dotShape: 'round',
      trc: null,
      limits: null,
    },
  ],
  preview: null,
};

const ctx = {
  cancelled: () => false,
  progress: () => undefined,
  limits: { maxPixels: 100_000, maxMemoryBytes: 10_000_000 },
  trace: () => undefined,
};

describe('screening pipeline stage', () => {
  it('declares its canonical id and prerequisite', () => {
    expect(screeningStage.id).toBe('screening');
    expect(screeningStage.version).toBe(1);
    expect(screeningStage.requires).toEqual(['separation']);
  });

  it('validates, estimates, runs, cancels and validates output', () => {
    const validated = screeningStage.validate(params);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;

    const separated = applySeparation(surface(), separationParams);
    expect(separated.status).toBe('applied');
    if (separated.status !== 'applied') return;
    expect(screeningStage.estimate(validated.value, separated)).toEqual({
      pixels: 1024,
      bytes: 1024,
    });

    const outcome = screeningStage.run(separated, validated.value, ctx);
    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(screeningStage.validateOutput(outcome.value).ok).toBe(true);

    const cancelled = screeningStage.run(separated, validated.value, {
      ...ctx,
      cancelled: () => true,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled).not.toHaveProperty('value');
  });

  it('maps invalid configuration with stage and operation context', () => {
    const validated = screeningStage.validate({
      ...params,
      channels: [{ ...params.channels[0]!, method: 'fm' }],
    });
    expect(validated.ok).toBe(false);
    if (validated.ok) return;
    expect(validated.issues[0]?.context.stage).toBe('screening');
    expect(validated.issues[0]?.context.details).toMatchObject({ operation: 'channel' });
  });

  it('runs separation -> screening in the canonical pipeline order', () => {
    const pass = (id: PipelineStage['id']): PipelineStage => ({
      id,
      version: 1,
      requires: [],
      validate: () => ({ ok: true, value: {} }),
      estimate: () => ({ pixels: 1024, bytes: 1024 }),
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
      screening: screeningStage,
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
          separation: separationParams,
          screening: params,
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
