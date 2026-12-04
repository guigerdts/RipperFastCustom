import { describe, expect, it, vi } from 'vitest';
import { runPipeline } from '../../../src/engines/pipeline/orchestrator';
import type {
  PipelineStage,
  ResourceEstimate,
  StageContext,
} from '../../../src/engines/pipeline/contracts/stage';
import type {
  PipelineContext,
  PipelineRequest,
} from '../../../src/engines/pipeline/contracts/pipeline';

type RunFn = (
  input: unknown,
  params: unknown,
  ctx: StageContext,
) => ReturnType<PipelineStage['run']>;

const makeStage = (
  id: PipelineStage['id'],
  overrides: Partial<PipelineStage> = {},
): PipelineStage => ({
  id,
  version: 1,
  requires: [],
  validate: () => ({ ok: true, value: {} }),
  estimate: () => ({ pixels: 1, bytes: 1 }),
  run: (_input, params) => ({
    status: 'accepted',
    value: `${id}:${JSON.stringify(params)}`,
    issues: [],
  }),
  validateOutput: (value) => ({ ok: true, value }),
  ...overrides,
});

const makeContext = (overrides: Partial<PipelineContext> = {}): PipelineContext => ({
  cancelled: () => false,
  progress: () => undefined,
  trace: () => undefined,
  limits: { maxPixels: 100, maxMemoryBytes: 1000 },
  ...overrides,
});

const minimal = (input: unknown = 'source') => ({
  input,
  stages: { intake: {}, separation: {}, screening: {}, output: {} },
  context: makeContext(),
});

