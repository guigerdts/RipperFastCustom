import { createPhotoshopHostAdapter } from '../adapters/photoshop';
import { createUxpProfileFileSystem } from '../adapters/photoshop/profileFileSystem';
import {
  createUxpProfileTransfer,
  type ProfileTransfer,
} from '../adapters/photoshop/profileTransfer';
import { createGlobalModuleLoader, type ModuleLoader } from '../adapters/runtime/moduleLoader';
import { createUXPEnvironmentService } from '../adapters/uxp/UXPEnvironmentService';
import type { UxpEnvironment } from '../adapters/types';
import { createI18n, type Locale } from '../i18n';
import {
  createFileProfileRepository,
  createInMemoryProfileRepository,
} from '../modules/halftone-studio/profiles/persistence';
import {
  createHalftoneWorkspace,
  type HalftoneWorkspace,
  type ProfileStorageMode,
} from '../modules/halftone-studio/workspace';
import {
  createDiagnostics,
  type DiagnosticsService,
} from '../services/diagnostics/DiagnosticsService';
import { createInMemoryStorage, type StorageService } from '../services/storage/StorageService';
import { DEFAULT_APP_CONFIG, validateAppConfig, type AppConfig } from '../validation/config';
import { mountShell, type ShellHandle } from '../ui/shell/Shell';
import type { AppContext } from './context';

export const STORAGE_KEYS = { locale: 'rfc.locale' } as const;

export interface BootstrapOptions {
  /** Injected for tests; defaults to the UXP `require` global. */
  readonly loader?: ModuleLoader;
  readonly storage?: StorageService;
  readonly diagnostics?: DiagnosticsService;
  /** Overrides any stored locale. */
  readonly locale?: Locale;
  /** Replaces the profile workspace; defaults to one bound to the host. */
  readonly profiles?: HalftoneWorkspace;
  /** Forces the storage mode; by default it follows the available file system. */
  readonly profileStorage?: ProfileStorageMode;
  /** Replaces the pickers; `null` disables import/export. */
  readonly profileTransfer?: ProfileTransfer | null;
}

function resolveConfig(
  storage: StorageService,
  override?: Locale,
): { config: AppConfig; issues: readonly string[] } {
  const raw = override ?? storage.get(STORAGE_KEYS.locale);
  if (raw === null || raw === undefined) return { config: DEFAULT_APP_CONFIG, issues: [] };
  return validateAppConfig({ locale: raw });
}

/**
 * Builds the application context: detects the environment once, wires the
 * host adapter through the injectable module loader and records diagnostics.
 */
export function createAppContext(options: BootstrapOptions = {}): AppContext {
  const loader = options.loader ?? createGlobalModuleLoader();
  const storage = options.storage ?? createInMemoryStorage();
  const diagnostics: DiagnosticsService = options.diagnostics ?? createDiagnostics();

  const { config, issues } = resolveConfig(storage, options.locale);
  const i18n = createI18n(config.locale);
  const environment: UxpEnvironment = createUXPEnvironmentService(loader).getEnvironment();
  const host = createPhotoshopHostAdapter(loader);

  // Durable profiles need the plugin data folder; without it the workspace still
  // runs, over an in-memory repository, and the UI says the store is session-only.
  const fileSystem = createUxpProfileFileSystem(loader);
  const profileStorage: ProfileStorageMode =
    options.profileStorage ?? (fileSystem === null ? 'session' : 'plugin-data');
  const profiles =
    options.profiles ??
    createHalftoneWorkspace(
      fileSystem === null
        ? createInMemoryProfileRepository()
        : createFileProfileRepository(fileSystem),
      { storage: profileStorage },
    );
  const profileTransfer =
    options.profileTransfer === undefined
      ? createUxpProfileTransfer(loader)
      : options.profileTransfer;

  diagnostics.record('info', 'bootstrap.start');
  for (const issue of issues) diagnostics.record('warn', 'config.invalid', issue);
  diagnostics.record(
    environment.moduleLoaderAvailable ? 'info' : 'error',
    'environment.moduleLoader',
    environment.moduleLoaderAvailable ? 'available' : 'unavailable',
  );
  diagnostics.record(
    environment.uxpModuleLoaded ? 'info' : 'warn',
    'environment.uxpModule',
    environment.uxpModuleLoaded ? 'loaded' : 'not_loaded',
  );
  diagnostics.record(
    host.available ? 'info' : 'warn',
    'environment.photoshop',
    host.available ? 'loaded' : 'not_loaded',
  );
  diagnostics.record(
    profileStorage === 'plugin-data' ? 'info' : 'warn',
    'environment.profileStore',
    profiles.getState().storage,
  );
  diagnostics.record(
    profileTransfer === null ? 'warn' : 'info',
    'environment.profileTransfer',
    profileTransfer === null ? 'unavailable' : 'available',
  );
  diagnostics.record('info', 'bootstrap.ready');

  i18n.subscribe((locale) => storage.set(STORAGE_KEYS.locale, locale));

  return { config, i18n, environment, host, storage, diagnostics, profiles, profileTransfer };
}

/** Renders the panel into `root` and returns the shell handle. */
export function mountApp(root: HTMLElement, context: AppContext): ShellHandle {
  return mountShell(root, context);
}
