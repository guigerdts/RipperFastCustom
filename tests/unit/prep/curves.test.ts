import { describe, expect, it } from 'vitest';
import {
  createRasterSurface,
  type RasterSurface,
} from '../../../src/engines/_shared/raster/surface';
import { applyCurves } from '../../../src/engines/prep/curves';

function surface(values: readonly number[]): RasterSurface {
  const created = createRasterSurface({
    width: 1,
    height: 1,
    channels: values.length,
    format: 'u8',
    layout: 'chunky',
    data: new Uint8Array(values),
  });
  if (!created.ok) throw new Error('invalid fixture');
  return created.surface;
}

describe('image preparation curves', () => {
  it('interpolates monotone control points linearly without overshoot', () => {
    const result = applyCurves(surface([64]), {
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 1 },
        { x: 1, y: 1 },
      ],
    });

    expect(result.status).toBe('applied');
    if (result.status !== 'applied') return;
    expect(Array.from(result.surface.data as Uint8Array)).toEqual([128]);
  });

  it('rejects non-monotone output control points', () => {
    const result = applyCurves(surface([64]), {
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 1 },
        { x: 1, y: 0.5 },
      ],
    });

    expect(result.status).toBe('rejected');
    if (result.status !== 'rejected') return;
    expect(result.issues[0]?.context.operation).toBe('curves');
  });

  it('rejects control points outside [0,1]', () => {
    const result = applyCurves(surface([64]), {
      points: [
        { x: -0.1, y: 0 },
        { x: 1, y: 1 },
      ],
    });
    expect(result.status).toBe('rejected');
  });
});
