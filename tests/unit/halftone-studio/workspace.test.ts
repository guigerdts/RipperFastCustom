import { describe, expect, it } from 'vitest';
import { validProfile } from '../../helpers/profileFixtures';
import {
  withIdentity,
  withMetadata,
  withNewChannel,
} from '../../../src/modules/halftone-studio/profiles/editing';
import {
  createFileProfileRepository,
  createInMemoryProfileRepository,
  type ProfileRepository,
} from '../../../src/modules/halftone-studio/profiles/persistence';
import { serializeProfileDocument } from '../../../src/modules/halftone-studio/profiles/serialization';
import { createHalftoneWorkspace } from '../../../src/modules/halftone-studio/workspace';

const NOW = '2026-03-01T00:00:00.000Z';
const clock = (): string => NOW;

function workspace(repository: ProfileRepository = createInMemoryProfileRepository({ clock })) {
  return createHalftoneWorkspace(repository, { storage: 'plugin-data', now: clock });
}

function repositoryWith(files: Record<string, string>): ProfileRepository {
  const map = new Map(Object.entries(files));
  return createFileProfileRepository(
    {
      read: async (name) => map.get(name) ?? null,
      write: async (name, content) => {
        map.set(name, content);
      },
      list: async () => [...map.keys()].sort(),
      remove: async (name) => {
        map.delete(name);
      },
    },
    { clock },
  );
}

function storing(...documents: ReturnType<typeof validProfile>[]): ProfileRepository {
  const files: Record<string, string> = {};
  for (const document of documents)
    files[`${document.id}.json`] = serializeProfileDocument(document);
  return repositoryWith(files);
}

describe('workspace baseline', () => {
  it('starts empty, at the basic level and with the declared storage mode', () => {
    const state = workspace().getState();
    expect(state.storage).toBe('plugin-data');
    expect(state.level).toBe('basic');
    expect(state.draft).toBeNull();
    expect(state.dirty).toBe(false);
    expect(state.issues).toEqual([]);
  });

  it('lists stored profiles and reported problems after refresh', async () => {
    const ws = workspace(
      repositoryWith({
        'screen-print-cmyk.json': serializeProfileDocument(validProfile()),
        'broken.json': '{',
      }),
    );
    await ws.refresh();

    const state = ws.getState();
    expect(state.listing.documents.map((document) => document.id)).toEqual(['screen-print-cmyk']);
    expect(state.listing.problems.map((problem) => problem.id)).toEqual(['broken']);
  });

  it('notifies its subscribers on every state change', async () => {
    const ws = workspace(storing(validProfile()));
    const seen: string[] = [];
    const unsubscribe = ws.subscribe((state) => seen.push(state.level));
    ws.setLevel('advanced');
    unsubscribe();
    ws.setLevel('production');

    expect(seen).toEqual(['advanced']);
  });
});

describe('selection and dirty state', () => {
  it('opens a stored profile without marking it dirty', async () => {
    const ws = workspace(storing(validProfile()));
    await ws.refresh();
    await ws.select('screen-print-cmyk');

    const state = ws.getState();
    expect(state.draft?.metadata.name).toBe('CMYK 55 LPI');
    expect(state.isNew).toBe(false);
    expect(state.dirty).toBe(false);
  });

  it('marks an edit dirty and clears it when the edit is reverted', async () => {
    const ws = workspace(storing(validProfile()));
    await ws.select('screen-print-cmyk');

    ws.draft((document) => withMetadata(document, { name: 'Renamed' }));
    expect(ws.getState().dirty).toBe(true);
    expect(ws.getState().draft?.metadata.name).toBe('Renamed');

    ws.draft((document) => withMetadata(document, { name: 'CMYK 55 LPI' }));
    expect(ws.getState().dirty).toBe(false);
  });

  it('keeps the draft and its dirty flag across level changes', async () => {
    const ws = workspace(storing(validProfile()));
    await ws.select('screen-print-cmyk');
    ws.draft((document) => withMetadata(document, { description: 'note' }));

    ws.setLevel('production');
    expect(ws.getState().level).toBe('production');
    expect(ws.getState().dirty).toBe(true);
    expect(ws.getState().draft?.metadata.description).toBe('note');
  });

  it('refuses to open another profile while the draft is dirty', async () => {
    const ws = workspace(
      storing(
        validProfile(),
        validProfile({ id: 'other', metadata: { ...validProfile().metadata, name: 'Other' } }),
      ),
    );
    await ws.select('screen-print-cmyk');
    ws.draft((document) => withMetadata(document, { name: 'Edited' }));

    await ws.select('other');
    expect(ws.getState().selectedId).toBe('screen-print-cmyk');
    expect(ws.getState().notice?.code).toBe('unsaved_changes');
    expect(ws.getState().draft?.metadata.name).toBe('Edited');
  });

  it('restores the stored version on discard', async () => {
    const ws = workspace(storing(validProfile()));
    await ws.select('screen-print-cmyk');
    ws.draft((document) => withMetadata(document, { name: 'Edited' }));

    ws.discard();
    expect(ws.getState().draft?.metadata.name).toBe('CMYK 55 LPI');
    expect(ws.getState().dirty).toBe(false);
    expect(ws.getState().notice?.code).toBe('discarded');
  });

  it('refuses to change the id of an existing profile', async () => {
    const ws = workspace(storing(validProfile()));
    await ws.select('screen-print-cmyk');

    ws.draft((document) => withIdentity(document, { id: 'renamed' }));
    expect(ws.getState().draft?.id).toBe('screen-print-cmyk');
    expect(ws.getState().notice?.code).toBe('id_locked');
  });

  it('reports a corrupt stored file instead of pretending it is a profile', async () => {
    const ws = workspace(repositoryWith({ 'broken.json': '{' }));
    await ws.refresh();
    await ws.select('broken');

    const state = ws.getState();
    expect(state.draft).toBeNull();
    expect(state.selectedId).toBe('broken');
    expect(state.notice?.code).toBe('corrupt');
    expect(state.pendingIssues.length).toBeGreaterThan(0);
  });
});

