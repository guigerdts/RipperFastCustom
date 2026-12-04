import { describe, expect, it } from 'vitest';
import { applyScreening } from '../../../src/engines/screening/apply';
import { outputStage, parseOutputParams } from '../../../src/engines/workflow/output';

function screening(wrap = true) {
  const plane = new Uint8Array(16 * 16).fill(128);
  const separated = {
    status: 'applied',
    planes: [
      {
        id: 'c',
        inkName: 'cyan',
        kind: 'process',
        width: 16,
        height: 16,
        format: 'u8',
        data: plane,
      },
    ],
    coverage: {},
    limits: null,
    transforms: [],
    traps: [],
    issues: [],
  };
  const screened = applyScreening(separated, {
    profileId: 'p',
    profileVersion: '1',
    processKind: 'screen-printing',
    dpi: 300,
    ppi: 300,
    preview: null,
    channels: [
      {
        channelId: 'c',
        method: 'am',
        lpi: 55,
        angle: 15,
        dotShape: 'round',
        trc: null,
        limits: null,
      },
    ],
  });
  if (screened.status !== 'applied') throw new Error('screening failed');
  return wrap
    ? { kind: 'screening', result: screened.result, separation: separated }
    : screened.result;
}

const ctx = {
  cancelled: () => false,
  progress: () => undefined,
  limits: { maxPixels: 1000, maxMemoryBytes: 100000 },
  trace: () => undefined,
};

describe('output stage', () => {
  it('declares id, prerequisite and validates preview/production params', () => {
    expect(outputStage.id).toBe('output');
    expect(outputStage.requires).toEqual(['screening']);
    expect(parseOutputParams({ mode: 'production', previewResolution: null }).ok).toBe(true);
    expect(
      parseOutputParams({ mode: 'preview', previewResolution: { width: 8, height: 8 } }).ok,
    ).toBe(true);
    expect(parseOutputParams({ mode: 'preview', previewResolution: null }).ok).toBe(false);
    expect(
      parseOutputParams({ mode: 'production', previewResolution: { width: 8, height: 8 } }).ok,
    ).toBe(false);
  });

  it('accepts a production run and rejects preview resolution outside the canvas', () => {
    const validated = outputStage.validate({ mode: 'production', previewResolution: null });
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    const outcome = outputStage.run(screening(), validated.value, ctx);
    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(outputStage.validateOutput(outcome.value).ok).toBe(true);

    const tooLarge = outputStage.validate({
      mode: 'preview',
      previewResolution: { width: 64, height: 64 },
    });
    if (!tooLarge.ok) return;
    expect(outputStage.run(screening(), tooLarge.value, ctx).status).toBe('rejected');
  });

  it('never accepts a preview as production output', () => {
    const separated = {
      status: 'applied',
      planes: [
        {
          id: 'c',
          inkName: 'cyan',
          kind: 'process',
          width: 16,
          height: 16,
          format: 'u8',
          data: new Uint8Array(16 * 16).fill(128),
        },
      ],
      coverage: {},
      limits: null,
      transforms: [],
      traps: [],
      issues: [],
    };
    const screened = applyScreening(separated, {
      profileId: 'p',
      profileVersion: '1',
      processKind: 'screen-printing',
      dpi: 300,
      ppi: 300,
      preview: { mode: 'divisor', divisor: 2 },
      channels: [
        {
          channelId: 'c',
          method: 'am',
          lpi: 55,
          angle: 15,
          dotShape: 'round',
          trc: null,
          limits: null,
        },
      ],
    });
    expect(screened.status).toBe('applied');
    if (screened.status !== 'applied') return;
    const value = { kind: 'screening', result: screened.result, separation: separated };
    const production = outputStage.validate({ mode: 'production', previewResolution: null });
    if (!production.ok) return;
    const outcome = outputStage.run(value, production.value, ctx);
    expect(outcome.status).toBe('rejected');
    if (outcome.status !== 'rejected') return;
    expect(outcome.issues.some((issue) => issue.message.includes('preview'))).toBe(true);
  });

  it('rejects a tampered snapshot and a non-completed input', () => {
    const validated = outputStage.validate({ mode: 'production', previewResolution: null });
    if (!validated.ok) return;
    const value = screening() as { result: { snapshot: { hash: string } }; separation: unknown };
    const tampered = {
      kind: 'screening',
      result: { ...value.result, snapshot: { ...value.result.snapshot, hash: '0'.repeat(64) } },
      separation: value.separation,
    };
    expect(outputStage.run(tampered, validated.value, ctx).status).toBe('rejected');
    expect(
      outputStage.run({ kind: 'screening', result: { status: 'rejected' } }, validated.value, ctx)
        .status,
    ).toBe('rejected');
  });
});
