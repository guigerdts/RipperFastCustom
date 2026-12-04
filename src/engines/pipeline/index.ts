/**
 * Public seam of the pure pipeline engine.
 *
 * Consumers register stages and inject side concerns; the core owns only
 * ordering, validation, cancellation and diagnostics. No host SDK is imported.
 */
export * from './contracts/stage';
export * from './contracts/pipeline';
export * from './contracts/issue';
export { createStageRegistry, presentStageIds } from './registry';
export { runPipeline } from './orchestrator';
