/**
 * Pure sequential pipeline orchestrator.
 *
 * The core owns stage order, validation, cancellation and diagnostics. It owns
 * no image operation and never imports a host SDK. Stages and side concerns
 * are injected, so the same run is reproducible with test doubles.
 */
import { asRecord, isFiniteNumber } from '../_shared/numeric/guards';
import { hasPipelineError, pipelineIssue, type PipelineIssue } from './contracts/issue';
import type {
  PipelineContext,
  PipelineResult,
  StageRegistry,
  StageRunRecord,
} from './contracts/pipeline';
import {
  isStageId,
  REQUIRED_STAGE_IDS,
  STAGE_IDS,
  type PipelineStage,
  type ResourceEstimate,
  type ResourceLimits,
  type StageContext,
  type StageId,
} from './contracts/stage';

type ReadResult<T> = { ok: true; value: T } | { ok: false; issues: readonly PipelineIssue[] };

function fail(at: StageId | null, issues: readonly PipelineIssue[]): PipelineResult {
  return { status: 'failed', state: { kind: 'failed', at }, at, issues };
}

function withStage(issues: readonly PipelineIssue[], stage: StageId): readonly PipelineIssue[] {
  return issues.map((issue) =>
    issue.context.stage === undefined ? { ...issue, context: { ...issue.context, stage } } : issue,
  );
}

function readLimits(value: unknown): ReadResult<ResourceLimits> {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [pipelineIssue('pipeline.invalid_request', 'Pipeline limits must be an object.')],
    };
  }
  const { maxPixels, maxMemoryBytes, maxKernelRadius } = record;
  const issues: PipelineIssue[] = [];
  if (!isFiniteNumber(maxPixels) || maxPixels < 0) {
    issues.push(
      pipelineIssue('pipeline.invalid_request', 'maxPixels must be finite and non-negative.', {
        parameter: 'limits.maxPixels',
      }),
    );
  }
  if (!isFiniteNumber(maxMemoryBytes) || maxMemoryBytes < 0) {
    issues.push(
      pipelineIssue('pipeline.invalid_request', 'maxMemoryBytes must be finite and non-negative.', {
        parameter: 'limits.maxMemoryBytes',
      }),
    );
  }
  if (maxKernelRadius !== undefined && (!isFiniteNumber(maxKernelRadius) || maxKernelRadius < 0)) {
    issues.push(
      pipelineIssue(
        'pipeline.invalid_request',
        'maxKernelRadius must be finite and non-negative.',
        { parameter: 'limits.maxKernelRadius' },
      ),
    );
  }
  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      maxPixels: maxPixels as number,
      maxMemoryBytes: maxMemoryBytes as number,
      ...(maxKernelRadius === undefined ? {} : { maxKernelRadius: maxKernelRadius as number }),
    },
  };
}

function readContext(value: unknown): ReadResult<PipelineContext> {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        pipelineIssue('pipeline.invalid_request', 'A pipeline context is required.', {
          parameter: 'context',
        }),
      ],
    };
  }
  const limits = readLimits(record.limits);
  if (!limits.ok) return limits;
  for (const name of ['cancelled', 'progress', 'trace'] as const) {
    if (typeof record[name] !== 'function') {
      return {
        ok: false,
        issues: [
          pipelineIssue('pipeline.invalid_request', `context.${name} must be a function.`, {
            parameter: `context.${name}`,
          }),
        ],
      };
    }
  }
  return {
    ok: true,
    value: {
      cancelled: record.cancelled as PipelineContext['cancelled'],
      progress: record.progress as PipelineContext['progress'],
      trace: record.trace as PipelineContext['trace'],
      limits: limits.value,
    },
  };
}

function isStage(value: unknown, id: StageId): value is PipelineStage {
  const record = asRecord(value);
  if (record === undefined || record.id !== id) return false;
  if (
    !isFiniteNumber(record.version) ||
    !Number.isSafeInteger(record.version) ||
    record.version < 1
  )
    return false;
  if (!Array.isArray(record.requires) || !record.requires.every(isStageId)) return false;
  return (
    typeof record.validate === 'function' &&
    typeof record.estimate === 'function' &&
    typeof record.run === 'function' &&
    typeof record.validateOutput === 'function'
  );
}