describe('runPipeline', () => {
  it('runs all present stages in canonical order and returns the final value', () => {
    const order: string[] = [];
    const stages = {
      output: makeStage('output', {
        run: (input) => {
          order.push('output');
          return { status: 'accepted', value: `out(${input})`, issues: [] };
        },
      }),
      intake: makeStage('intake', {
        run: () => {
          order.push('intake');
          return { status: 'accepted', value: 'in', issues: [] };
        },
      }),
      preparation: makeStage('preparation', {
        run: (input) => {
          order.push('preparation');
          return { status: 'accepted', value: `${input}+prep`, issues: [] };
        },
      }),
      separation: makeStage('separation', {
        run: (input) => {
          order.push('separation');
          return { status: 'accepted', value: `${input}+sep`, issues: [] };
        },
      }),
      screening: makeStage('screening', {
        run: (input) => {
          order.push('screening');
          return { status: 'accepted', value: `${input}+screen`, issues: [] };
        },
      }),
    };
    const request = { ...minimal(), stages: { ...minimal().stages, preparation: {} } };

    const result = runPipeline(request, stages);

    expect(order).toEqual(['intake', 'preparation', 'separation', 'screening', 'output']);
    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect(result.value).toBe('out(in+prep+sep+screen)');
    expect(result.stages.map((record) => record.stage)).toEqual(order);
  });

  it('skips optional stages declared null', () => {
    const seen: string[] = [];
    const stages = {
      intake: makeStage('intake', {
        run: () => {
          seen.push('intake');
          return { status: 'accepted', value: 'v', issues: [] };
        },
      }),
      color: makeStage('color', {
        run: () => {
          seen.push('color');
          return { status: 'accepted', value: 'bad', issues: [] };
        },
      }),
      separation: makeStage('separation', {
        run: (input) => {
          seen.push('separation');
          return { status: 'accepted', value: String(input), issues: [] };
        },
      }),
      screening: makeStage('screening', {
        run: (input) => {
          seen.push('screening');
          return { status: 'accepted', value: String(input), issues: [] };
        },
      }),
      output: makeStage('output', {
        run: (input) => {
          seen.push('output');
          return { status: 'accepted', value: String(input), issues: [] };
        },
      }),
    };
    const request = { ...minimal(), stages: { ...minimal().stages, color: null } };

    const result = runPipeline(request, stages);

    expect(seen).not.toContain('color');
    expect(result.status).toBe('succeeded');
  });

  it('rejects unknown stage keys with the offending stage identified', () => {
    const request = {
      ...minimal(),
      stages: { ...minimal().stages, bogus: {} },
    } as unknown as PipelineRequest;

    const result = runPipeline(request, minimalStages());

    expect(result.status).toBe('failed');
    if (result.status !== 'failed') return;
    expect(result.issues.map((issue) => issue.code)).toContain('pipeline.unknown_stage');
    expect(result.issues.some((issue) => issue.context.parameter === 'bogus')).toBe(true);
    expect(result.at).toBeNull();
  });

  it('rejects a missing required stage before executing anything', () => {
    const run = vi.fn(() => ({ status: 'accepted' as const, value: 'x', issues: [] }));
    const stages = { ...minimalStages(), intake: makeStage('intake', { run }) };
    const request = { ...minimal(), stages: { separation: {}, screening: {}, output: {} } };

    const result = runPipeline(request, stages);

    expect(run).not.toHaveBeenCalled();
    expect(result.status).toBe('failed');
    if (result.status !== 'failed') return;
    expect(result.issues.map((issue) => issue.code)).toContain('pipeline.missing_stage');
    expect(result.issues.some((issue) => issue.context.stage === 'intake')).toBe(true);
  });

  it('identifies the failing stage and exposes no partial value', () => {
    const failing = makeStage('color', {
      run: () => ({ status: 'rejected', issues: [pipelineStageIssue()] }),
    });
    const stages = { ...minimalStages(), color: failing };
    const request = { ...minimal(), stages: { ...minimal().stages, color: {} } };

    const result = runPipeline(request, stages);

    expect(result.status).toBe('failed');
    if (result.status !== 'failed') return;
    expect(result.at).toBe('color');
    expect(result).not.toHaveProperty('value');
    expect(result.issues.some((issue) => issue.context.stage === 'color')).toBe(true);
  });

  it('fails when an optional stage declares an absent prerequisite', () => {
    const stages = {
      ...minimalStages(),
      color: makeStage('color', { requires: ['preparation'] }),
    };
    const request = { ...minimal(), stages: { ...minimal().stages, color: {} } };

    const result = runPipeline(request, stages);

    expect(result.status).toBe('failed');
    if (result.status !== 'failed') return;
    expect(result.issues.map((issue) => issue.code)).toContain('pipeline.stage_requires');
  });

  it('fails when a stage estimate exceeds declared limits', () => {
    const stages = {
      ...minimalStages(),
      intake: makeStage('intake', { estimate: () => ({ pixels: 1000, bytes: 1 }) }),
    };

    const result = runPipeline(minimal(), stages);

    expect(result.status).toBe('failed');
    if (result.status !== 'failed') return;
    expect(result.issues.map((issue) => issue.code)).toContain('pipeline.limit_exceeded');
    expect(result.at).toBe('intake');
  });

  it('fails when stage output does not pass validateOutput', () => {
    const stages = {
      ...minimalStages(),
      intake: makeStage('intake', {
        validateOutput: () => ({ ok: false, issues: [pipelineStageIssue()] }),
      }),
    };

    const result = runPipeline(minimal(), stages);

    expect(result.status).toBe('failed');
    if (result.status !== 'failed') return;
    expect(result.issues.map((issue) => issue.code)).toContain('pipeline.output_invalid');
  });

  it('keeps warnings without aborting', () => {
    const warning = pipelineStageIssue('warning');
    const stages = {
      ...minimalStages(),
      intake: makeStage('intake', {
        run: () => ({ status: 'accepted', value: 'v', issues: [warning] }),
      }),
    };

    const result = runPipeline(minimal(), stages);

    expect(result.status).toBe('succeeded');
    if (result.status !== 'succeeded') return;
    expect(result.issues).toContain(warning);
  });

  it('does not mutate the request, stages or input', () => {
    const input = Object.freeze({ value: 'frozen' });
    const stages = Object.freeze(minimalStages());
    const request = Object.freeze({
      ...minimal(input),
      stages: Object.freeze({ ...minimal().stages }),
    });

    expect(() => runPipeline(request, stages)).not.toThrow();
    expect(input).toEqual({ value: 'frozen' });
    expect(Object.keys(request.stages)).toEqual(['intake', 'separation', 'screening', 'output']);
  });
});

function minimalStages() {
  return {
    intake: makeStage('intake'),
    separation: makeStage('separation'),
    screening: makeStage('screening'),
    output: makeStage('output'),
  };
}

function pipelineStageIssue(severity: 'error' | 'warning' = 'error') {
  return {
    code: 'pipeline.stage_failed' as const,
    severity,
    scope: 'pipeline' as const,
    message: 'stage failed',
    context: { stage: 'color' as const },
  };
}

// Keep the imported helper type referenced for strict mode.
export type { RunFn, StageContext, ResourceEstimate };
