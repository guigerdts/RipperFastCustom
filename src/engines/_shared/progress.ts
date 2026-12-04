/**
 * Operation-level progress emitted by engines.
 *
 * Stage-level progress remains owned by Pipeline Core and is unchanged. An
 * engine reports only the operations it actually runs, with `fraction: 0` at
 * entry and `fraction: 1` at completion. The callback is injected by the stage
 * adapter, so engines stay pure and host-free.
 */
export interface OperationProgressEvent {
  readonly operation: string;
  readonly fraction: 0 | 1;
}

export type OperationProgress = (event: OperationProgressEvent) => void;

export function emitOperation(
  onOperation: OperationProgress | undefined,
  operation: string,
  fraction: 0 | 1,
): void {
  onOperation?.({ operation, fraction });
}
