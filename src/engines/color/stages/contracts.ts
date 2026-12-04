/** Explicit configuration of the colour pipeline stage. */
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import type { SurfaceColorSpace } from '../adapters/surface';
import type { GamutPolicy, ColorSpace } from '../contracts/color';
import { balanceColor, type BalanceParams } from '../operations/balance';
import { toMonochrome, type MonoWeights } from '../operations/mono';
import { pipelineIssue, type PipelineIssue } from '../../pipeline/contracts/issue';

export type ColorConversionTarget = Extract<ColorSpace, 'rgb' | 'xyz' | 'lab' | 'lch' | 'hsb'>;

export interface ColorStageParams {
  readonly sourceSpace: SurfaceColorSpace;
  readonly targetSpace: SurfaceColorSpace;
  readonly conversion: { readonly target: ColorConversionTarget } | null;
  readonly mono: MonoWeights | null;
  readonly balance: BalanceParams | null;
  readonly gamut: GamutPolicy;
}

export type ParsedColorStage =
  { ok: true; value: ColorStageParams } | { ok: false; issues: readonly PipelineIssue[] };

const TARGETS: readonly ColorConversionTarget[] = ['rgb', 'xyz', 'lab', 'lch', 'hsb'];

function invalid(message: string, operation: string): PipelineIssue {
  return pipelineIssue('pipeline.validation_failed', message, {
    details: { operation },
  });
}

function parseGamut(value: unknown): GamutPolicy | null {
  const record = asRecord(value);
  if (record === undefined) return null;
  if (record.mode === 'reject') return { mode: 'reject' };
  if (record.mode === 'clip' && record.acknowledged === true)
    return { mode: 'clip', acknowledged: true };
  if (record.mode === 'preserve-f32') return { mode: 'preserve-f32' };
  return null;
}

/** Validates configuration by reusing the real operations, not duplicate schemas. */
export function parseColorStageParams(value: unknown): ParsedColorStage {
  const record = asRecord(value);
  if (record === undefined) {
    return { ok: false, issues: [invalid('Color params must be an object.', 'color')] };
  }
  const issues: PipelineIssue[] = [];

  const sourceSpace = record.sourceSpace;
  const targetSpace = record.targetSpace;
  if (sourceSpace !== 'srgb' && sourceSpace !== 'rgb-linear') {
    issues.push(invalid('sourceSpace must be srgb or rgb-linear.', 'color'));
  }
  if (targetSpace !== 'srgb' && targetSpace !== 'rgb-linear') {
    issues.push(invalid('targetSpace must be srgb or rgb-linear.', 'color'));
  }

  const conversion = record.conversion;
  let parsedConversion: ColorStageParams['conversion'] = null;
  if (conversion !== undefined && conversion !== null) {
    const conv = asRecord(conversion);
    const target = conv?.target;
    if (typeof target !== 'string' || !TARGETS.includes(target as ColorConversionTarget)) {
      issues.push(invalid('Unsupported colour conversion target.', 'conversion'));
    } else {
      parsedConversion = { target: target as ColorConversionTarget };
    }
  }

  let parsedMono: MonoWeights | null = null;
  if (record.mono !== undefined && record.mono !== null) {
    const check = toMonochrome({ space: 'rgb', r: 0.5, g: 0.5, b: 0.5 }, record.mono);
    if (check.status === 'rejected') {
      issues.push(
        ...check.issues.map((issue) =>
          pipelineIssue('pipeline.validation_failed', issue.message, {
            offendingValue: issue.context.offendingValue,
            parameter: issue.context.parameter,
            details: { operation: 'mono', colorCode: issue.code },
          }),
        ),
      );
    } else {
      parsedMono = record.mono as MonoWeights;
    }
  }

  let parsedBalance: BalanceParams | null = null;
  if (record.balance !== undefined && record.balance !== null) {
    const check = balanceColor({ space: 'rgb', r: 0.5, g: 0.5, b: 0.5 }, record.balance);
    if (check.status === 'rejected') {
      issues.push(
        ...check.issues.map((issue) =>
          pipelineIssue('pipeline.validation_failed', issue.message, {
            offendingValue: issue.context.offendingValue,
            parameter: issue.context.parameter,
            details: { operation: 'balance', colorCode: issue.code },
          }),
        ),
      );
    } else {
      parsedBalance = record.balance as BalanceParams;
    }
  }

  const gamut = parseGamut(record.gamut);
  if (gamut === null)
    issues.push(
      invalid('Gamut policy must be reject, acknowledged clip or preserve-f32.', 'gamut'),
    );

  if (issues.length > 0 || gamut === null) return { ok: false, issues };

  return {
    ok: true,
    value: {
      sourceSpace: sourceSpace as SurfaceColorSpace,
      targetSpace: targetSpace as SurfaceColorSpace,
      conversion: parsedConversion,
      mono: parsedMono,
      balance: parsedBalance,
      gamut,
    },
  };
}

/** Fast numeric validation used by the stage estimate. */
export function isFiniteNumberValue(value: unknown): boolean {
  return isFiniteNumber(value);
}
