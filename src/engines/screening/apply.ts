/**
 * Adapts separated ink planes to the existing halftone screening pipeline.
 *
 * No AM algorithm is reimplemented here. Coverage planes become explicit
 * `MaskSource`s; every raster, cell geometry, TRC, limit and canonical snapshot
 * is produced by `assembleScreeningResult`.
 */
import { asRecord, clamp01, isFiniteNumber } from '../_shared/numeric/guards';
import { emitOperation, type OperationProgress } from '../_shared/progress';
import { hashCanonical } from '../halftone/canonical';
import type { InkChannel, ProductionProfile } from '../halftone/contracts/profile';
import type { ContinuousToneInput } from '../halftone/contracts/request';
import type { CompletedResult, ScreeningResult } from '../halftone/contracts/result';
import { CANONICALISATION_VERSION, type MaskSource } from '../halftone/contracts/separation';
import type { ResourceLimits } from '../pipeline/contracts/stage';
import { assembleScreeningResult } from '../halftone/result';
import { screeningIssue, type ScreeningIssue, type ScreeningParams } from './contracts';

export interface ScreeningOptions {
  readonly limits?: ResourceLimits;
  readonly cancelled?: () => boolean;
}

export interface ScreeningSuccess {
  readonly status: 'applied';
  readonly result: CompletedResult;
  /** The separation result that produced the mask sources, passed through for preview. */
  readonly separation: unknown;
  readonly issues: readonly ScreeningIssue[];
}

export type ScreeningOutcome =
  | ScreeningSuccess
  | { readonly status: 'rejected'; readonly issues: readonly ScreeningIssue[] }
  | { readonly status: 'cancelled'; readonly issues: readonly ScreeningIssue[] };

interface Plane {
  readonly id: string;
  readonly inkName: string;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint16Array | Float32Array;
}

function reject(
  code: Parameters<typeof screeningIssue>[0],
  message: string,
  operation: string,
): ScreeningOutcome {
  return { status: 'rejected', issues: [screeningIssue(code, message, { operation })] };
}

function readPlanes(value: unknown): Plane[] | null {
  const record = asRecord(value);
  const raw = record?.planes;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const planes: Plane[] = [];
  for (const item of raw) {
    const plane = asRecord(item);
    if (
      plane === undefined ||
      typeof plane.id !== 'string' ||
      !isFiniteNumber(plane.width) ||
      !isFiniteNumber(plane.height) ||
      !ArrayBuffer.isView(plane.data)
    ) {
      return null;
    }
    planes.push({
      id: plane.id,
      inkName: typeof plane.inkName === 'string' ? plane.inkName : plane.id,
      width: plane.width,
      height: plane.height,
      data: plane.data as Uint8Array | Uint16Array | Float32Array,
    });
  }
  return planes;
}

function toCoverage(plane: Plane): Uint8Array {
  const data = new Uint8Array(plane.width * plane.height);
  for (let index = 0; index < data.length; index += 1) {
    const value = plane.data[index] ?? 0;
    const normalised =
      plane.data instanceof Uint16Array
        ? value / 65535
        : plane.data instanceof Float32Array
          ? clamp01(value)
          : clamp01(value / 255);
    data[index] = Math.floor(normalised * 255 + 0.5);
  }
  return data;
}

