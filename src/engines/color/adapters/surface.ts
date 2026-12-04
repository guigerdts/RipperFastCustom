/**
 * Colour ⇄ RasterSurface adapter.
 *
 * Colour maths, raster representation and gamut policy stay separate: this
 * module only maps declared colour spaces onto the canonical surface using the
 * shared surface API. It never indexes `data` directly, never treats coverage
 * as a colour, and never applies an implicit gamut policy.
 */
import {
  createRasterSurface,
  readNormalized,
  writeNormalized,
  writeSample,
  type RasterData,
  type RasterSurface,
  type SampleFormat,
  type SampleLayout,
  type SurfaceIssue,
} from '../../_shared/raster/surface';
import { asRecord, isFiniteNumber } from '../../_shared/numeric/guards';
import type { GamutPolicy, RgbColor } from '../contracts/color';
import { createIssue, toJsonValue, type Issue } from '../contracts/issue';
import { validateColorValue } from '../validation';
import { srgbDecode, srgbEncode } from '../spaces/srgb';

export type SurfaceColorSpace = 'srgb' | 'rgb-linear';
export type SurfaceAdapterIssue = Issue | SurfaceIssue;

export interface SurfaceTarget {
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  readonly format: SampleFormat;
  readonly layout: SampleLayout;
  /** Destination representation: encoded sRGB or linear RGB. Never inferred. */
  readonly space: SurfaceColorSpace;
}

export type SurfaceReadResult =
  | {
      readonly status: 'read';
      readonly color: RgbColor;
      readonly issues: readonly SurfaceAdapterIssue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly SurfaceAdapterIssue[] };

export type SurfaceMaterializationResult =
  | {
      readonly status: 'materialized';
      readonly surface: RasterSurface;
      readonly sourceSpace: SurfaceColorSpace;
      readonly sourceCarrier: 'rgb' | 'extended-linear' | 'extended-device';
      readonly targetSpace: SurfaceColorSpace;
      /** Explicit destination encoding; the surface itself stays unlabelled. */
      readonly encoding: 'srgb-encoded' | 'linear';
      readonly policy: GamutPolicy;
      readonly issues: readonly SurfaceAdapterIssue[];
    }
  | { readonly status: 'rejected'; readonly issues: readonly SurfaceAdapterIssue[] };

type Triple = readonly [number, number, number];

function adapterIssue(
  code:
    | 'color.invalid_value'
    | 'color.non_finite_channel'
    | 'color.channel_out_of_range'
    | 'color.gamut_policy_required',
  message: string,
  parameter: string,
  value: unknown,
): Issue {
  return createIssue(code, message, {
    offendingValue: toJsonValue(value),
    expected: 'an explicitly declared colour representation',
    parameter,
  });
}

function rejected(issues: readonly SurfaceAdapterIssue[]): SurfaceReadResult {
  return { status: 'rejected', issues };
}

function allocate(format: unknown): RasterData {
  if (format === 'u16') return new Uint16Array(0);
  if (format === 'f32') return new Float32Array(0);
  return new Uint8Array(0);
}

function newBuffer(format: SampleFormat, length: number): RasterData {
  if (format === 'u8') return new Uint8Array(length);
  if (format === 'u16') return new Uint16Array(length);
  return new Float32Array(length);
}

/** Reads one RGB pixel. `sourceSpace` is mandatory and is never inferred. */
export function readColorFromSurface(
  surface: unknown,
  sourceSpace: unknown,
  x = 0,
  y = 0,
): SurfaceReadResult {
  if (sourceSpace !== 'srgb' && sourceSpace !== 'rgb-linear') {
    return rejected([
      adapterIssue(
        'color.invalid_value',
        'Unknown source colour space.',
        'sourceSpace',
        sourceSpace,
      ),
    ]);
  }

  const parsed = createRasterSurface(surface);
  if (!parsed.ok) return rejected(parsed.issues);
  const source = parsed.surface;
  if (source.channels < 3) {
    return rejected([
      adapterIssue(
        'color.invalid_value',
        'An RGB surface needs at least three channels.',
        'channels',
        source.channels,
      ),
    ]);
  }

  const values = [
    readNormalized(source, x, y, 0),
    readNormalized(source, x, y, 1),
    readNormalized(source, x, y, 2),
  ];
  for (let index = 0; index < 3; index += 1) {
    const value = values[index];
    if (!isFiniteNumber(value)) {
      return rejected([
        adapterIssue(
          'color.non_finite_channel',
          'Surface sample must be finite.',
          `channel.${index}`,
          value,
        ),
      ]);
    }
    if (value < 0 || value > 1) {
      return rejected([
        adapterIssue(
          'color.channel_out_of_range',
          'Surface sample must be in [0, 1].',
          `channel.${index}`,
          value,
        ),
      ]);
    }
  }

  const encode = sourceSpace === 'rgb-linear';
  return {
    status: 'read',
    color: {
      space: 'rgb',
      r: encode ? srgbEncode(values[0] ?? 0) : (values[0] ?? 0),
      g: encode ? srgbEncode(values[1] ?? 0) : (values[1] ?? 0),
      b: encode ? srgbEncode(values[2] ?? 0) : (values[2] ?? 0),
    },
    issues: [],
  };
}

