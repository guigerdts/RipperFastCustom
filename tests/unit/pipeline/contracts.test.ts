import { describe, expect, it } from 'vitest';
import {
  OPTIONAL_STAGE_IDS,
  REQUIRED_STAGE_IDS,
  STAGE_IDS,
} from '../../../src/engines/pipeline/contracts/stage';
import {
  PIPELINE_ISSUE_REGISTRY,
  hasPipelineError,
  pipelineIssue,
} from '../../../src/engines/pipeline/contracts/issue';

describe('pipeline contracts', () => {
  it('declares the canonical stage order', () => {
    expect(STAGE_IDS).toEqual([
      'intake',
      'preparation',
      'color',
      'grading',
      'sharpening',
      'separation',
      'screening',
      'output',
    ]);
  });

  it('separates required from optional stages', () => {
    expect(REQUIRED_STAGE_IDS).toEqual(['intake', 'separation', 'screening', 'output']);
    expect(OPTIONAL_STAGE_IDS).toEqual(['preparation', 'color', 'grading', 'sharpening']);
    expect(STAGE_IDS).toEqual([
      ...REQUIRED_STAGE_IDS.slice(0, 1),
      ...OPTIONAL_STAGE_IDS,
      ...REQUIRED_STAGE_IDS.slice(1),
    ]);
  });

  it('declares every issue code once with a known severity and scope', () => {
    const entries = Object.entries(PIPELINE_ISSUE_REGISTRY);
    expect(entries.length).toBe(new Set(Object.keys(PIPELINE_ISSUE_REGISTRY)).size);
    for (const [, definition] of entries) {
      expect(['error', 'warning', 'info']).toContain(definition.severity);
      expect(definition.scope).toBe('pipeline');
    }
  });

  it('builds a stage-scoped issue without duplicating diagnostic primitives', () => {
    const issue = pipelineIssue('pipeline.stage_failed', 'Stage failed.', {
      stage: 'color',
      offendingValue: 'bad',
      expected: 'valid params',
    });

    expect(issue.code).toBe('pipeline.stage_failed');
    expect(issue.severity).toBe('error');
    expect(issue.context.stage).toBe('color');
    expect(issue.context.offendingValue).toBe('bad');
  });

  it('uses shared outcome semantics', () => {
    expect(hasPipelineError([pipelineIssue('pipeline.stage_failed', 'failed')])).toBe(true);
    expect(hasPipelineError([])).toBe(false);
  });
});
