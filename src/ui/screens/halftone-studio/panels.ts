/**
 * The Basic and Advanced Halftone Studio levels.
 *
 * Both read and write the same `ProductionProfileDocument`; only the visible
 * surface differs. Basic is read-only, Advanced edits identity and inks. No panel
 * duplicates document logic: every edit goes through the immutable updaters in
 * `profiles/editing.ts` and is validated by the workspace afterwards.
 */

import type { I18nService } from '../../../i18n';
import { DOT_SHAPES } from '../../../engines/halftone/contracts';
import type { ProfileIssue } from '../../../modules/halftone-studio/profiles/diagnostics';
import {
  PROFILE_DATA_KINDS,
  type ProductionProfileDocument,
  type ProfileChannel,
  type ProfileDataKind,
} from '../../../modules/halftone-studio/profiles/model';
import {
  withChannel,
  withChannelRemoved,
  withMetadata,
  withNewChannel,
} from '../../../modules/halftone-studio/profiles/editing';
import type { HalftoneWorkspaceState } from '../../../modules/halftone-studio/workspace';
import { Badge, Button, Card, StatusRow } from '../../components';
import { el } from '../../dom';
import { inputField, selectField } from './forms';
import { DATA_KIND_KEYS, DOT_SHAPE_KEYS, SEPARATION_KEYS, labelFor } from './parts';

export interface PanelScope {
  readonly i18n: I18nService;
  readonly state: HalftoneWorkspaceState;
  /** Current text for a field, including an unaccepted edit. */
  readonly text: (fieldId: string, derived: string) => string;
  /** Keeps an unaccepted edit visible and marks the field invalid. */
  readonly reject: (fieldId: string, text: string) => false;
  readonly draft: (
    updater: (document: ProductionProfileDocument) => ProductionProfileDocument,
  ) => void;
}

