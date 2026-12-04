import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { runPipeline } from '../../../src/engines/pipeline/orchestrator';
import type { PipelineStage } from '../../../src/engines/pipeline/contracts/stage';
import { intakeStage, preparationStage } from '../../../src/engines/prep/stages';

const passThrough = (id: PipelineStage['id']): PipelineStage => ({
  id,
  version: 1,
  requires: id === 'preparation' ? ['intake'] : [],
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
  separation: passThrough('separation'),
  screening: passThrough('screening'),
  output: passThrough('output'),
};

function request(input: RasterSurface) {
  return {
    input,
    stages: {
      intake: {},
      preparation: {
        levels: { inputBlack: 0, inputWhite: 1, gamma: 2, outputBlack: 0, outputWhite: 1 },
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

function inputSurface(): RasterSurface {
  const created = createRasterSurface({
    width: 1,
    height: 1,
    channels: 3,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array([64, 128, 192]),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

describe('preparation stages in the pipeline', () => {
  it('runs intake and preparation in canonical order over real raster bytes', () => {
    const input = inputSurface();
    const before = Array.from(input.data as Uint8Array);
    const result = runPipeline(request(input), stages);

    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect(result.stages.map((record) => record.stage)).toEqual([
      'intake',
      'preparation',
      'separation',
      'screening',
      'output',
    ]);
    expect(Array.from((result.value as RasterSurface).data as Uint8Array)).toEqual([128, 181, 221]);
    expect(Array.from(input.data as Uint8Array)).toEqual(before);
  });

  it('is deterministic across two runs', () => {
    const first = runPipeline(request(inputSurface()), stages);
    const second = runPipeline(request(inputSurface()), stages);

    expect(first.status).toBe('succeeded');
    expect(second.status).toBe('succeeded');
    if (first.status !== 'succeeded' || second.status !== 'succeeded') return;
    expect(first.value).toEqual(second.value);
  });
});