describe('saving', () => {
  it('persists an edit, stamps updatedAt and clears the dirty flag', async () => {
    const repository = storing(validProfile());
    const ws = workspace(repository);
    await ws.select('screen-print-cmyk');
    ws.draft((document) => withMetadata(document, { name: 'Renamed' }));

    await ws.save();

    const state = ws.getState();
    expect(state.dirty).toBe(false);
    expect(state.isNew).toBe(false);
    expect(state.notice?.code).toBe('saved');
    expect(state.draft?.metadata.updatedAt).toBe(NOW);
    expect(state.draft?.metadata.createdAt).toBe('2026-01-01T00:00:00.000Z');

    const stored = await repository.get('screen-print-cmyk');
    expect(stored.ok && stored.value.metadata.name).toBe('Renamed');
  });

  it('refuses to save a document with errors and leaves the store untouched', async () => {
    const repository = storing(validProfile());
    const ws = workspace(repository);
    await ws.select('screen-print-cmyk');
    ws.draft((document) => ({ ...document, channels: document.channels.slice(1) }));

    await ws.save();

    expect(ws.getState().notice?.code).toBe('invalid');
    expect(ws.getState().issues.some((issue) => issue.severity === 'error')).toBe(true);
    const stored = await repository.get('screen-print-cmyk');
    expect(stored.ok && stored.value.channels).toHaveLength(4);
  });

  it('reports a conflict instead of overwriting when a draft id is already stored', async () => {
    const repository = storing(validProfile());
    const ws = workspace(repository);
    await ws.refresh();
    ws.newProfile();
    ws.draft((document) => withIdentity(document, { id: 'screen-print-cmyk' }));

    await ws.save();

    expect(ws.getState().notice?.code).toBe('conflict');
    expect(ws.getState().isNew).toBe(true);
    expect(ws.getState().dirty).toBe(true);
    const original = await repository.get('screen-print-cmyk');
    expect(original.ok && original.value.id).toBe('screen-print-cmyk');
  });

  it('reports a storage failure instead of claiming the save succeeded', async () => {
    const ws = createHalftoneWorkspace(
      createFileProfileRepository({
        read: async () => null,
        write: async () => {
          throw new Error('disk full');
        },
        list: async () => [],
        remove: async () => undefined,
      }),
      { now: clock },
    );
    ws.newProfile();

    await ws.save();

    expect(ws.getState().notice?.code).toBe('storage');
    expect(ws.getState().dirty).toBe(true);
  });
});

