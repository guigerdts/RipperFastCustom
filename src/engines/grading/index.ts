/**
 * Public seam of the grading engine.
 *
 * Pure and host-free: no Photoshop, no ICC, no dependency on halftone or on the
 * pipeline orchestrator. Consumers import from this barrel only.
 */
export * from './contracts';
export * from './gradient';
export { applyTone, applyGradingCurve } from './tone';
export * from './apply';
export { gradingStage, toPipelineIssue } from './stages';