function readRegistry(value: unknown): ReadResult<StageRegistry> {
  const record = asRecord(value);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        pipelineIssue('pipeline.invalid_request', 'A stage registry is required.', {
          parameter: 'stages',
        }),
      ],
    };
  }
  const issues: PipelineIssue[] = [];
  for (const key of Object.keys(record)) {
    if (!isStageId(key)) {
      issues.push(
        pipelineIssue('pipeline.unregistered_stage', 'Unknown stage in registry.', {
          parameter: key,
        }),
      );
      continue;
    }
    if (!isStage(record[key], key)) {
      issues.push(
        pipelineIssue(
          'pipeline.unregistered_stage',
          'Stage does not implement the stage contract.',
          { stage: key, parameter: key },
        ),
      );
    }
  }
  if (issues.length > 0) return { ok: false, issues };
  const copy: Record<string, PipelineStage> = {};
  for (const id of STAGE_IDS) {
    const stage = record[id];
    if (isStage(stage, id)) copy[id] = stage;
  }
  return { ok: true, value: copy };
}

function estimateIssues(
  estimate: ResourceEstimate,
  limits: ResourceLimits,
  stage: StageId,
): readonly PipelineIssue[] {
  const issues: PipelineIssue[] = [];
  if (!isFiniteNumber(estimate.pixels) || estimate.pixels < 0) {
    issues.push(
      pipelineIssue(
        'pipeline.validation_failed',
        'Estimate pixels must be finite and non-negative.',
        { stage, parameter: 'estimate.pixels' },
      ),
    );
  }
  if (!isFiniteNumber(estimate.bytes) || estimate.bytes < 0) {
    issues.push(
      pipelineIssue(
        'pipeline.validation_failed',
        'Estimate bytes must be finite and non-negative.',
        { stage, parameter: 'estimate.bytes' },
      ),
    );
  }
  if (
    estimate.kernelRadius !== undefined &&
    (!isFiniteNumber(estimate.kernelRadius) || estimate.kernelRadius < 0)
  ) {
    issues.push(
      pipelineIssue(
        'pipeline.validation_failed',
        'Estimate kernelRadius must be finite and non-negative.',
        { stage, parameter: 'estimate.kernelRadius' },
      ),
    );
  }
  if (issues.length > 0) return issues;

  if (estimate.pixels > limits.maxPixels) {
    issues.push(
      pipelineIssue('pipeline.limit_exceeded', 'Stage estimate exceeds the pixel limit.', {
        stage,
        parameter: 'estimate.pixels',
        offendingValue: estimate.pixels,
        expected: `<= ${limits.maxPixels}`,
      }),
    );
  }
  if (estimate.bytes > limits.maxMemoryBytes) {
    issues.push(
      pipelineIssue('pipeline.limit_exceeded', 'Stage estimate exceeds the memory budget.', {
        stage,
        parameter: 'estimate.bytes',
        offendingValue: estimate.bytes,
        expected: `<= ${limits.maxMemoryBytes}`,
      }),
    );
  }
  if (
    limits.maxKernelRadius !== undefined &&
    estimate.kernelRadius !== undefined &&
    estimate.kernelRadius > limits.maxKernelRadius
  ) {
    issues.push(
      pipelineIssue('pipeline.limit_exceeded', 'Stage estimate exceeds the kernel radius limit.', {
        stage,
        parameter: 'estimate.kernelRadius',
        offendingValue: estimate.kernelRadius,
        expected: `<= ${limits.maxKernelRadius}`,
      }),
    );
  }
  return issues;
}

function makeStageContext(id: StageId, context: PipelineContext): StageContext {
  return {
    cancelled: context.cancelled,
    limits: context.limits,
    progress: (fraction) => {
      if (!isFiniteNumber(fraction) || fraction < 0 || fraction > 1) {
        throw new RangeError('Stage progress must be a finite fraction in [0, 1].');
      }
      context.progress({ stage: id, fraction });
    },
    trace: (event) => context.trace({ ...event, stage: id }),
  };
}