function parsePolicy(
  input: unknown,
): { ok: true; policy: GamutPolicy } | { ok: false; issues: readonly SurfaceAdapterIssue[] } {
  const record = asRecord(input);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        adapterIssue('color.gamut_policy_required', 'A gamut policy is required.', 'policy', input),
      ],
    };
  }
  if (record.mode === 'reject') return { ok: true, policy: { mode: 'reject' } };
  if (record.mode === 'clip') {
    if (record.acknowledged !== true) {
      return {
        ok: false,
        issues: [
          adapterIssue(
            'color.gamut_policy_required',
            'Clip requires acknowledged:true.',
            'policy.acknowledged',
            record.acknowledged,
          ),
        ],
      };
    }
    return { ok: true, policy: { mode: 'clip', acknowledged: true } };
  }
  if (record.mode === 'preserve-f32') return { ok: true, policy: { mode: 'preserve-f32' } };
  return {
    ok: false,
    issues: [
      adapterIssue(
        'color.gamut_policy_required',
        'Unknown gamut policy mode.',
        'policy.mode',
        record.mode,
      ),
    ],
  };
}

function parseColor(
  input: unknown,
):
  | { ok: true; kind: 'srgb' | 'linear' | 'device'; values: Triple }
  | { ok: false; issues: readonly SurfaceAdapterIssue[] } {
  const record = asRecord(input);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        adapterIssue('color.invalid_value', 'A colour value must be an object.', 'color', input),
      ],
    };
  }

  if (record.space === 'rgb') {
    const issues = validateColorValue(record);
    if (issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      kind: 'srgb',
      values: [record.r as number, record.g as number, record.b as number],
    };
  }

  if (record.space === 'rgb-linear-extended' || record.space === 'rgb-extended') {
    const values: Triple = [record.r as number, record.g as number, record.b as number];
    const issues: Issue[] = [];
    for (let index = 0; index < 3; index += 1) {
      const value = values[index];
      if (!isFiniteNumber(value)) {
        issues.push(
          adapterIssue(
            'color.non_finite_channel',
            'Extended RGB component must be finite.',
            `color.${index}`,
            value,
          ),
        );
      }
    }
    if (issues.length > 0) return { ok: false, issues };
    return {
      ok: true,
      kind: record.space === 'rgb-linear-extended' ? 'linear' : 'device',
      values,
    };
  }

  return {
    ok: false,
    issues: [
      adapterIssue(
        'color.invalid_value',
        'Unsupported colour carrier.',
        'color.space',
        record.space,
      ),
    ],
  };
}

function parseTarget(
  input: unknown,
): { ok: true; target: SurfaceTarget } | { ok: false; issues: readonly SurfaceAdapterIssue[] } {
  const record = asRecord(input);
  if (record === undefined) {
    return {
      ok: false,
      issues: [
        adapterIssue('color.invalid_value', 'A surface target must be an object.', 'target', input),
      ],
    };
  }
  if (record.space !== 'srgb' && record.space !== 'rgb-linear') {
    return {
      ok: false,
      issues: [
        adapterIssue(
          'color.invalid_value',
          'Unknown destination colour space.',
          'target.space',
          record.space,
        ),
      ],
    };
  }
  if (record.channels !== 3 && record.channels !== 4) {
    return {
      ok: false,
      issues: [
        adapterIssue(
          'color.invalid_value',
          'An RGB surface target needs three or four channels.',
          'target.channels',
          record.channels,
        ),
      ],
    };
  }

  const descriptor = {
    width: record.width,
    height: record.height,
    channels: record.channels,
    format: record.format,
    layout: record.layout,
    data: allocate(record.format),
  };
  // Reuse the shared validator for every rule except length, which cannot be
  // satisfied by the zero-length probe buffer.
  const probe = createRasterSurface(descriptor);
  if (!probe.ok) {
    const realIssues = probe.issues.filter((issue) => issue.code !== 'surface.length');
    if (realIssues.length > 0) return { ok: false, issues: realIssues };
  }
  const width = record.width as number;
  const height = record.height as number;
  const channels = record.channels as number;
  const format = record.format as SampleFormat;
  const length = width * height * channels;
  const created = createRasterSurface({
    width,
    height,
    channels,
    format,
    layout: record.layout,
    data: newBuffer(format, length),
  });
  if (!created.ok) return { ok: false, issues: created.issues };
  return {
    ok: true,
    target: {
      width,
      height,
      channels,
      format,
      layout: created.surface.layout,
      space: record.space,
    },
  };
}

