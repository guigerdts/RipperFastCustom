/** Reproducible workflow snapshot built from effective config and provenance. */
import { hashCanonical } from '../halftone/canonical';
import { verifySnapshot } from '../halftone/snapshot';
import type { StageId } from '../pipeline/contracts/stage';
import { toJsonValue } from '../_shared/diagnostics/issue';
import type { OutputValue, WorkflowSnapshot } from './contracts';

/** Fails closed when the embedded halftone snapshot cannot verify itself. */
export function createWorkflowSnapshot(
  params: Readonly<Record<string, unknown>>,
  output: OutputValue,
  stageOrder: readonly StageId[],
): WorkflowSnapshot {
  const verified = verifySnapshot(output.snapshot);
  if (!verified.ok) {
    throw new Error(verified.issues.map((issue) => issue.message).join(' '));
  }
  const configHash = hashCanonical(toJsonValue(params));
  const hash = hashCanonical({
    configHash,
    screeningHash: output.snapshot.hash,
    stageOrder: [...stageOrder],
  });
  return {
    hash,
    configHash,
    screeningHash: output.snapshot.hash,
    verified: true,
    stageOrder: [...stageOrder],
  };
}
