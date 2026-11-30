/**
 * Editing state for the Halftone Studio profile workspace.
 *
 * The only place that decides when a draft becomes stored data. Host-free: it
 * takes a `ProfileRepository` (in production the UXP one), never touches the
 * file system itself, and renders nothing.
 *
 * Rules enforced here:
 *
 * - A draft is never written while validation reports an error.
 * - Dirty state compares canonical serialisations, so reverting an edit clears
 *   it and nothing depends on wall-clock time.
 * - Switching away from a dirty draft is refused instead of discarding it.
 * - A taken id is never overwritten: a save reports `conflict`, and an import
 *   that arrives with a stored id is reassigned to a free one and lands as an
 *   unsaved draft.
 * - Stored files that fail to parse stay in the listing and are reported when
 *   opened, instead of pretending to be profiles.
 */

import type { ProfileIssue } from './profiles/diagnostics';
import { hasProfileErrors } from './profiles/diagnostics';
import { createBlankProfile, nextProfileId } from './profiles/editing';
import type { ProductionProfileDocument } from './profiles/model';
import { parseProfileJson } from './profiles/parse';
import type { ProfileListing, ProfileRepository, ProfileStoreError } from './profiles/persistence';
import { serializeProfileDocument } from './profiles/serialization';
import { validateProfileDocument } from './profiles/validation';

/** Where the repository writes to. Presentation only; never assumed. */
export type ProfileStorageMode = 'plugin-data' | 'session';

/** The three levels share one document; only the visible surface differs. */
export type HalftoneLevel = 'basic' | 'advanced' | 'production';

export type WorkspaceNoticeCode =
  | 'saved'
  | 'created'
  | 'duplicated'
  | 'deleted'
  | 'discarded'
  | 'imported'
  | 'imported_renamed'
  | 'conflict'
  | 'not_found'
  | 'invalid'
  | 'corrupt'
  | 'storage'
  | 'unsaved_changes'
  | 'no_selection'
  | 'id_locked';

export interface WorkspaceNotice {
  readonly tone: 'ok' | 'warn' | 'danger' | 'info';
  /** Translation key suffix; the screen owns the wording. */
  readonly code: WorkspaceNoticeCode;
  readonly params?: Readonly<Record<string, string | number>>;
}

export interface HalftoneWorkspaceState {
  readonly storage: ProfileStorageMode;
  readonly level: HalftoneLevel;
  readonly listing: ProfileListing;
  readonly selectedId: string | null;
  readonly draft: ProductionProfileDocument | null;
  /** Last stored version of the draft; `null` for a new or imported profile. */
  readonly stored: ProductionProfileDocument | null;
  readonly isNew: boolean;
  readonly dirty: boolean;
  readonly issues: readonly ProfileIssue[];
  /** Diagnostics from a failed import or a corrupt stored file. */
  readonly pendingIssues: readonly ProfileIssue[];
  readonly notice: WorkspaceNotice | null;
}

export interface HalftoneWorkspace {
  getState(): HalftoneWorkspaceState;
  subscribe(listener: (state: HalftoneWorkspaceState) => void): () => void;
  refresh(): Promise<void>;
  setLevel(level: HalftoneLevel): void;
  select(id: string | null): Promise<void>;
  /** Applies an immutable updater to the draft. Ignored when there is no draft. */
  draft(updater: (document: ProductionProfileDocument) => ProductionProfileDocument): void;
  /**
   * Replaces the draft wholesale, for example after an import.
   *
   * A stored id is never reused: when the incoming id is already occupied in
   * storage — by a readable profile or by a file that failed to parse — it is
   * replaced by the next free one, so an import can never overwrite a stored
   * profile. Everything else in the document is preserved as received.
   */
  setDraft(document: ProductionProfileDocument): void;
  newProfile(): void;
  duplicate(): Promise<void>;
  remove(id: string): Promise<void>;
  save(): Promise<void>;
  discard(): void;
  importJson(text: string): void;
  exportJson(): string | null;
}

export interface HalftoneWorkspaceOptions {
  readonly storage?: ProfileStorageMode;
  /** ISO 8601 timestamp source; injected for deterministic tests. */
  readonly now?: () => string;
}

const EMPTY_LISTING: ProfileListing = { documents: [], problems: [], storageError: null };