/** Materializes a colour into a NEW surface under an explicitly declared policy. */
export function materializeColorToSurface(
  color: unknown,
  targetInput: unknown,
  policyInput: unknown,
): SurfaceMaterializationResult {
  const parsedPolicy = parsePolicy(policyInput);
  if (!parsedPolicy.ok) return { status: 'rejected', issues: parsedPolicy.issues };
  const policy = parsedPolicy.policy;

  const parsedColor = parseColor(color);
  if (!parsedColor.ok) return { status: 'rejected', issues: parsedColor.issues };

  const parsedTarget = parseTarget(targetInput);
  if (!parsedTarget.ok) return { status: 'rejected', issues: parsedTarget.issues };
  const { target } = parsedTarget;
  const sourceSpace: SurfaceColorSpace = parsedColor.kind === 'linear' ? 'rgb-linear' : 'srgb';

  if (
    (parsedColor.kind === 'linear' || parsedColor.kind === 'device') &&
    policy.mode === 'reject'
  ) {
    return {
      status: 'rejected',
      issues: [
        adapterIssue(
          'color.gamut_policy_required',
          'Extended RGB cannot be materialized with reject.',
          'policy.mode',
          policy.mode,
        ),
      ],
    };
  }

  const probe = createRasterSurface({
    width: target.width,
    height: target.height,
    channels: target.channels,
    format: target.format,
    layout: target.layout,
    data: allocate(target.format),
  });
  if (!probe.ok && probe.issues.some((issue) => issue.code !== 'surface.length')) {
    return { status: 'rejected', issues: probe.issues };
  }
  const surface = createRasterSurface({
    width: target.width,
    height: target.height,
    channels: target.channels,
    format: target.format,
    layout: target.layout,
    data: newBuffer(target.format, target.width * target.height * target.channels),
  });
  if (!surface.ok) return { status: 'rejected', issues: surface.issues };
  const output = surface.surface;

  let values: Triple = parsedColor.values;
  let writeRaw = false;
  const issues: SurfaceAdapterIssue[] = [];

  if (policy.mode === 'preserve-f32') {
    if (target.format !== 'f32') {
      return {
        status: 'rejected',
        issues: [
          adapterIssue(
            'color.gamut_policy_required',
            'preserve-f32 requires an f32 target.',
            'target.format',
            target.format,
          ),
        ],
      };
    }
    if (parsedColor.kind === 'linear') {
      if (target.space !== 'rgb-linear') {
        return {
          status: 'rejected',
          issues: [
            adapterIssue(
              'color.gamut_policy_required',
              'Extended linear RGB cannot be preserved as sRGB.',
              'target.space',
              target.space,
            ),
          ],
        };
      }
    } else if (parsedColor.kind === 'device') {
      if (target.space !== 'srgb') {
        return {
          status: 'rejected',
          issues: [
            adapterIssue(
              'color.gamut_policy_required',
              'Extended device RGB must be preserved as sRGB codes.',
              'target.space',
              target.space,
            ),
          ],
        };
      }
    } else {
      return {
        status: 'rejected',
        issues: [
          adapterIssue(
            'color.gamut_policy_required',
            'preserve-f32 requires an extended carrier.',
            'color.space',
            'rgb',
          ),
        ],
      };
    }
    writeRaw = true;
    issues.push(
      createIssue('color.gamut_preserved', 'Extended values were preserved without clipping.', {
        expected: target.space,
        parameter: 'policy',
      }),
    );
  } else if (policy.mode === 'clip') {
    const clipped = values.map((value) =>
      value < 0 ? 0 : value > 1 ? 1 : value,
    ) as unknown as Triple;
    if (clipped.some((value, index) => value !== values[index])) {
      issues.push(
        createIssue('color.gamut_exceeded', 'Extended values were clipped.', {
          offendingValue: { r: values[0], g: values[1], b: values[2] },
          expected: '[0, 1]',
          parameter: 'policy',
        }),
      );
    }
    values = clipped;
    if (parsedColor.kind === 'linear') {
      values = values.map((value) =>
        target.space === 'srgb' ? srgbEncode(value) : value,
      ) as unknown as Triple;
    } else if (parsedColor.kind === 'device' && target.space === 'rgb-linear') {
      values = values.map((value) => srgbDecode(value)) as unknown as Triple;
    } else if (parsedColor.kind === 'srgb' && target.space === 'rgb-linear') {
      values = values.map((value) => srgbDecode(value)) as unknown as Triple;
    }
  } else if (parsedColor.kind === 'srgb' && target.space === 'rgb-linear') {
    values = values.map((value) => srgbDecode(value)) as unknown as Triple;
  }

  for (let channel = 0; channel < 3; channel += 1) {
    const value = values[channel] ?? 0;
    if (writeRaw) writeSample(output, 0, 0, channel, value);
    else writeNormalized(output, 0, 0, channel, value);
  }
  if (target.channels === 4) {
    if (writeRaw) writeSample(output, 0, 0, 3, 1);
    else writeNormalized(output, 0, 0, 3, 1);
  }

  return {
    status: 'materialized',
    surface: output,
    sourceSpace,
    sourceCarrier:
      parsedColor.kind === 'srgb'
        ? 'rgb'
        : parsedColor.kind === 'linear'
          ? 'extended-linear'
          : 'extended-device',
    targetSpace: target.space,
    encoding: target.space === 'srgb' ? 'srgb-encoded' : 'linear',
    policy,
    issues,
  };
}