export function numberOrNull(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

function asDataKind(value: string): ProfileDataKind | null {
  return (PROFILE_DATA_KINDS as readonly string[]).includes(value)
    ? (value as ProfileDataKind)
    : null;
}

function channelIssues(issues: readonly ProfileIssue[], index: number): readonly ProfileIssue[] {
  const prefix = `channels[${index}].`;
  return issues.filter((issue) => issue.path.startsWith(prefix));
}

function channelStatus(i18n: I18nService, issues: readonly ProfileIssue[]): HTMLElement {
  if (issues.some((issue) => issue.severity === 'error')) {
    return Badge(i18n.t('halftone.channels.hasErrors'), 'danger');
  }
  if (issues.some((issue) => issue.severity === 'warning')) {
    return Badge(i18n.t('halftone.channels.hasWarnings'), 'warn');
  }
  return Badge(i18n.t('halftone.channels.ok'), 'ok');
}

export function BasicPanel(scope: PanelScope): HTMLElement {
  const { i18n, state } = scope;
  const document = state.draft;
  if (document === null) return el('div');

  const channelRows = document.channels.map((channel) =>
    el('div', { className: 'rfc-channel-summary' }, [
      el('span', {
        className: 'rfc-swatch',
        attrs: { style: `background:${channel.displayColor ?? 'transparent'}` },
      }),
      el('span', { className: 'rfc-channel-summary__name', text: channel.inkName }),
      el('span', {
        className: 'rfc-mono',
        text: `${labelFor(i18n, DATA_KIND_KEYS, channel.dataKind)} · ${channel.screening.lpi} LPI · ${
          channel.screening.angle
        }° · ${labelFor(i18n, DOT_SHAPE_KEYS, channel.screening.dotShape)}`,
      }),
    ]),
  );

  return el('div', { className: 'rfc-stack' }, [
    Card(i18n.t('halftone.basic.summary'), [
      StatusRow(i18n.t('halftone.field.name'), document.metadata.name),
      StatusRow(i18n.t('halftone.field.id'), document.id),
      StatusRow(i18n.t('halftone.field.version'), document.version),
      StatusRow(i18n.t('halftone.field.processKind'), document.processKind),
      StatusRow(i18n.t('halftone.field.dpi'), String(document.output.dpi)),
      StatusRow(i18n.t('halftone.field.inkCount'), String(document.channels.length)),
      StatusRow(
        i18n.t('halftone.field.allowedResolutions'),
        document.output.allowedResolutions === null
          ? i18n.t('halftone.field.optionalHint')
          : document.output.allowedResolutions.join(', '),
      ),
      StatusRow(
        i18n.t('halftone.field.separationMode'),
        labelFor(i18n, SEPARATION_KEYS, document.separation.mode),
      ),
      StatusRow(
        i18n.t('halftone.field.minimumCellPixels'),
        document.constraints.minimumCellPixels === null
          ? i18n.t('halftone.field.optionalHint')
          : String(document.constraints.minimumCellPixels),
      ),
    ]),
    Card(i18n.t('halftone.channels.title'), [
      ...(channelRows.length === 0
        ? [el('p', { className: 'rfc-list__empty', text: i18n.t('halftone.channels.noChannels') })]
        : channelRows),
      el('p', { className: 'rfc-field__hint', text: i18n.t('halftone.basic.readOnly') }),
    ]),
  ]);
}

function channelEditor(
  scope: PanelScope,
  channel: ProfileChannel,
  index: number,
  issues: readonly ProfileIssue[],
): HTMLElement {
  const { i18n } = scope;
  const fieldId = (suffix: string): string => `channel-${index}-${suffix}`;
  const update = (patch: Parameters<typeof withChannel>[2]): void => {
    scope.draft((document) => withChannel(document, channel.id, patch));
  };

  const inkName = inputField({
    id: fieldId('inkName'),
    label: i18n.t('halftone.field.inkName'),
    value: scope.text(fieldId('inkName'), channel.inkName),
    onCommit: (text) => {
      update({ inkName: text });
      return true;
    },
  });

  const dataKind = selectField({
    id: fieldId('dataKind'),
    label: i18n.t('halftone.field.dataKind'),
    value: channel.dataKind,
    choices: PROFILE_DATA_KINDS.map((kind) => ({
      value: kind,
      label: labelFor(i18n, DATA_KIND_KEYS, kind),
    })),
    onCommit: (value) => {
      const kind = asDataKind(value);
      if (kind !== null) update({ dataKind: kind });
    },
  });

  const displayColor = inputField({
    id: fieldId('displayColor'),
    label: i18n.t('halftone.field.displayColor'),
    value: scope.text(fieldId('displayColor'), channel.displayColor ?? ''),
    hint: i18n.t('halftone.field.colorHint'),
    mono: true,
    placeholder: '#rrggbb',
    onCommit: (text) => {
      const trimmed = text.trim();
      if (trimmed === '') {
        update({ displayColor: null });
        return true;
      }
      if (!/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
        return scope.reject(fieldId('displayColor'), text);
      }
      update({ displayColor: trimmed.toLowerCase() });
      return true;
    },
  });

  const lpi = inputField({
    id: fieldId('screening-lpi'),
    label: i18n.t('halftone.field.lpi'),
    value: scope.text(fieldId('screening-lpi'), String(channel.screening.lpi)),
    inputMode: 'decimal',
    mono: true,
    onCommit: (text) => {
      const value = numberOrNull(text);
      if (value === null || value === undefined || value <= 0) {
        return scope.reject(fieldId('screening-lpi'), text);
      }
      update({ screening: { lpi: value } });
      return true;
    },
  });

  const angle = inputField({
    id: fieldId('screening-angle'),
    label: i18n.t('halftone.field.angle'),
    value: scope.text(fieldId('screening-angle'), String(channel.screening.angle)),
    inputMode: 'decimal',
    mono: true,
    onCommit: (text) => {
      const value = numberOrNull(text);
      if (value === null || value === undefined) {
        return scope.reject(fieldId('screening-angle'), text);
      }
      update({ screening: { angle: value } });
      return true;
    },
  });

  const dotShape = selectField({
    id: fieldId('screening-dotShape'),
    label: i18n.t('halftone.field.dotShape'),
    value: channel.screening.dotShape,
    choices: DOT_SHAPES.map((shape) => ({
      value: shape,
      label: labelFor(i18n, DOT_SHAPE_KEYS, shape),
    })),
    onCommit: (value) => {
      if ((DOT_SHAPES as readonly string[]).includes(value)) {
        update({ screening: { dotShape: value as ProfileChannel['screening']['dotShape'] } });
      }
    },
  });

  return el('div', { className: 'rfc-channel' }, [
    el('div', { className: 'rfc-channel__head' }, [
      el('span', {
        className: 'rfc-swatch',
        attrs: { style: `background:${channel.displayColor ?? 'transparent'}` },
      }),
      el('span', { className: 'rfc-channel__id', text: channel.id }),
      channelStatus(i18n, channelIssues(issues, index)),
      Button(
        i18n.t('halftone.channels.remove'),
        () => scope.draft((document) => withChannelRemoved(document, channel.id)),
        { variant: 'danger' },
      ),
    ]),
    el('div', { className: 'rfc-channel__grid' }, [
      inkName,
      dataKind,
      displayColor,
      lpi,
      angle,
      dotShape,
    ]),
  ]);
}

export function AdvancedPanel(scope: PanelScope): HTMLElement {
  const { i18n, state } = scope;
  const document = state.draft;
  if (document === null) return el('div');

  return el('div', { className: 'rfc-stack' }, [
    Card(i18n.t('halftone.advanced.identity'), [
      inputField({
        id: 'profile-name',
        label: i18n.t('halftone.field.name'),
        value: scope.text('profile-name', document.metadata.name),
        onCommit: (text) => {
          scope.draft((current) => withMetadata(current, { name: text }));
          return true;
        },
      }),
      inputField({
        id: 'profile-description',
        label: i18n.t('halftone.field.description'),
        value: scope.text('profile-description', document.metadata.description ?? ''),
        multiline: true,
        onCommit: (text) => {
          scope.draft((current) =>
            withMetadata(current, { description: text.trim() === '' ? null : text }),
          );
          return true;
        },
      }),
    ]),
    Card(i18n.t('halftone.channels.title'), [
      ...document.channels.map((channel, index) =>
        channelEditor(scope, channel, index, state.issues),
      ),
      ...(document.channels.length === 0
        ? [el('p', { className: 'rfc-list__empty', text: i18n.t('halftone.channels.noChannels') })]
        : []),
      Button(
        i18n.t('halftone.channels.add'),
        () => scope.draft((current) => withNewChannel(current).document),
        { variant: 'primary', id: 'rfc-add-channel' },
      ),
    ]),
  ]);
}
