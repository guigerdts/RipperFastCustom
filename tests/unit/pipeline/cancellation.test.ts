import { describe, expect, it } from 'vitest';
import { runPipeline } from '../../../src/engines/pipeline/orchestrator';
import type { PipelineStage } from '../../../src/engines/pipeline/contracts/stage';

const stage = (
  id: PipelineStage['id'],
  run: PipelineStage['run'] = () => ({ status: 'accepted', value: id, issues: [] }),
): PipelineStage => ({
  id,
  version: 1,
  requires: [],
  validate: () => ({ ok: true, value: {} }),
  estimate: () => ({ pixels: 1, bytes: 1 }),
  run,
  validateOutput: (value) => ({ ok: true, value }),
});

const requestWith = (cancelled: () => boolean) => ({
  input: Object.freeze({ source: true }),
  stages: { intake: {}, separation: {}, screening: {}, output: {} },
  context: {
    cancelled,
    progress: () => undefined,
    trace: () => undefined,
    limits: { maxPixels: 100, maxMemoryBytes: 1000 },
  },
});

const stages = {
  intake: stage('intake'),
  separation: stage('separation'),
  screening: stage('screening'),
  output: stage('output'),
};

describe('pipeline cancellation', () => {
  it('cancels before a stage runs when the token is already true', () => {
    let calls = 0;
    const executed: string[] = [];
    const withTracking = {
      ...stages,
      separation: stage('separation', () => {
        executed.push('separation');
        return { status: 'accepted', value: 'separation', issues: [] };
      }),
    };
    const result = runPipeline(
      requestWith(() => {
        calls += 1;
        return calls >= 3;
      }),
      withTracking,
    );

    expect(result.status).toBe('cancelled');
    if (result.status !== 'cancelled') return;
    expect(result.at).toBe('separation');
    expect(result).not.toHaveProperty('value');
    expect(executed).toEqual([]);
  });

  it('discards a completed stage result when cancellation is observed after it', () => {
    let calls = 0;
    const token = () => {
      calls += 1;
      return calls === 2;
    };
    const result = runPipeline(requestWith(token), stages);

    expect(result.status).toBe('cancelled');
    if (result.status !== 'cancelled') return;
    expect(result.at).toBe('intake');
    expect(result).not.toHaveProperty('value');
    expect(result.stages).toEqual([]);
  });

  it('returns a cancelled state and never mutates the input', () => {
    const input = Object.freeze({ source: true });
    const request = { ...requestWith(() => true), input };
    const result = runPipeline(request, stages);

    expect(result.status).toBe('cancelled');
    if (result.status !== 'cancelled') return;
    expect(result.state).toEqual({ kind: 'cancelled', at: 'intake' });
    expect(input).toEqual({ source: true });
  });
});