/** Converts separation planes into an explicit halftone request. */
export function applyScreening(
  input: unknown,
  params: ScreeningParams,
  options?: ScreeningOptions,
  onOperation?: OperationProgress,
): ScreeningOutcome {
  const planes = readPlanes(input);
  if (planes === null) {
    return reject(
      'screening.invalid_separation',
      'Screening needs separated planes.',
      'separation',
    );
  }
  const { width, height } = planes[0]!;
  if (planes.some((plane) => plane.width !== width || plane.height !== height)) {
    return reject(
      'screening.invalid_separation',
      'Every separated plane must share one canvas.',
      'separation',
    );
  }

  const byId = new Map(planes.map((plane) => [plane.id, plane]));
  for (const channel of params.channels) {
    if (!byId.has(channel.channelId)) {
      return reject(
        'screening.channel_mismatch',
        `No separated plane for channel ${channel.channelId}.`,
        'channels',
      );
    }
  }

  const pixels = width * height;
  const outputBytes = pixels * params.channels.length;
  const inputBytes = planes.reduce((total, plane) => total + plane.data.byteLength, 0);
  if (options?.limits !== undefined) {
    const { maxPixels, maxMemoryBytes } = options.limits;
    if (
      !isFiniteNumber(maxPixels) ||
      !isFiniteNumber(maxMemoryBytes) ||
      pixels > maxPixels ||
      inputBytes + outputBytes > maxMemoryBytes
    ) {
      return reject(
        'screening.limit_exceeded',
        'Screening resource estimate exceeds the declared limits.',
        'resources',
      );
    }
  }

  emitOperation(onOperation, 'mask-conversion', 0);
  const maskSources: MaskSource[] = planes.map((plane) => ({
    channelId: plane.id,
    identity: `${params.profileId}:${plane.id}:${width}x${height}:${plane.data.BYTES_PER_ELEMENT}`,
    width,
    height,
    data: toCoverage(plane),
  }));

  const channels: InkChannel[] = params.channels.map((channel) => ({
    id: channel.channelId,
    role: byId.get(channel.channelId)?.inkName ?? channel.channelId,
    dataKind: 'mask',
    screening: {
      method: 'am',
      frequency: channel.lpi,
      angle: channel.angle,
      dotShape: channel.dotShape,
    },
    ...(channel.trc !== null ? { trc: channel.trc } : {}),
    ...(channel.limits !== null ? { limits: channel.limits } : {}),
  }));

  // A mask-only profile still needs a declared separation for snapshot
  // capture. An empty linear-mixing matrix is the honest identity declaration:
  // no tone channels and no invented coefficients. All coverage comes from
  // the explicit mask sources.
  const profile: ProductionProfile = {
    id: params.profileId,
    version: params.profileVersion,
    processKind: params.processKind,
    channels,
    separation: {
      mode: 'linear-mixing',
      identity: {
        id: `separation:${params.profileId}`,
        version: params.profileVersion,
        type: 'linear-mixing',
        parameterHash: hashCanonical({
          profileId: params.profileId,
          profileVersion: params.profileVersion,
          channelIds: planes.map((plane) => plane.id),
        }),
        hashAlgorithm: 'sha256',
        canonicalisationVersion: CANONICALISATION_VERSION,
      },
      matrix: [],
    },
  };

  // The envelope exists only for the halftone input gate and canvas geometry.
  // Actual ink coverage comes exclusively from the explicit mask sources.
  const continuousInput: ContinuousToneInput = {
    width,
    height,
    ppi: params.ppi,
    bitDepth: 8,
    layout: 'grayscale',
    data: new Uint8Array(pixels),
  };

  emitOperation(onOperation, 'mask-conversion', 1);
  emitOperation(onOperation, 'assemble', 0);
  const result: ScreeningResult = assembleScreeningResult({
    request: {
      input: continuousInput,
      profile,
      output: { dpi: params.dpi },
      ...(params.preview !== null ? { preview: params.preview } : {}),
    },
    maskSources,
    isCancelled: options?.cancelled,
  });

  if (result.status === 'cancelled') {
    return {
      status: 'cancelled',
      issues: [
        screeningIssue('screening.cancelled', 'Screening cancelled.', {
          operation: 'cancellation',
        }),
      ],
    };
  }
  if (result.status === 'rejected') {
    return {
      status: 'rejected',
      issues: result.issues.map((issue) =>
        screeningIssue('screening.screening_failed', issue.message, {
          operation:
            typeof issue.context.parameter === 'string' ? issue.context.parameter : 'halftone',
          parameter: issue.context.parameter,
          expected: issue.context.expected,
          details: { halftoneCode: issue.code, ...(issue.context.details ?? {}) },
        }),
      ),
    };
  }
  emitOperation(onOperation, 'assemble', 1);
  return { status: 'applied', result, separation: input, issues: [] };
}