describe('creating, duplicating, removing and importing', () => {
  it('creates a valid new draft that is dirty until saved', async () => {
    const ws = workspace();
    await ws.refresh();
    ws.newProfile();

    const state = ws.getState();
    expect(state.isNew).toBe(true);
    expect(state.dirty).toBe(true);
    expect(state.level).toBe('advanced');
    expect(state.draft?.id).toBe('profile-1');
    expect(state.issues).toEqual([]);

    ws.draft((document) => withMetadata(document, { name: 'New job' }));
    await ws.save();
    expect(ws.getState().isNew).toBe(false);
    expect(ws.getState().notice?.code).toBe('saved');
  });

  it('lets a new profile change its id before the first save', async () => {
    const ws = workspace();
    await ws.refresh();
    ws.newProfile();

    ws.draft((document) => withIdentity(document, { id: 'screen-print-custom' }));
    expect(ws.getState().draft?.id).toBe('screen-print-custom');
    expect(ws.getState().dirty).toBe(true);
  });

  it('duplicates the stored profile under a fresh id and selects the copy', async () => {
    const repository = storing(validProfile());
    const ws = workspace(repository);
    await ws.refresh();
    await ws.select('screen-print-cmyk');

    await ws.duplicate();

    const state = ws.getState();
    expect(state.draft?.id).toBe('profile-2');
    expect(state.draft?.metadata.name).toBe('CMYK 55 LPI copy');
    expect(state.notice?.code).toBe('duplicated');
    expect((await repository.get('profile-2')).ok).toBe(true);
  });

  it('removes a profile and clears the selection', async () => {
    const repository = storing(validProfile());
    const ws = workspace(repository);
    await ws.refresh();
    await ws.select('screen-print-cmyk');

    await ws.remove('screen-print-cmyk');

    const state = ws.getState();
    expect(state.selectedId).toBeNull();
    expect(state.draft).toBeNull();
    expect(state.notice?.code).toBe('deleted');
    expect((await repository.get('screen-print-cmyk')).ok).toBe(false);
  });

  it('reports removing a missing profile', async () => {
    const ws = workspace();
    await ws.refresh();
    await ws.remove('nope');
    expect(ws.getState().notice?.code).toBe('not_found');
  });

  it('reports invalid JSON on import and keeps the current draft', async () => {
    const ws = workspace(storing(validProfile()));
    await ws.select('screen-print-cmyk');

    ws.importJson('{');

    expect(ws.getState().notice?.code).toBe('corrupt');
    expect(ws.getState().pendingIssues.length).toBeGreaterThan(0);
    expect(ws.getState().draft?.id).toBe('screen-print-cmyk');
  });

  it('imports a valid profile as an unsaved draft that round-trips through export', async () => {
    const ws = workspace();
    await ws.refresh();
    const text = serializeProfileDocument(validProfile());

    ws.importJson(text);

    const state = ws.getState();
    expect(state.isNew).toBe(true);
    expect(state.stored).toBeNull();
    expect(state.notice?.code).toBe('imported');
    expect(ws.exportJson()).toBe(text);
  });

  it('reassigns a taken id on import instead of overwriting the stored profile', async () => {
    const repository = storing(validProfile());
    const ws = workspace(repository);
    await ws.refresh();

    ws.importJson(serializeProfileDocument(validProfile()));

    const imported = ws.getState();
    const id = imported.draft?.id;
    expect(imported.isNew).toBe(true);
    expect(id).not.toBe('screen-print-cmyk');
    expect(imported.notice?.code).toBe('imported_renamed');
    expect(imported.notice?.params).toEqual({ id, taken: 'screen-print-cmyk' });

    await ws.save();

    expect(ws.getState().notice?.code).toBe('saved');
    expect(ws.getState().isNew).toBe(false);
    expect(ws.getState().stored?.id).toBe(id);
    const original = await repository.get('screen-print-cmyk');
    expect(original.ok && serializeProfileDocument(original.value)).toBe(
      serializeProfileDocument(validProfile()),
    );
  });

  it('keeps every imported field when the id is reassigned', async () => {
    const ws = workspace(storing(validProfile()));
    await ws.refresh();
    const source = validProfile();
    const imported = validProfile({
      metadata: { ...source.metadata, name: 'Cliente Norte', description: 'Serigrafía textil' },
    });

    ws.importJson(serializeProfileDocument(imported));

    const draft = ws.getState().draft;
    expect(draft).not.toBeNull();
    expect(draft === null ? null : { ...draft, id: imported.id }).toEqual(imported);
  });

  it('gives each of several imports of the same file a distinct id', async () => {
    const repository = storing(validProfile());
    const ws = workspace(repository);
    await ws.refresh();
    const text = serializeProfileDocument(validProfile());
    const ids: string[] = [];

    for (let index = 0; index < 3; index += 1) {
      ws.importJson(text);
      const state = ws.getState();
      expect(state.notice?.code).toBe('imported_renamed');
      ids.push(state.draft?.id ?? '');
      await ws.save();
      expect(ws.getState().notice?.code).toBe('saved');
    }

    expect(new Set(ids).size).toBe(3);
    expect(ids).not.toContain('screen-print-cmyk');
    const listed = (await repository.list()).documents.map((document) => document.id);
    expect(listed).toHaveLength(4);
    expect(new Set(listed).size).toBe(4);
    expect(listed).toContain('screen-print-cmyk');
  });

  it('reassigns an id already occupied by a file that cannot be read', async () => {
    const repository = repositoryWith({
      'screen-print-cmyk.json': serializeProfileDocument(validProfile()),
      'broken.json': '{',
    });
    const ws = workspace(repository);
    await ws.refresh();

    ws.importJson(serializeProfileDocument(validProfile({ id: 'broken' })));

    expect(ws.getState().draft?.id).not.toBe('broken');
    expect(ws.getState().notice?.code).toBe('imported_renamed');

    await ws.save();

    expect(ws.getState().notice?.code).toBe('saved');
  });

  it('adds a channel to the draft and recomputes its issues', async () => {
    const ws = workspace(storing(validProfile()));
    await ws.select('screen-print-cmyk');

    ws.draft((document) => withNewChannel(document).document);

    expect(ws.getState().draft?.channels).toHaveLength(5);
    expect(ws.getState().dirty).toBe(true);
    expect(ws.getState().issues).toEqual([]);
  });

  it('returns null when there is nothing to export', async () => {
    expect(workspace().exportJson()).toBeNull();
  });
});