function sameDocument(a: ProductionProfileDocument, b: ProductionProfileDocument): boolean {
  return serializeProfileDocument(a) === serializeProfileDocument(b);
}

/** Builds the editing workspace over a profile repository. */
export function createHalftoneWorkspace(
  repository: ProfileRepository,
  options: HalftoneWorkspaceOptions = {},
): HalftoneWorkspace {
  const now = options.now ?? (() => new Date().toISOString());

  let state: HalftoneWorkspaceState = {
    storage: options.storage ?? 'session',
    level: 'basic',
    listing: EMPTY_LISTING,
    selectedId: null,
    draft: null,
    stored: null,
    isNew: false,
    dirty: false,
    issues: [],
    pendingIssues: [],
    notice: null,
  };

  const listeners = new Set<(next: HalftoneWorkspaceState) => void>();

  function commit(patch: Partial<HalftoneWorkspaceState>): void {
    const draft = patch.draft === undefined ? state.draft : patch.draft;
    const stored = patch.stored === undefined ? state.stored : patch.stored;

    state = {
      ...state,
      ...patch,
      draft,
      stored,
      dirty: draft !== null && (stored === null || !sameDocument(draft, stored)),
      issues: draft === null ? [] : validateProfileDocument(draft),
    };
    for (const listener of listeners) listener(state);
  }

  function notice(
    tone: WorkspaceNotice['tone'],
    code: WorkspaceNoticeCode,
    params?: WorkspaceNotice['params'],
  ): WorkspaceNotice {
    return params === undefined ? { tone, code } : { tone, code, params };
  }

  const clear = (): Partial<HalftoneWorkspaceState> => ({
    selectedId: null,
    draft: null,
    stored: null,
    isNew: false,
    pendingIssues: [],
  });

  /** Turns a failed repository result into the notice the screen shows. */
  function report(error: ProfileStoreError, id: string): Partial<HalftoneWorkspaceState> {
    switch (error.code) {
      case 'conflict':
        return { notice: notice('danger', 'conflict', { id: error.id }) };
      case 'not_found':
        return { notice: notice('danger', 'not_found', { id: error.id }) };
      case 'storage':
        return { notice: notice('danger', 'storage', { message: error.message }) };
      case 'corrupt':
        return { notice: notice('danger', 'corrupt', { id }), pendingIssues: error.issues };
      case 'invalid':
        return { notice: notice('danger', 'invalid', { id }), pendingIssues: error.issues };
    }
  }

  async function refresh(): Promise<void> {
    const listing = await repository.list();
    const listed = (id: string): boolean =>
      listing.documents.some((document) => document.id === id);

    if (state.selectedId !== null && !listed(state.selectedId)) {
      commit({
        ...clear(),
        listing,
        ...(listing.storageError === null
          ? {}
          : { notice: notice('danger', 'storage', { message: listing.storageError }) }),
      });
      return;
    }

    const stored =
      state.selectedId === null
        ? null
        : (listing.documents.find((document) => document.id === state.selectedId) ?? null);

    // A clean draft follows its stored version; an edited draft keeps the
    // operator's work and is never replaced by a listing.
    const follow = state.draft !== null && !state.dirty && stored !== null;
    commit({
      listing,
      ...(follow && stored !== null && !sameDocument(state.draft!, stored)
        ? { draft: stored, stored }
        : {}),
      ...(listing.storageError === null
        ? {}
        : { notice: notice('danger', 'storage', { message: listing.storageError }) }),
    });
  }

  function setLevel(level: HalftoneLevel): void {
    commit({ level });
  }

  async function select(id: string | null): Promise<void> {
    if (id === state.selectedId && state.draft !== null) return;
    if (state.dirty) {
      commit({ notice: notice('warn', 'unsaved_changes') });
      return;
    }
    if (id === null) {
      commit({ ...clear(), notice: null });
      return;
    }

    const result = await repository.get(id);
    if (!result.ok) {
      commit({ ...clear(), selectedId: id, ...report(result.error, id) });
      return;
    }
    commit({
      selectedId: id,
      draft: result.value,
      stored: result.value,
      isNew: false,
      notice: null,
      pendingIssues: [],
    });
  }

  function draft(
    updater: (document: ProductionProfileDocument) => ProductionProfileDocument,
  ): void {
    if (state.draft === null) return;

    const next = updater(state.draft);
    if (!state.isNew && next.id !== state.draft.id) {
      commit({ notice: notice('warn', 'id_locked', { id: state.draft.id }) });
      return;
    }
    commit({ draft: next, notice: null, pendingIssues: [] });
  }

  function setDraft(document: ProductionProfileDocument): void {
    const taken = [
      ...state.listing.documents.map((stored) => stored.id),
      ...state.listing.problems.map((problem) => problem.id),
    ];
    const collision = taken.includes(document.id);
    const imported = collision ? { ...document, id: nextProfileId(taken) } : document;

    commit({
      selectedId: imported.id,
      draft: imported,
      stored: null,
      isNew: true,
      notice: collision
        ? notice('warn', 'imported_renamed', { id: imported.id, taken: document.id })
        : notice('info', 'imported'),
      pendingIssues: [],
    });
  }

  function newProfile(): void {
    if (state.dirty) {
      commit({ notice: notice('warn', 'unsaved_changes') });
      return;
    }
    const id = nextProfileId(state.listing.documents.map((document) => document.id));
    const document = createBlankProfile({ id, name: id, now: now() });
    commit({
      selectedId: id,
      draft: document,
      stored: null,
      isNew: true,
      level: 'advanced',
      notice: notice('info', 'created', { id }),
      pendingIssues: [],
    });
  }

  async function save(): Promise<void> {
    const draft = state.draft;
    if (draft === null) {
      commit({ notice: notice('warn', 'no_selection') });
      return;
    }
    if (hasProfileErrors(validateProfileDocument(draft))) {
      commit({ notice: notice('danger', 'invalid'), pendingIssues: [] });
      return;
    }

    const document: ProductionProfileDocument = {
      ...draft,
      metadata: { ...draft.metadata, updatedAt: now() },
    };
    const result = state.isNew
      ? await repository.create(document)
      : await repository.update(document);

    if (!result.ok) {
      commit(report(result.error, document.id));
      return;
    }
    commit({
      selectedId: result.value.id,
      draft: result.value,
      stored: result.value,
      isNew: false,
      notice: notice('ok', 'saved', { name: result.value.metadata.name }),
      pendingIssues: [],
    });
    await refresh();
  }

  async function duplicate(): Promise<void> {
    if (state.dirty || state.stored === null) {
      commit({ notice: notice('warn', state.dirty ? 'unsaved_changes' : 'no_selection') });
      return;
    }

    const id = nextProfileId(state.listing.documents.map((document) => document.id));
    const result = await repository.duplicate(state.stored.id, {
      id,
      name: `${state.stored.metadata.name} copy`,
    });
    if (!result.ok) {
      commit(report(result.error, state.stored.id));
      return;
    }
    commit({
      selectedId: result.value.id,
      draft: result.value,
      stored: result.value,
      isNew: false,
      notice: notice('ok', 'duplicated', { name: result.value.metadata.name }),
    });
    await refresh();
  }

  async function remove(id: string): Promise<void> {
    const result = await repository.remove(id);
    if (!result.ok) {
      commit(report(result.error, id));
      await refresh();
      return;
    }

    const clearSelected = state.selectedId === id ? clear() : {};
    commit({ ...clearSelected, notice: notice('ok', 'deleted', { id }) });
    await refresh();
  }

  function discard(): void {
    if (state.stored === null) {
      commit({ ...clear(), notice: notice('info', 'discarded') });
      return;
    }
    commit({
      draft: state.stored,
      isNew: false,
      notice: notice('info', 'discarded'),
      pendingIssues: [],
    });
  }

  function importJson(text: string): void {
    const parsed = parseProfileJson(text);
    if (!parsed.ok) {
      commit({ notice: notice('danger', 'corrupt'), pendingIssues: parsed.issues });
      return;
    }
    setDraft(parsed.document);
  }

  function exportJson(): string | null {
    return state.draft === null ? null : serializeProfileDocument(state.draft);
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh,
    setLevel,
    select,
    draft,
    setDraft,
    newProfile,
    duplicate,
    remove,
    save,
    discard,
    importJson,
    exportJson,
  };
}
