/**
 * UXP implementation of the profile import/export port.
 *
 * Import and export are explicit operator actions that go through the host
 * pickers. They are separate from the profile repository, which writes without
 * asking; nothing here reaches into the plugin data folder.
 *
 * The members are feature-detected per call, so a host that exposes only one
 * picker still works for that direction and reports the other as unavailable.
 * Every outcome is a value: a cancelled dialog, an absent picker, an unreadable
 * file and a failed write are all reported, never turned into an empty string or
 * a silent success.
 */

import type { ModuleLoader } from '../runtime/moduleLoader';
import { loadModuleOrNull } from '../runtime/moduleLoader';
import { isFunction, isObject } from '../featureDetect';

type UnknownRecord = Record<string, unknown>;

export type TransferFailureReason = 'cancelled' | 'unavailable' | 'failed';

export type TransferResult<T> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly reason: TransferFailureReason;
      /** Present for `failed` outcomes; the host's own message, never rewritten. */
      readonly message: string | null;
    };

export interface LoadedProfileText {
  readonly fileName: string;
  readonly text: string;
}

export interface SavedProfileFile {
  readonly fileName: string;
}

/** Import/export through the host pickers. */
export interface ProfileTransfer {
  load(): Promise<TransferResult<LoadedProfileText>>;
  save(suggestedName: string, text: string): Promise<TransferResult<SavedProfileFile>>;
}

const JSON_TYPES = ['json'] as const;

function failure(reason: TransferFailureReason, error?: unknown): TransferResult<never> {
  const message =
    error instanceof Error && error.message.trim().length > 0
      ? error.message
      : typeof error === 'string' && error.trim().length > 0
        ? error
        : null;
  return { ok: false, reason, message };
}

function readLocalFileSystem(loader: ModuleLoader): UnknownRecord | null {
  const uxp = loadModuleOrNull(loader, 'uxp');
  if (!isObject(uxp)) return null;
  const storage = uxp['storage'];
  if (!isObject(storage)) return null;
  const localFileSystem = storage['localFileSystem'];
  if (!isObject(localFileSystem)) return null;

  const hasOpening = isFunction(localFileSystem['getFileForOpening']);
  const hasSaving = isFunction(localFileSystem['getFileForSaving']);
  if (!hasOpening && !hasSaving) return null;
  return localFileSystem;
}

/** The pickers may return one entry or a list; the first usable file wins. */
function firstFile(value: unknown): UnknownRecord | null {
  if (Array.isArray(value)) return firstFile(value[0]);
  return isObject(value) ? value : null;
}

/**
 * Builds the transfer port over the UXP pickers, or returns `null` when the
 * runtime exposes neither of them.
 */
export function createUxpProfileTransfer(loader: ModuleLoader): ProfileTransfer | null {
  const localFileSystem = readLocalFileSystem(loader);
  if (localFileSystem === null) return null;

  async function load(): Promise<TransferResult<LoadedProfileText>> {
    const pick = localFileSystem!['getFileForOpening'];
    if (!isFunction(pick)) return failure('unavailable');

    let chosen: UnknownRecord | null;
    try {
      chosen = firstFile(
        await (pick as (options: unknown) => Promise<unknown>).call(localFileSystem, {
          types: JSON_TYPES,
        }),
      );
    } catch (error) {
      return failure('failed', error);
    }
    if (chosen === null) return failure('cancelled');

    const read = chosen['read'];
    if (!isFunction(read)) return failure('failed', 'the chosen file cannot be read');

    try {
      const contents = await (read as () => Promise<unknown>).call(chosen);
      if (typeof contents !== 'string') {
        return failure('failed', 'the chosen file is not UTF-8 text');
      }
      const name = typeof chosen['name'] === 'string' ? chosen['name'] : 'profile.json';
      return { ok: true, value: { fileName: name, text: contents } };
    } catch (error) {
      return failure('failed', error);
    }
  }

  async function save(
    suggestedName: string,
    text: string,
  ): Promise<TransferResult<SavedProfileFile>> {
    const pick = localFileSystem!['getFileForSaving'];
    if (!isFunction(pick)) return failure('unavailable');

    let chosen: UnknownRecord | null;
    try {
      chosen = firstFile(
        await (pick as (name: string, options: unknown) => Promise<unknown>).call(
          localFileSystem,
          suggestedName,
          { types: JSON_TYPES },
        ),
      );
    } catch (error) {
      return failure('failed', error);
    }
    if (chosen === null) return failure('cancelled');

    const write = chosen['write'];
    if (!isFunction(write)) return failure('failed', 'the chosen file cannot be written');

    try {
      await (write as (contents: string) => Promise<unknown>).call(chosen, text);
      const name = typeof chosen['name'] === 'string' ? chosen['name'] : suggestedName;
      return { ok: true, value: { fileName: name } };
    } catch (error) {
      return failure('failed', error);
    }
  }

  return { load, save };
}
