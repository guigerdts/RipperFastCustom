import { describe, expect, it } from 'vitest';
import {
  create16Options,
  createUxp16Port,
  ensureFullRange16,
  read16Options,
  type Uxp16CreateOptions,
  type Uxp16Host,
  type Uxp16ReadOptions,
} from '../../../src/engines/_shared/raster/uxp16-port';

function fakeHost() {
  const reads: Array<{ chunky?: boolean; fullRange?: boolean }> = [];
  const creates: Array<{ fullRange?: boolean; components: number; colorSpace: string }> = [];
  const host: Uxp16Host = {
    getData: async (options) => {
      reads.push({ ...options });
      return new Uint16Array([65535]);
    },
    createImageDataFromBuffer: async (_buffer, options) => {
      creates.push({ ...options });
      return { ok: true };
    },
  };
  return { host, reads, creates };
}

describe('typed UXP 16-bit port', () => {
  it('supplies fullRange:true on every underlying getData call', async () => {
    const { host, reads } = fakeHost();
    const port = createUxp16Port(host);
    const data = await port.read16(read16Options(false));

    expect(Array.from(data)).toEqual([65535]);
    expect(reads).toEqual([{ chunky: false, fullRange: true }]);
  });

  it('supplies fullRange:true on every underlying createImageDataFromBuffer call', async () => {
    const { host, creates } = fakeHost();
    const port = createUxp16Port(host);
    const buffer = new Uint16Array([0, 65535]);

    await port.create16(buffer, create16Options(2, 1, 1, 'Grayscale', false));

    expect(creates).toEqual([
      {
        width: 2,
        height: 1,
        components: 1,
        colorSpace: 'Grayscale',
        chunky: false,
        fullRange: true,
      },
    ]);
  });

  it('makes an omitted fullRange a compile-time error', () => {
    // @ts-expect-error fullRange:true is required by the port contract
    const omitted: Uxp16ReadOptions = { chunky: true };
    expect(omitted).toBeDefined();
  });

  it('makes fullRange:false a compile-time error', () => {
    const reduced: Uxp16CreateOptions = {
      width: 1,
      height: 1,
      components: 1,
      colorSpace: 'RGB',
      chunky: true,
      // @ts-expect-error only the literal true is accepted
      fullRange: false,
    };
    expect(reduced).toBeDefined();
  });

  it('fails closed for untyped host values at a runtime boundary', () => {
    expect(ensureFullRange16({ fullRange: true, chunky: true })).toEqual({
      fullRange: true,
      chunky: true,
    });
    expect(() => ensureFullRange16({ fullRange: false })).toThrow(/fullRange/);
    expect(() => ensureFullRange16({})).toThrow(/fullRange/);
  });

  it('keeps the compile-time contract separate from host verification', () => {
    // This test proves only the TypeScript contract and the injected fake.
    // No Photoshop session is involved; PS-V remains zero.
    const { host } = fakeHost();
    expect(typeof host.getData).toBe('function');
    expect(typeof host.createImageDataFromBuffer).toBe('function');
  });
});
