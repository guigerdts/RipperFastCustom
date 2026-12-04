/**
 * Applies explicit Colour Science v2 operations to a canonical surface.
 *
 * The stage owns ordering and materialisation policy only; every colour
 * transformation is delegated to the existing engine. No host, no ICC, no
 * reimplementation of a conversion.
 */
import {
  createRasterSurface,
  readNormalized,
  writeNormalized,
  writeSample,
  type RasterSurface,
} from '../../_shared/raster/surface';
import { isFiniteNumber } from '../../_shared/numeric/guards';
import { emitOperation, type OperationProgress } from '../../_shared/progress';
import { readColorFromSurface } from '../adapters/surface';
import type { ColorValue, GamutPolicy, RgbColor } from '../contracts/color';
import { convertColor } from '../conversion';
import { balanceColor } from '../operations/balance';
import { toMonochrome } from '../operations/mono';
import { srgbDecode, srgbEncode } from '../spaces/srgb';
import type { Issue } from '../contracts/issue';
import { pipelineIssue, type PipelineIssue } from '../../pipeline/contracts/issue';
import type { ColorStageParams } from './contracts';
import { colorIssue } from './issues';

type Triple = readonly [number, number, number];
type Carrier =
  | { readonly kind: 'rgb'; readonly values: Triple }
  | { readonly kind: 'extended-device'; readonly values: Triple }
  | { readonly kind: 'extended-linear'; readonly values: Triple };

export type ColorStageResult =
  | {
      readonly status: 'applied';
      readonly surface: RasterSurface;
      readonly issues: readonly PipelineIssue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly PipelineIssue[] };

function carrierOf(value: unknown): Carrier | null {
  const record = value as {
    readonly space?: unknown;
    readonly r?: unknown;
    readonly g?: unknown;
    readonly b?: unknown;
  } | null;
  if (record === null || typeof record !== 'object') return null;
  const values: Triple = [record.r as number, record.g as number, record.b as number];
  if (!values.every(isFiniteNumber)) return null;
  if (record.space === 'rgb') return { kind: 'rgb', values };
  if (record.space === 'rgb-extended') return { kind: 'extended-device', values };
  if (record.space === 'rgb-linear-extended') return { kind: 'extended-linear', values };
  return null;
}

function failure(operation: string, message: string): ColorStageResult {
  return {
    status: 'rejected',
    issues: [pipelineIssue('pipeline.stage_failed', message, { details: { operation } })],
  };
}

function collect(issues: readonly Issue[], operation: string): readonly PipelineIssue[] {
  return issues.map((issue) => colorIssue(issue, operation));
}

function clampTriple(values: Triple): Triple {
  return values.map((value) => (value < 0 ? 0 : value > 1 ? 1 : value)) as unknown as Triple;
}

/** Resolves a carrier to RGB values an operation can consume. */
function asOperationRgb(
  value: unknown,
  policy: GamutPolicy,
  operation: string,
): { color?: RgbColor; issues: readonly PipelineIssue[] } {
  const carrier = carrierOf(value);
  if (carrier === null)
    return {
      issues: [
        pipelineIssue('pipeline.stage_failed', 'Colour value is not an RGB carrier.', {
          details: { operation },
        }),
      ],
    };
  if (carrier.kind === 'rgb')
    return {
      color: { space: 'rgb', r: carrier.values[0], g: carrier.values[1], b: carrier.values[2] },
      issues: [],
    };
  if (policy.mode === 'reject')
    return {
      issues: [
        pipelineIssue(
          'pipeline.stage_failed',
          'Extended colour cannot be materialized with reject.',
          { details: { operation } },
        ),
      ],
    };
  const values = policy.mode === 'preserve-f32' ? carrier.values : clampTriple(carrier.values);
  return { color: { space: 'rgb', r: values[0], g: values[1], b: values[2] }, issues: [] };
}

/** Resolves a carrier into the declared destination representation. */
function resolveFinal(
  value: unknown,
  params: ColorStageParams,
  format: RasterSurface['format'],
  operation: string,
): { values: Triple; raw: boolean } | { issues: readonly PipelineIssue[] } {
  const carrier = carrierOf(value);
  if (carrier === null)
    return {
      issues: [
        pipelineIssue('pipeline.stage_failed', 'Colour value is not an RGB carrier.', {
          details: { operation },
        }),
      ],
    };
  const toTarget = (values: Triple): Triple => {
    if (params.targetSpace === 'srgb') return values;
    return values.map((v) => srgbDecode(v)) as unknown as Triple;
  };

  if (carrier.kind === 'rgb') return { values: toTarget(carrier.values), raw: false };
  if (params.gamut.mode === 'reject') {
    return {
      issues: [
        pipelineIssue(
          'pipeline.stage_failed',
          'Extended colour cannot be materialized with reject.',
          { details: { operation } },
        ),
      ],
    };
  }
  if (params.gamut.mode === 'preserve-f32') {
    if (format !== 'f32')
      return {
        issues: [
          pipelineIssue('pipeline.stage_failed', 'preserve-f32 requires an f32 target.', {
            details: { operation },
          }),
        ],
      };
    if (carrier.kind === 'extended-linear' && params.targetSpace !== 'rgb-linear') {
      return {
        issues: [
          pipelineIssue(
            'pipeline.stage_failed',
            'Extended linear colour cannot be preserved as sRGB.',
            { details: { operation } },
          ),
        ],
      };
    }
    if (carrier.kind === 'extended-device' && params.targetSpace !== 'srgb') {
      return {
        issues: [
          pipelineIssue(
            'pipeline.stage_failed',
            'Extended device colour must be preserved as sRGB.',
            { details: { operation } },
          ),
        ],
      };
    }
    return { values: carrier.values, raw: true };
  }

  const clamped = clampTriple(carrier.values);
  if (carrier.kind === 'extended-linear' && params.targetSpace === 'srgb') {
    return { values: clamped.map((v) => srgbEncode(v)) as unknown as Triple, raw: false };
  }
  return { values: toTarget(clamped), raw: false };
}

