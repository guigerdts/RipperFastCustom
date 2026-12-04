/** Canonical stage registry helpers. No stage implementation lives here. */
import { asRecord } from '../_shared/numeric/guards';
import type { StageRegistry } from './contracts/pipeline';
import { isStageId, STAGE_IDS, type StageId } from './contracts/stage';

export { isStageId };

/** Copies the caller's stage map; the caller's object is never mutated. */
export function createStageRegistry(input: unknown): StageRegistry {
  const record = asRecord(input);
  if (record === undefined) return {};

  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (isStageId(key)) copy[key] = record[key];
  }
  return copy as StageRegistry;
}

/** Present stages in canonical order, never in insertion order. */
export function presentStageIds(registry: StageRegistry): readonly StageId[] {
  return STAGE_IDS.filter((id) => registry[id] !== undefined);
}
