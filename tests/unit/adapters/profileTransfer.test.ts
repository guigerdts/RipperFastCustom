import { describe, expect, it } from 'vitest';
import { createUxpProfileTransfer } from '../../../src/adapters/photoshop/profileTransfer';
import type { ModuleLoader } from '../../../src/adapters/runtime/moduleLoader';

function loaderFor(value: unknown): ModuleLoader {
  return () => value;
}

interface FakeFile {
  readonly name: string;
  content: string;
  readonly readFails?: boolean;
  readonly writeFails?: boolean;
}

function fakeFile(file: FakeFile) {
  return {
    name: file.name,
    read: async () => {
      if (file.readFails === true) throw new Error('read failed');
      return file.content;
    },
    write: async (contents: string) => {
      if (file.writeFails === true) throw new Error('write failed');
      file.content = contents;
    },
  };
}

function fakeUxp(options: {
  readonly opening?: () => Promise<unknown>;
  readonly saving?: () => Promise<unknown>;
}) {
  const localFileSystem: Record<string, unknown> = {};
  if (options.opening !== undefined) localFileSystem['getFileForOpening'] = options.opening;
  if (options.saving !== undefined) localFileSystem['getFileForSaving'] = options.saving;
  return { storage: { localFileSystem } };
}

describe('createUxpProfileTransfer', () => {
  it('returns null when the runtime exposes no file system', () => {
    expect(createUxpProfileTransfer(loaderFor({}))).toBeNull();
    expect(createUxpProfileTransfer(loaderFor({ storage: {} }))).toBeNull();
    expect(
      createUxpProfileTransfer(
        loaderFor({ storage: { localFileSystem: { getFileForOpening: 1 } } }),
      ),
    ).toBeNull();
  });

  it('returns null when the loader itself fails', () => {
    const loader: ModuleLoader = () => {
      throw new Error('no require');
    };
    expect(createUxpProfileTransfer(loader)).toBeNull();
  });

  it('reports a cancelled open when the picker returns nothing', async () => {
    const transfer = createUxpProfileTransfer(loaderFor(fakeUxp({ opening: async () => null })));
    const result = await transfer!.load();

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('cancelled');
  });

  it('reads the chosen file as UTF-8 text', async () => {
    const chosen: FakeFile = { name: 'job.json', content: '{"profile":true}' };
    const transfer = createUxpProfileTransfer(
      loaderFor(fakeUxp({ opening: async () => fakeFile(chosen) })),
    );

    const result = await transfer!.load();

    expect(result).toEqual({
      ok: true,
      value: { fileName: 'job.json', text: '{"profile":true}' },
    });
  });

  it('accepts the first file when the picker returns a list', async () => {
    const chosen: FakeFile = { name: 'job.json', content: 'x' };
    const transfer = createUxpProfileTransfer(
      loaderFor(fakeUxp({ opening: async () => [fakeFile(chosen)] })),
    );

    const result = await transfer!.load();
    expect(result.ok && result.value.fileName).toBe('job.json');
  });

  it('reports a read failure instead of returning empty text', async () => {
    const chosen: FakeFile = { name: 'job.json', content: '', readFails: true };
    const transfer = createUxpProfileTransfer(
      loaderFor(fakeUxp({ opening: async () => fakeFile(chosen) })),
    );

    const result = await transfer!.load();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('failed');
      expect(result.message).toContain('read failed');
    }
  });

  it('reports the missing direction as unavailable when the host exposes one picker', async () => {
    const transfer = createUxpProfileTransfer(
      loaderFor(
        fakeUxp({
          saving: async () => null,
        }),
      ),
    );
    const result = await transfer!.load();

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('unavailable');
  });

  it('writes the text into the chosen file', async () => {
    const chosen: FakeFile = { name: 'profile.json', content: '' };
    const transfer = createUxpProfileTransfer(
      loaderFor(fakeUxp({ saving: async () => fakeFile(chosen) })),
    );

    const result = await transfer!.save('profile.json', '{"a":1}');

    expect(result).toEqual({ ok: true, value: { fileName: 'profile.json' } });
    expect(chosen.content).toBe('{"a":1}');
  });

  it('reports a cancelled save when the picker returns nothing', async () => {
    const transfer = createUxpProfileTransfer(loaderFor(fakeUxp({ saving: async () => null })));
    const result = await transfer!.save('profile.json', '{}');

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('cancelled');
  });

  it('reports a write failure instead of claiming the file was written', async () => {
    const chosen: FakeFile = { name: 'profile.json', content: '', writeFails: true };
    const transfer = createUxpProfileTransfer(
      loaderFor(fakeUxp({ saving: async () => fakeFile(chosen) })),
    );

    const result = await transfer!.save('profile.json', '{}');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('failed');
      expect(result.message).toContain('write failed');
    }
  });
});
