import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  readNormalized,
  writeNormalized,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { runPipeline } from '../../../src/engines/pipeline/orchestrator';
import type { PipelineStage } from '../../../src/engines/pipeline/contracts/stage';
import type { PipelineContext } from '../../../src/engines/pipeline/contracts/pipeline';

const stage = (
  id: PipelineStage['id'],
  run: PipelineStage['run'],
  overrides: Partial<PipelineStage> = {},
): PipelineStage => ({
  id,
  version: 1,
  requires: [],
  validate: () => ({ ok: true, value: {} }),
  estimate: () => ({ pixels: 1, bytes: 12 }),
  run,
  validateOutput: (value) => ({ ok: true, value }),
  ...overrides,
});

function makeSurface(): RasterSurface {
  const created = createRasterSurface({
    width: 1,
    height: 1,
    channels: 3,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array([255, 0, 128]),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const stages = {
  intake: stage('intake', () => ({ status: 'accepted', value: makeSurface(), issues: [] })),
  color: stage('color', (input, params, ctx) => {
    void params;
    ctx.progress(1);
    const source = input as RasterSurface;
    const created = createRasterSurface({
      width: source.width,
      height: source.height,
      channels: source.channels,
      format: source.format,
      layout: source.layout,
      data: new Uint8Array(source.width * source.height * source.channels),
    });
    if (!created.ok) return { status: 'rejected', issues: [] };
    for (let channel = 0; channel < source.channels; channel += 1) {
      writeNormalized(created.surface, 0, 0, channel, 1 - readNormalized(source, 0, 0, channel));
    }
    return { status: 'accepted', value: created.surface, issues: [] };
  }),
  separation: stage('separation', (input) => ({ status: 'accepted', value: input, issues: [] })),
  screening: stage('screening', (input) => ({ status: 'accepted', value: input, issues: [] })),
  output: stage('output', (input) => ({
    status: 'accepted',
    value: { bytes: Array.from((input as RasterSurface).data as Uint8Array) },
    issues: [],
  })),
};

function request(progress: PipelineContext['progress']) {
  return {
    input: undefined,
    stages: { intake: {}, color: {}, separation: {}, screening: {}, output: {} },
    context: {
      cancelled: () => false,
      progress,
      trace: () => undefined,
      limits: { maxPixels: 100, maxMemoryBytes: 1000 },
    },
  };
}

describe('host-free pipeline integration', () => {
  it('runs a real RasterSurface through the shared API without a host', () => {
    const events: Array<{ stage: string; fraction: number }> = [];
    const result = runPipeline(
      request((event) => events.push(event)),
      stages,
    );

    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect(result.value).toEqual({ bytes: [0, 255, 127] });
    expect(events.length).toBeGreaterThan(0);
    for (const event of events) {
      expect(event.fraction).toBeGreaterThanOrEqual(0);
      expect(event.fraction).toBeLessThanOrEqual(1);
    }
  });

  it('is deterministic across two identical runs', () => {
    const first = runPipeline(
      request(() => undefined),
      stages,
    );
    const second = runPipeline(
      request(() => undefined),
      stages,
    );

    expect(first.status).toBe('succeeded');
    expect(second.status).toBe('succeeded');
    if (first.status !== 'succeeded' || second.status !== 'succeeded') return;
    expect(first.value).toEqual(second.value);
    expect(first.stages.map((record) => record.stage)).toEqual(
      second.stages.map((record) => record.stage),
    );
  });

  it('does not mutate the source surface used by the intake stage', () => {
    const surface = makeSurface();
    const before = Array.from(surface.data as Uint8Array);
    const tracking = {
      ...stages,
      intake: stage('intake', () => ({ status: 'accepted', value: surface, issues: [] })),
    };

    runPipeline(
      request(() => undefined),
      tracking,
    );

    expect(Array.from(surface.data as Uint8Array)).toEqual(before);
  });
});
