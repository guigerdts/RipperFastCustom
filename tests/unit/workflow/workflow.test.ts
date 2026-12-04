import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { verifySnapshot } from '../../../src/engines/halftone/snapshot';
import {
  runWorkflow,
  type WorkflowRequest,
  type WorkflowSnapshot,
} from '../../../src/engines/workflow';
import type { PreviewBundle } from '../../../src/engines/workflow/preview';

function input(size = 16): RasterSurface {
  const data = new Float32Array(size * size * 3);
  for (let index = 0; index < size * size; index += 1) {
    data[index * 3] = 1;
    data[index * 3 + 1] = 0;
    data[index * 3 + 2] = 0;
  }
  const created = createRasterSurface({
    width: size,
    height: size,
    channels: 3,
    format: 'f32',
    layout: 'chunky',
    data,
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

const separation = {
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
      {
        id: 'm',
        inkName: 'magenta',
        kind: 'process' as const,
        source: { kind: 'cmyk' as const, ink: 'm' as const },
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

const screening = {
  profileId: 'screen-profile',
  profileVersion: '1',
  processKind: 'screen-printing',
  dpi: 300,
  ppi: 300,
  preview: null,
  channels: [
    {
      channelId: 'c',
      method: 'am' as const,
      lpi: 55,
      angle: 15,
      dotShape: 'round' as const,
      trc: null,
      limits: null,
    },
    {
      channelId: 'm',
      method: 'am' as const,
      lpi: 60,
      angle: 75,
      dotShape: 'square' as const,
      trc: null,
      limits: null,
    },
  ],
};

function request(overrides: Partial<WorkflowRequest> = {}): WorkflowRequest {
  return {
    input: input(),
    params: {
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
      separation,
      screening,
      output: { mode: 'production', previewResolution: null },
    },
    context: {
      cancelled: () => false,
      progress: () => undefined,
      trace: () => undefined,
      limits: { maxPixels: 100000, maxMemoryBytes: 10_000_000 },
    },
    ...overrides,
  };
}

describe('complete workflow', () => {
  it('runs all eight stages with real raster data', () => {
    const result = runWorkflow(request());
    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect(result.stages).toEqual([
      'intake',
      'preparation',
      'color',
      'grading',
      'sharpening',
      'separation',
      'screening',
      'output',
    ]);
    expect(result.output.kind).toBe('production');
    expect(verifySnapshot(result.output.snapshot).ok).toBe(true);
    expect([...new Set(result.progress.map((entry) => entry.stage))]).toEqual(result.stages);
    expect(result.progress[0]).toEqual({ stage: 'intake', fraction: 0 });
    expect(result.progress[result.progress.length - 1]).toEqual({ stage: 'output', fraction: 1 });
  });

  it('derives before/after, per-ink and screening previews from real data', () => {
    const result = runWorkflow(request());
    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    const preview = result.preview as PreviewBundle;
    expect(preview.source.length).toBe(3);
    expect(preview.channels.map((channel) => channel.channelId)).toEqual(['c', 'm']);
    expect(preview.masks.length).toBe(2);
    expect(preview.screeningRasters.length).toBe(2);
    const magenta = preview.channels.find((channel) => channel.channelId === 'm');
    expect(magenta?.beforeMean).toBeCloseTo(1, 5);
    expect(magenta?.afterMean).toBeCloseTo(1, 5);
    expect(magenta?.before.length).toBe(256);
    expect(magenta?.after.every((sample) => sample === 1)).toBe(true);
  });

  it('runs a reduced-resolution preview without claiming production acceptance', () => {
    const base = request();
    const req: WorkflowRequest = {
      ...base,
      params: {
        ...base.params,
        screening: { ...screening, preview: { mode: 'divisor', divisor: 2 } },
        output: { mode: 'preview', previewResolution: { width: 8, height: 8 } },
      },
    };
    const result = runWorkflow(req);
    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect(result.output.kind).toBe('preview');
    expect(result.output.snapshot.preview.enabled).toBe(true);
    expect((result.preview as PreviewBundle).screeningRasters[0]?.data.length).toBe(64);
  });

  it('is deterministic and never mutates the input', () => {
    const req = request();
    const before = Array.from((req.input as RasterSurface).data as Float32Array);
    const first = runWorkflow(req);
    const second = runWorkflow(req);
    expect(first.status).toBe('succeeded');
    expect(second.status).toBe('succeeded');
    if (first.status !== 'succeeded' || second.status !== 'succeeded') return;
    expect((first.snapshot as WorkflowSnapshot).hash).toBe(
      (second.snapshot as WorkflowSnapshot).hash,
    );
    expect(first.preview).toEqual(second.preview);
    expect(Array.from((req.input as RasterSurface).data as Float32Array)).toEqual(before);
  });

  it('reports cancellation and per-stage errors', () => {
    const cancelled = runWorkflow(
      request({
        context: {
          cancelled: () => true,
          progress: () => undefined,
          trace: () => undefined,
          limits: { maxPixels: 100000, maxMemoryBytes: 10_000_000 },
        },
      }),
    );
    expect(cancelled.status).toBe('cancelled');

    const failed = runWorkflow(
      request({
        params: {
          ...request().params,
          separation: { ...separation, trc: { c: {} } },
        },
      }),
    );
    expect(failed.status).toBe('failed');
    if (failed.status !== 'failed') return;
    expect(failed.at).toBe('separation');
  });

  it('enforces memory limits and fails closed on a missing required stage', () => {
    const limited = runWorkflow(
      request({
        context: {
          cancelled: () => false,
          progress: () => undefined,
          trace: () => undefined,
          limits: { maxPixels: 1, maxMemoryBytes: 1 },
        },
      }),
    );
    expect(limited.status).toBe('failed');

    const params = { ...request().params } as Record<string, unknown>;
    delete params.separation;
    const missing = runWorkflow(request({ params: params as WorkflowRequest['params'] }));
    expect(missing.status).toBe('failed');
  });
});