/** Executes the validated stages sequentially. No stage is inferred or reordered. */
export function runPipeline(request: unknown, stageRegistry: unknown): PipelineResult {
  const requestRecord = asRecord(request);
  if (requestRecord === undefined) {
    return fail(null, [
      pipelineIssue('pipeline.invalid_request', 'A pipeline request is required.'),
    ]);
  }

  const stagesRecord = asRecord(requestRecord.stages);
  if (stagesRecord === undefined) {
    return fail(null, [
      pipelineIssue('pipeline.invalid_request', 'request.stages must be an object.', {
        parameter: 'stages',
      }),
    ]);
  }
  const context = readContext(requestRecord.context);
  if (!context.ok) return fail(null, context.issues);
  const registry = readRegistry(stageRegistry);
  if (!registry.ok) return fail(null, registry.issues);

  const issues: PipelineIssue[] = [];
  for (const key of Object.keys(stagesRecord)) {
    if (!isStageId(key)) {
      issues.push(
        pipelineIssue('pipeline.unknown_stage', 'Unknown stage in request.', { parameter: key }),
      );
    }
  }
  if (issues.length > 0) return fail(null, issues);

  for (const id of REQUIRED_STAGE_IDS) {
    if (stagesRecord[id] === undefined || stagesRecord[id] === null) {
      issues.push(
        pipelineIssue('pipeline.missing_stage', 'A required stage is absent.', {
          stage: id,
          parameter: id,
        }),
      );
    }
  }
  if (issues.length > 0) return fail(null, issues);

  const presentIds = STAGE_IDS.filter(
    (id) => stagesRecord[id] !== undefined && stagesRecord[id] !== null,
  );
  const validatedParams = new Map<StageId, unknown>();
  for (const id of presentIds) {
    if (registry.value[id] === undefined) {
      issues.push(
        pipelineIssue('pipeline.unregistered_stage', 'No stage implementation is registered.', {
          stage: id,
          parameter: id,
        }),
      );
      continue;
    }
    const stage = registry.value[id] as PipelineStage;
    const validation = stage.validate(stagesRecord[id]);
    if (!validation.ok) {
      issues.push(...withStage(validation.issues, id));
      continue;
    }
    validatedParams.set(id, validation.value);
    for (const required of stage.requires) {
      if (!presentIds.includes(required) || STAGE_IDS.indexOf(required) > STAGE_IDS.indexOf(id)) {
        issues.push(
          pipelineIssue(
            'pipeline.stage_requires',
            'Stage prerequisite is absent or out of order.',
            { stage: id, parameter: `requires.${required}` },
          ),
        );
      }
    }
  }
  if (issues.length > 0) return fail(issues[0]?.context.stage ?? null, issues);

  const records: StageRunRecord[] = [];
  const carriedIssues: PipelineIssue[] = [];
  let current = requestRecord.input;

  for (const id of presentIds) {
    if (context.value.cancelled()) {
      const cancelledIssue = pipelineIssue(
        'pipeline.cancelled',
        'Pipeline cancelled before stage.',
        { stage: id },
      );
      return {
        status: 'cancelled',
        state: { kind: 'cancelled', at: id },
        at: id,
        stages: records,
        issues: [...carriedIssues, cancelledIssue],
      };
    }

    const stage = registry.value[id] as PipelineStage;
    const params = validatedParams.get(id);
    const estimateIssuesFound = estimateIssues(
      stage.estimate(params, current),
      context.value.limits,
      id,
    );
    if (hasPipelineError(estimateIssuesFound))
      return fail(id, [...carriedIssues, ...estimateIssuesFound]);

    const outcome = stage.run(current, params, makeStageContext(id, context.value));
    if (outcome.status === 'cancelled') {
      return {
        status: 'cancelled',
        state: { kind: 'cancelled', at: id },
        at: id,
        stages: records,
        issues: [
          ...carriedIssues,
          ...withStage(outcome.issues, id),
          pipelineIssue('pipeline.cancelled', 'Stage cancelled.', { stage: id }),
        ],
      };
    }
    if (outcome.status === 'rejected' || hasPipelineError(outcome.issues)) {
      return fail(id, [...carriedIssues, ...withStage(outcome.issues, id)]);
    }

    const output = stage.validateOutput(outcome.value);
    if (!output.ok) {
      return fail(id, [
        ...carriedIssues,
        ...withStage(output.issues, id),
        pipelineIssue('pipeline.output_invalid', 'Stage output failed validation.', { stage: id }),
      ]);
    }

    if (context.value.cancelled()) {
      return {
        status: 'cancelled',
        state: { kind: 'cancelled', at: id },
        at: id,
        stages: records,
        issues: [
          ...carriedIssues,
          pipelineIssue('pipeline.cancelled', 'Pipeline cancelled after stage.', { stage: id }),
        ],
      };
    }

    current = output.value;
    records.push({ stage: id, version: stage.version, index: records.length });
    carriedIssues.push(...withStage(outcome.issues, id));
  }

  return {
    status: 'succeeded',
    state: { kind: 'succeeded', value: current },
    value: current,
    stages: records,
    issues: carriedIssues,
  };
}
