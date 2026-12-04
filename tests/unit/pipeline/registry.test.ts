import { describe, expect, it } from 'vitest';
import {
  createStageRegistry,
  isStageId,
  presentStageIds,
} from '../../../src/engines/pipeline/registry';
import type { PipelineStage } from '../../../src/engines/pipeline/contracts/stage';

const stage = (id: PipelineStage['id']): PipelineStage => ({
  id,
  version: 1,
  requires: [],
  validate: () => ({ ok: true, value: undefined }),
  estimate: () => ({ pixels: 0, bytes: 0 }),
  run: () => ({ status: 'accepted', value: undefined, issues: [] }),
  validateOutput: () => ({ ok: true, value: undefined }),
});

describe('stage registry', () => {
  it('narrows stage ids and rejects unknown or non-stage keys', () => {
    expect(isStageId('intake')).toBe(true);
    expect(isStageId('output')).toBe(true);
    expect(isStageId('nope')).toBe(false);
    expect(isStageId(1)).toBe(false);
  });

  it('returns present stages in canonical order regardless of insertion order', () => {
    const registry = createStageRegistry({ output: stage('output'), intake: stage('intake') });

    expect(presentStageIds(registry)).toEqual(['intake', 'output']);
  });

  it('copies the registry without mutating the caller object', () => {
    const input = { intake: stage('intake') };
    Object.freeze(input);
    const registry = createStageRegistry(input);

    expect(registry).not.toBe(input);
    expect(registry.intake).toBe(input.intake);
    expect(Object.keys(registry)).toEqual(['intake']);
  });
});
