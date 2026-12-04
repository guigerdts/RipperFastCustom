import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../../src/engines/_shared/raster/surface';
import { runPipeline } from '../../../../src/engines/pipeline/orchestrator';
import type { PipelineStage } from '../../../../src/engines/pipeline/contracts/stage';
import { intakeStage, preparationStage } from '../../../../src/engines/prep/stages';
import { colorStage } from '../../../../src/engines/color/stages';

const pass = (id: PipelineStage['id']): PipelineStage => ({
  id,
  version: 1,
  requires: [],
  validate: () => ({ ok: true, value: {} }),
  estimate: (_params, input) => {
    const surface = input as RasterSurface;
    return { pixels: surface.width * surface.height, bytes: surface.data.length };
  },
  run: (input) => ({ status: 'accepted', value: input, issues: [] }),
  validateOutput: (value) => ({ ok: true, value }),
});

const stages = {
  intake: intakeStage,
  preparation: preparationStage,
  color: colorStage,
  separation: pass('separation'),
  screening: pass('screening'),
  output: pass('output'),
};

function input(): RasterSurface {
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

function request(surface: RasterSurface) {
  return {
    input: surface,
    stages: {
      intake: {},
      preparation: {
        levels: { inputBlack: 0, inputWhite: 1, gamma: 1, outputBlack: 0, outputWhite: 1 },
      },
      color: {
        sourceSpace: 'srgb',
        targetSpace: 'srgb',
        conversion: null,
        mono: { red: 1, yellow: 1, green: 1, cyan: 1, blue: 1, magenta: 1, constant: 0 },
        balance: null,
        gamut: { mode: 'reject' },
      },
      separation: {},
      screening: {},
      output: {},
    },
    context: {
      cancelled: () => false,
      progress: () => undefined,
      trace: () => undefined,
      limits: { maxPixels: 100, maxMemoryBytes: 1000 },
    },
  };
}

describe('preparation -> color pipeline integration', () => {
  it('runs the canonical order and applies colour operations', () => {
    const source = input();
    const before = Array.from(source.data as Uint8Array);
    const result = runPipeline(request(source), stages);

    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect(result.stages.map((record) => record.stage)).toEqual([
      'intake',
      'preparation',
      'color',
      'separation',
      'screening',
      'output',
    ]);
    expect(Array.from((result.value as RasterSurface).data as Uint8Array)).toEqual([150, 150, 150]);
    expect(Array.from(source.data as Uint8Array)).toEqual(before);
  });

  it('is deterministic across two runs', () => {
    const first = runPipeline(request(input()), stages);
    const second = runPipeline(request(input()), stages);
    expect(first.status).toBe('succeeded');
    expect(second.status).toBe('succeeded');
    if (first.status !== 'succeeded' || second.status !== 'succeeded') return;
    expect(first.value).toEqual(second.value);
  });
});
