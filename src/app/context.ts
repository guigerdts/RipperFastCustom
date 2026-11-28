import type { PhotoshopHostAdapter, UxpEnvironment } from '../adapters/types';
import type { ProfileTransfer } from '../adapters/photoshop/profileTransfer';
import type { I18nService } from '../i18n';
import type { HalftoneWorkspace } from '../modules/halftone-studio/workspace';
import type { DiagnosticsService } from '../services/diagnostics/DiagnosticsService';
import type { StorageService } from '../services/storage/StorageService';
import type { AppConfig } from '../validation/config';

/**
 * Everything a screen is allowed to read. Screens receive the context; they
 * never construct adapters or load host modules themselves.
 */
export interface AppContext {
  readonly config: AppConfig;
  readonly i18n: I18nService;
  readonly environment: UxpEnvironment;
  readonly host: PhotoshopHostAdapter;
  readonly storage: StorageService;
  readonly diagnostics: DiagnosticsService;
  /** Profile editing state; its repository is already bound to this host. */
  readonly profiles: HalftoneWorkspace;
  /** Import/export pickers; `null` when the host does not expose them. */
  readonly profileTransfer: ProfileTransfer | null;
}
