/** Fixed-shape preparation configuration. All fields are explicit. */
import type { RgbColor } from '../../color/contracts/color';
import type { BoundaryPolicy } from '../../morphology/contracts/mask';
import type { RasterSurface } from '../../_shared/raster/surface';
import type { PrepIssue } from './issue';

export interface LevelsParams {
  readonly inputBlack: number;
  readonly inputWhite: number;
  readonly gamma: number;
  readonly outputBlack: number;
  readonly outputWhite: number;
  readonly shadowLift?: number;
  readonly highlightRolloff?: number;
}

export interface CurvePoint {
  readonly x: number;
  readonly y: number;
}

export interface CurvesParams {
  readonly points: readonly CurvePoint[];
}

export interface SelectionParams {
  readonly space: 'lab' | 'hsb';
  readonly target: RgbColor;
  readonly tolerance: number;
}

export interface CleanupParams {
  readonly operation: 'erode' | 'dilate' | 'outline';
  readonly radiusPx: number;
  readonly outside?: BoundaryPolicy;
}

export interface BackgroundRemovalParams {
  readonly selection: SelectionParams;
  readonly cleanup: CleanupParams;
}

export interface AlphaParams {
  readonly threshold: number;
  readonly defringeRadiusPx: number;
}

export interface PreparationParams {
  readonly levels?: LevelsParams | null;
  readonly curves?: CurvesParams | null;
  readonly tonalRange?: null;
  readonly selection?: SelectionParams | null;
  readonly cleanup?: CleanupParams | null;
  readonly alpha?: AlphaParams | null;
}

export type PrepResult =
  | {
      readonly status: 'applied';
      readonly surface: RasterSurface;
      readonly mask?: RasterSurface;
      readonly issues: readonly PrepIssue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly PrepIssue[] };
