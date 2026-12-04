/**
 * Public seam of the sharpening engine.
 *
 * Pure and host-free. No Photoshop or UXP dependency, no ink screening or
 * trapping, no reconstruction of Pipeline Core, Preparation, Colour Science
 * or Grading.
 */
export * from './contracts';
export * from './blur';
export * from './usm';
export { edgeMask } from './masks';
export * from './halo';
export * from './apply';
export { sharpeningStage, toPipelineIssue } from './stages';
