/**
 * Localisation of production-profile diagnostics.
 *
 * The contract owns the codes, their severity and their English message. This
 * module adds only the translation key for each code, so the screen can localise
 * a diagnostic without re-implementing or re-valuing it. The record is typed
 * against `ProfileIssueCode`, so a new code cannot ship without its key.
 */

import type { TranslationKey } from '../../../i18n/es';
import type { ProfileIssueCode, ProfileIssueSeverity } from './diagnostics';

export const ISSUE_MESSAGE_KEYS: Readonly<Record<ProfileIssueCode, TranslationKey>> = {
  'profile.invalid_document': 'halftone.issue.profile.invalid_document',
  'profile.schema_version_missing': 'halftone.issue.profile.schema_version_missing',
  'profile.schema_version_unsupported': 'halftone.issue.profile.schema_version_unsupported',
  'profile.missing_field': 'halftone.issue.profile.missing_field',
  'profile.invalid_field': 'halftone.issue.profile.invalid_field',
  'profile.id_missing': 'halftone.issue.profile.id_missing',
  'profile.id_invalid': 'halftone.issue.profile.id_invalid',
  'profile.version_missing': 'halftone.issue.profile.version_missing',
  'profile.name_missing': 'halftone.issue.profile.name_missing',
  'profile.process_kind_missing': 'halftone.issue.profile.process_kind_missing',
  'profile.metadata_timestamp_invalid': 'halftone.issue.profile.metadata_timestamp_invalid',
  'profile.no_channels': 'halftone.issue.profile.no_channels',
  'profile.duplicate_channel_id': 'halftone.issue.profile.duplicate_channel_id',
  'profile.duplicate_ink_name': 'halftone.issue.profile.duplicate_ink_name',
  'profile.output_dpi_invalid': 'halftone.issue.profile.output_dpi_invalid',
  'profile.allowed_resolutions_invalid': 'halftone.issue.profile.allowed_resolutions_invalid',
  'profile.dpi_not_allowed': 'halftone.issue.profile.dpi_not_allowed',
  'profile.constraint_invalid': 'halftone.issue.profile.constraint_invalid',
  'profile.cell_too_small': 'halftone.issue.profile.cell_too_small',
  'profile.minimum_cell_not_met': 'halftone.issue.profile.minimum_cell_not_met',
  'channel.data_kind_invalid': 'halftone.issue.channel.data_kind_invalid',
  'channel.display_color_invalid': 'halftone.issue.channel.display_color_invalid',
  'channel.lpi_invalid': 'halftone.issue.channel.lpi_invalid',
  'channel.angle_invalid': 'halftone.issue.channel.angle_invalid',
  'channel.dot_shape_unknown': 'halftone.issue.channel.dot_shape_unknown',
  'separation.mode_unsupported': 'halftone.issue.separation.mode_unsupported',
  'separation.channel_map_empty': 'halftone.issue.separation.channel_map_empty',
  'separation.channel_map_unknown': 'halftone.issue.separation.channel_map_unknown',
  'separation.channel_map_mask': 'halftone.issue.separation.channel_map_mask',
  'separation.matrix_empty': 'halftone.issue.separation.matrix_empty',
  'separation.matrix_row_count': 'halftone.issue.separation.matrix_row_count',
  'separation.matrix_shape': 'halftone.issue.separation.matrix_shape',
  'separation.matrix_value_invalid': 'halftone.issue.separation.matrix_value_invalid',
};

export const SEVERITY_KEYS: Readonly<Record<ProfileIssueSeverity, TranslationKey>> = {
  error: 'halftone.severity.error',
  warning: 'halftone.severity.warning',
  info: 'halftone.severity.info',
};

export function issueMessageKey(code: ProfileIssueCode): TranslationKey {
  return ISSUE_MESSAGE_KEYS[code];
}

export function severityKey(severity: ProfileIssueSeverity): TranslationKey {
  return SEVERITY_KEYS[severity];
}

/**
 * Maps a document path to the field id used by the editable levels, so selecting
 * a diagnostic can focus its field. Paths that have no editable field return
 * `null` instead of guessing.
 */
export function issueFieldId(path: string): string | null {
  const channel = /^channels\[(\d+)\]\.(\w+)(?:\.(\w+))?$/.exec(path);
  if (channel !== null) {
    const [, index, field, nested] = channel;
    if (nested !== undefined) return `channel-${index}-${field}-${nested}`;
    return field === 'id' ? null : `channel-${index}-${field}`;
  }

  if (path === 'id') return 'profile-id';
  if (path === 'version') return 'profile-version';
  if (path === 'processKind') return 'profile-process-kind';
  if (path === 'metadata.name') return 'profile-name';
  if (path === 'metadata.description') return 'profile-description';
  if (path === 'output.dpi') return 'profile-dpi';
  if (path === 'output.allowedResolutions') return 'profile-allowed-resolutions';
  if (path === 'constraints.minimumCellPixels') return 'profile-minimum-cell-pixels';
  if (path === 'constraints.minimumInputSamplesPerScreenLine') {
    return 'profile-minimum-input-samples';
  }
  if (path === 'separation.mode') return 'profile-separation-mode';
  if (path === 'separation.channelMap') return 'profile-channel-map';
  if (path === 'separation.matrix') return 'profile-matrix';
  return null;
}