function createOutput(source: RasterSurface): RasterSurface {
  const created = createRasterSurface({
    width: source.width,
    height: source.height,
    channels: source.channels,
    format: source.format,
    layout: source.layout,
    data:
      source.format === 'u8'
        ? new Uint8Array(source.data.length)
        : source.format === 'u16'
          ? new Uint16Array(source.data.length)
          : new Float32Array(source.data.length),
  });
  if (!created.ok) throw new Error(created.issues[0]?.message ?? 'invalid surface');
  return created.surface;
}

/** Applies conversion → mono → balance to every pixel, deterministically. */
export function applyColorStage(
  input: unknown,
  params: ColorStageParams,
  onOperation?: OperationProgress,
): ColorStageResult {
  const created = createRasterSurface(input);
  if (!created.ok) return failure('color', 'Colour stage needs a valid surface.');
  const source = created.surface;
  if (source.channels < 3)
    return failure('color', 'Colour stage needs at least three RGB channels.');

  let output: RasterSurface;
  try {
    output = createOutput(source);
  } catch {
    return failure('color', 'Destination surface could not be created.');
  }
  const issues: PipelineIssue[] = [];
  const operations: string[] = [];
  if (params.conversion !== null) operations.push('conversion');
  if (params.mono !== null) operations.push('mono');
  if (params.balance !== null) operations.push('balance');
  operations.push('materialization');
  for (const operation of operations) emitOperation(onOperation, operation, 0);

  for (let y = 0; y < source.height; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      const read = readColorFromSurface(source, params.sourceSpace, x, y);
      if (read.status !== 'read') return failure('color', 'Source pixel could not be read as RGB.');

      let current: unknown = read.color;
      let lastOperation = 'color';

      if (params.conversion !== null) {
        lastOperation = 'conversion';
        const converted = convertColor({
          source: current as ColorValue,
          target: params.conversion.target,
        });
        if (converted.status === 'rejected')
          return { status: 'rejected', issues: collect(converted.issues, 'conversion') };
        current = converted.status === 'out-of-gamut' ? converted.extended : converted.color;
        if (params.conversion.target !== 'rgb' && carrierOf(current) === null) {
          const back = convertColor({ source: current as ColorValue, target: 'rgb' });
          if (back.status === 'rejected')
            return { status: 'rejected', issues: collect(back.issues, 'conversion') };
          current = back.status === 'out-of-gamut' ? back.extended : back.color;
        }
      }

      if (params.mono !== null) {
        lastOperation = 'mono';
        const rgb = asOperationRgb(current, params.gamut, 'mono');
        issues.push(...rgb.issues);
        if (rgb.color === undefined) return { status: 'rejected', issues };
        const result = toMonochrome(rgb.color, params.mono);
        if (result.status === 'rejected')
          return { status: 'rejected', issues: [...issues, ...collect(result.issues, 'mono')] };
        current = result.status === 'out-of-gamut' ? result.extended : result.color;
      }

      if (params.balance !== null) {
        lastOperation = 'balance';
        const rgb = asOperationRgb(current, params.gamut, 'balance');
        issues.push(...rgb.issues);
        if (rgb.color === undefined) return { status: 'rejected', issues };
        const result = balanceColor(rgb.color, params.balance);
        if (result.status === 'rejected')
          return { status: 'rejected', issues: [...issues, ...collect(result.issues, 'balance')] };
        current = result.status === 'out-of-gamut' ? result.extended : result.color;
      }

      const resolved = resolveFinal(current, params, source.format, lastOperation);
      if ('issues' in resolved)
        return { status: 'rejected', issues: [...issues, ...resolved.issues] };
      for (let channel = 0; channel < 3; channel += 1) {
        if (resolved.raw) writeSample(output, x, y, channel, resolved.values[channel] ?? 0);
        else writeNormalized(output, x, y, channel, resolved.values[channel] ?? 0);
      }
      if (source.channels === 4) {
        writeNormalized(output, x, y, 3, readNormalized(source, x, y, 3));
      }
    }
  }

  for (const operation of operations) emitOperation(onOperation, operation, 1);
  return { status: 'applied', surface: output, issues };
}
