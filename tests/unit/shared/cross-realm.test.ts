import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { createRasterSurface } from '../../../src/engines/_shared/raster/surface';

function foreign(expression: string): unknown {
  return vm.runInNewContext(expression);
}

function build(data: unknown, format: 'u8' | 'u16' | 'f32' = 'u8') {
  return createRasterSurface({
    width: 4,
    height: 1,
    channels: 1,
    format,
    layout: 'chunky',
    data,
  });
}

function codes(result: ReturnType<typeof createRasterSurface>): string[] {
  return result.ok ? [] : result.issues.map((issue) => issue.code);
}

describe('cross-realm TypedArray validation', () => {
  it('accepts a Uint8Array created in another realm', () => {
    const data = foreign('new Uint8Array([1,2,3,4])');

    expect(data instanceof Uint8Array).toBe(false);
    expect(build(data).ok).toBe(true);
  });

  it('accepts cross-realm Uint16Array and Float32Array for their declared formats', () => {
    expect(build(foreign('new Uint16Array([1,2,3,4])'), 'u16').ok).toBe(true);
    expect(build(foreign('new Float32Array([1,2,3,4])'), 'f32').ok).toBe(true);
  });

  it('rejects a plain object that merely looks like a buffer', () => {
    expect(codes(build({ length: 4, 0: 1, 1: 2, 2: 3, 3: 4 }))).toContain('surface.format');
  });

  it('rejects a Uint8ClampedArray and a DataView', () => {
    expect(codes(build(new Uint8ClampedArray(4)))).toContain('surface.format');
    expect(codes(build(new DataView(new ArrayBuffer(4))))).toContain('surface.format');
  });

  it('rejects a cross-realm array whose type disagrees with the declared format', () => {
    expect(codes(build(foreign('new Uint8Array([1,2,3,4])'), 'u16'))).toContain('surface.format');
  });

  it('still enforces exact length across realms', () => {
    expect(codes(build(foreign('new Uint8Array([1,2,3])')))).toContain('surface.length');
  });
});
