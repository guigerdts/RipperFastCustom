/**
 * Public seam of the screening adapter.
 *
 * Pure and host-free. Every AM raster, geometry, TRC, limit and snapshot is
 * produced by the existing halftone engine; no screening algorithm is rebuilt.
 */
export * from './contracts';
export * from './apply';
export { screeningStage, toPipelineIssue } from './stages';
