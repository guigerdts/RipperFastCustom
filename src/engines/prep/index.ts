/**
 * Image Preparation engine. Pure operations over RasterSurface plus pipeline
 * stage adapters. No host, no UXP, no profile persistence.
 */
export * from './contracts/operations';
export * from './contracts/issue';
export { applyLevels, parseLevels } from './levels';
export { applyCurves, parseCurves } from './curves';
export { applySelection, applyBackgroundRemoval, parseSelection, parseCleanup } from './selection';
export { cleanupAlpha, parseAlpha } from './alpha';
export { applyPreparation, validatePreparationParams } from './compose';
export { intakeStage, preparationStage } from './stages';
