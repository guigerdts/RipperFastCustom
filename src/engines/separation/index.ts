/**
 * Public seam of the separation engine.
 *
 * Pure and host-free. No profile invention or persistence, no ICC parsing, no
 * Photoshop integration and no second colour or morphology implementation.
 */
export * from './contracts';
export * from './device';
export * from './channels';
export * from './trapping';
export * from './apply';
export { separationStage, toPipelineIssue } from './stages';
