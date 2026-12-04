import { describe, expect, it } from 'vitest';
import { createRasterSurface } from '../../../src/engines/_shared/raster/surface';
import { colorStage } from '../../../src/engines/color/stages';
import { gradingStage } from '../../../src/engines/grading/stages';
import { runWorkflow, type WorkflowRequest } from '../../../src/engines/workflow';

function surface(size = 8) {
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

const ctx = {
  cancelled: () => false,
  progress: () => undefined,
  limits: { maxPixels: 100000, maxMemoryBytes: 10_000_000 },
  trace: () => undefined,
};

function operationEvents(
  records: readonly { readonly kind: string; readonly details?: unknown }[],
) {
  return records
    .filter((event) => event.kind === 'operation')
    .map((event) => event.details as { operation: string; fraction: number })
    .map((detail) => `${detail.operation}:${detail.fraction}`);
}

describe('operation progress', () => {
  it('emits colour operations in fixed order with entry and completion fractions', () => {
    const trace: { kind: string; details?: unknown }[] = [];
    const params = {
      sourceSpace: 'srgb' as const,
      targetSpace: 'srgb' as const,
      conversion: { target: 'lab' as const },
      mono: { red: 1, yellow: 1, green: 1, cyan: 1, blue: 1, magenta: 1, constant: 0 },
      balance: {
        mode: 'manual' as const,
        gain: [1, 1, 1],
        offset: [0, 0, 0],
        gamma: [1, 1, 1],
        temperature: 0,
        tint: 0,
      },
      gamut: { mode: 'reject' as const },
    };
    const result = colorStage.run(surface(), params, {
      ...ctx,
      trace: (event) => trace.push(event),
    });
    expect(result.status).toBe('accepted');
    expect(operationEvents(trace)).toEqual([
      'conversion:0',
      'mono:0',
      'balance:0',
      'materialization:0',
      'conversion:1',
      'mono:1',
      'balance:1',
      'materialization:1',
    ]);
  });

  it('emits grading operations in fixed order', () => {
    const trace: { kind: string; details?: unknown }[] = [];
    const params = {
      sourceSpace: 'srgb' as const,
      targetSpace: 'srgb' as const,
      tone: { lift: 0, gamma: 2, gain: 1 },
      curves: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
      gradient: {
        stops: [
          { position: 0, color: { space: 'rgb' as const, r: 0, g: 0, b: 0 } },
          { position: 1, color: { space: 'rgb' as const, r: 1, g: 1, b: 1 } },
        ],
        interpolation: 'srgb' as const,
        resolution: 64,
      },
    };
    const result = gradingStage.run(surface(), params, {
      ...ctx,
      trace: (event) => trace.push(event),
    });
    expect(result.status).toBe('accepted');
    expect(operationEvents(trace)).toEqual([
      'tone:0',
      'curves:0',
      'gradient:0',
      'materialization:0',
      'tone:1',
      'curves:1',
      'gradient:1',
      'materialization:1',
    ]);
  });

  it('preserves stage progress and forwards the same operation sequence from the workflow', () => {
    const trace: { kind: string; details?: unknown }[] = [];
    const source = surface(8);
    const request: WorkflowRequest = {
      input: source,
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
          tone: { lift: 0, gamma: 2, gain: 1 },
          curves: null,
          gradient: null,
        },
        sharpening: {
          sourceSpace: 'srgb',
          targetSpace: 'srgb',
          amount: 1,
          radiusPx: 1,
          threshold: 0,
          edgeProtection: 0,
          haloLimit: 1,
          noiseProtection: false,
        },
        separation: {
          profile: {
            id: 'p',
            version: 1,
            useProfileChannels: true,
            channels: [
              { id: 'c', inkName: 'cyan', kind: 'process', source: { kind: 'cmyk', ink: 'c' } },
            ],
          },
          whiteInk: null,
          underbase: null,
          knockout: null,
          trc: null,
          limits: null,
          trapping: null,
          planeFormat: 'u8',
        },
        screening: {
          profileId: 'p',
          profileVersion: '1',
          processKind: 'screen-printing',
          dpi: 300,
          ppi: 300,
          preview: null,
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
        },
        output: { mode: 'production', previewResolution: null },
      },
      context: {
        cancelled: () => false,
        progress: () => undefined,
        trace: (event) => trace.push(event),
        limits: { maxPixels: 100000, maxMemoryBytes: 10_000_000 },
      },
    };

    const result = runWorkflow(request);
    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect([...new Set(result.progress.map((entry) => entry.stage))]).toEqual(result.stages);
    expect(result.operations.length).toBeGreaterThan(0);
    expect(
      result.operations.some((entry) => entry.stage === 'grading' && entry.operation === 'tone'),
    ).toBe(true);
    expect(operationEvents(trace)).toEqual(
      result.operations.map((entry) => `${entry.operation}:${entry.fraction}`),
    );
  });

  it('cancels during the run and keeps only events emitted before cancellation', () => {
    let calls = 0;
    const trace: { kind: string; details?: unknown }[] = [];
    const request: WorkflowRequest = {
      input: surface(8),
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
          tone: { lift: 0, gamma: 2, gain: 1 },
          curves: null,
          gradient: null,
        },
        sharpening: {
          sourceSpace: 'srgb',
          targetSpace: 'srgb',
          amount: 1,
          radiusPx: 1,
          threshold: 0,
          edgeProtection: 0,
          haloLimit: 1,
          noiseProtection: false,
        },
        separation: {
          profile: {
            id: 'p',
            version: 1,
            useProfileChannels: true,
            channels: [
              { id: 'c', inkName: 'cyan', kind: 'process', source: { kind: 'cmyk', ink: 'c' } },
            ],
          },
          whiteInk: null,
          underbase: null,
          knockout: null,
          trc: null,
          limits: null,
          trapping: null,
          planeFormat: 'u8',
        },
        screening: {
          profileId: 'p',
          profileVersion: '1',
          processKind: 'screen-printing',
          dpi: 300,
          ppi: 300,
          preview: null,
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
        },
        output: { mode: 'production', previewResolution: null },
      },
      context: {
        cancelled: () => ++calls > 6,
        progress: () => undefined,
        trace: (event) => trace.push(event),
        limits: { maxPixels: 100000, maxMemoryBytes: 10_000_000 },
      },
    };

    const result = runWorkflow(request);
    expect(result.status).toBe('cancelled');
    expect(result.progress.length).toBeGreaterThan(0);
    expect(operationEvents(trace)).toEqual(
      result.operations.map((entry) => `${entry.operation}:${entry.fraction}`),
    );
  });
});
