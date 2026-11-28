/**
 * The Production level: output, constraints, separation and locked identity.
 *
 * It edits the same `ProductionProfileDocument` as the other two levels; the
 * document id is only editable while the profile is a new, unsaved draft, because
 * a stored id names its file.
 */

import {
  PROFILE_SEPARATION_MODES,
  toneChannels,
  type ProductionProfileDocument,
  type ProfileSeparation,
  type ProfileSeparationMode,
} from '../../../modules/halftone-studio/profiles/model';
import {
  withConstraints,
  withIdentity,
  withOutput,
  withSeparation,
} from '../../../modules/halftone-studio/profiles/editing';
import { Card, StatusRow } from '../../components';
import { el } from '../../dom';
import { inputField, selectField } from './forms';
import { SEPARATION_KEYS, labelFor } from './parts';
import { numberOrNull, type PanelScope } from './panels';

function asSeparationMode(value: string): ProfileSeparationMode | null {
  return (PROFILE_SEPARATION_MODES as readonly string[]).includes(value)
    ? (value as ProfileSeparationMode)
    : null;
}

function parseChannelMap(text: string): Readonly<Record<string, string>> | null {
  const entries: Record<string, string> = {};
  for (const pair of text.split(',')) {
    const trimmed = pair.trim();
    if (trimmed === '') continue;
    const [source, target, ...rest] = trimmed.split('=');
    if (rest.length > 0 || source === undefined || target === undefined) return null;
    const sourceName = source.trim();
    const targetId = target.trim();
    if (sourceName === '' || targetId === '') return null;
    entries[sourceName] = targetId;
  }
  return entries;
}

function formatChannelMap(map: Readonly<Record<string, string>>): string {
  return Object.entries(map)
    .map(([source, target]) => `${source}=${target}`)
    .join(', ');
}

function parseMatrix(text: string): readonly (readonly number[])[] | null {
  const rows: number[][] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    const row = trimmed.split(/[\s,]+/).map((value) => Number(value));
    if (row.length === 0 || row.some((value) => !Number.isFinite(value))) return null;
    rows.push(row);
  }
  return rows.length === 0 ? null : rows;
}

function formatMatrix(matrix: readonly (readonly number[])[]): string {
  return matrix.map((row) => row.join(', ')).join('\n');
}

function initialSeparation(
  document: ProductionProfileDocument,
  mode: ProfileSeparationMode,
): ProfileSeparation {
  const tones = toneChannels(document);
  if (mode === 'channel-preserving') {
    const sources = ['gray', 'r', 'g', 'b'];
    const channelMap: Record<string, string> = {};
    tones.forEach((channel, index) => {
      channelMap[sources[index] ?? `channel-${index}`] = channel.id;
    });
    return { mode, channelMap };
  }
  return { mode, matrix: tones.length === 0 ? [] : tones.map(() => [1]) };
}

export function ProductionPanel(scope: PanelScope): HTMLElement {
  const { i18n, state } = scope;
  const document = state.draft;
  if (document === null) return el('div');

  const identity: HTMLElement[] = [];
  if (state.isNew) {
    identity.push(
      inputField({
        id: 'profile-id',
        label: i18n.t('halftone.field.id'),
        value: scope.text('profile-id', document.id),
        hint: i18n.t('halftone.field.idHint'),
        mono: true,
        onCommit: (text) => {
          const trimmed = text.trim();
          if (trimmed === '') return scope.reject('profile-id', text);
          scope.draft((current) => withIdentity(current, { id: trimmed }));
          return true;
        },
      }),
    );
  } else {
    identity.push(
      StatusRow(i18n.t('halftone.field.id'), document.id),
      el('p', { className: 'rfc-field__hint', text: i18n.t('halftone.production.idLocked') }),
    );
  }
  identity.push(
    inputField({
      id: 'profile-version',
      label: i18n.t('halftone.field.version'),
      value: scope.text('profile-version', document.version),
      mono: true,
      onCommit: (text) => {
        scope.draft((current) => withIdentity(current, { version: text }));
        return true;
      },
    }),
    inputField({
      id: 'profile-process-kind',
      label: i18n.t('halftone.field.processKind'),
      value: scope.text('profile-process-kind', document.processKind),
      onCommit: (text) => {
        scope.draft((current) => withIdentity(current, { processKind: text }));
        return true;
      },
    }),
  );

  const minimumCell = inputField({
    id: 'profile-minimum-cell-pixels',
    label: i18n.t('halftone.field.minimumCellPixels'),
    value: scope.text(
      'profile-minimum-cell-pixels',
      document.constraints.minimumCellPixels === null
        ? ''
        : String(document.constraints.minimumCellPixels),
    ),
    hint: i18n.t('halftone.field.optionalHint'),
    inputMode: 'decimal',
    mono: true,
    onCommit: (text) => {
      const value = numberOrNull(text);
      if (value === undefined || (value !== null && value <= 0)) {
        return scope.reject('profile-minimum-cell-pixels', text);
      }
      scope.draft((current) => withConstraints(current, { minimumCellPixels: value }));
      return true;
    },
  });

  const minimumSamples = inputField({
    id: 'profile-minimum-input-samples',
    label: i18n.t('halftone.field.minimumInputSamples'),
    value: scope.text(
      'profile-minimum-input-samples',
      document.constraints.minimumInputSamplesPerScreenLine === null
        ? ''
        : String(document.constraints.minimumInputSamplesPerScreenLine),
    ),
    hint: i18n.t('halftone.field.optionalHint'),
    inputMode: 'decimal',
    mono: true,
    onCommit: (text) => {
      const value = numberOrNull(text);
      if (value === undefined || (value !== null && value <= 0)) {
        return scope.reject('profile-minimum-input-samples', text);
      }
      scope.draft((current) =>
        withConstraints(current, { minimumInputSamplesPerScreenLine: value }),
      );
      return true;
    },
  });

  const separationFields: HTMLElement[] = [];
  if (document.separation.mode === 'channel-preserving') {
    separationFields.push(
      inputField({
        id: 'profile-channel-map',
        label: i18n.t('halftone.field.channelMap'),
        value: scope.text('profile-channel-map', formatChannelMap(document.separation.channelMap)),
        hint: i18n.t('halftone.field.channelMapHint'),
        mono: true,
        multiline: true,
        onCommit: (text) => {
          const map = parseChannelMap(text);
          if (map === null) return scope.reject('profile-channel-map', text);
          scope.draft((current) =>
            withSeparation(current, { mode: 'channel-preserving', channelMap: map }),
          );
          return true;
        },
      }),
    );
  } else {
    separationFields.push(
      inputField({
        id: 'profile-matrix',
        label: i18n.t('halftone.field.matrix'),
        value: scope.text('profile-matrix', formatMatrix(document.separation.matrix)),
        hint: i18n.t('halftone.field.matrixHint'),
        mono: true,
        multiline: true,
        onCommit: (text) => {
          const matrix = parseMatrix(text);
          if (matrix === null) return scope.reject('profile-matrix', text);
          scope.draft((current) => withSeparation(current, { mode: 'linear-mixing', matrix }));
          return true;
        },
      }),
    );
  }

  return el('div', { className: 'rfc-stack' }, [
    Card(i18n.t('halftone.production.identity'), identity),
    Card(i18n.t('halftone.production.output'), [
      inputField({
        id: 'profile-dpi',
        label: i18n.t('halftone.field.dpi'),
        value: scope.text('profile-dpi', String(document.output.dpi)),
        inputMode: 'numeric',
        mono: true,
        onCommit: (text) => {
          const value = numberOrNull(text);
          if (value === null || value === undefined || value <= 0) {
            return scope.reject('profile-dpi', text);
          }
          scope.draft((current) => withOutput(current, { dpi: value }));
          return true;
        },
      }),
      inputField({
        id: 'profile-allowed-resolutions',
        label: i18n.t('halftone.field.allowedResolutions'),
        value: scope.text(
          'profile-allowed-resolutions',
          document.output.allowedResolutions === null
            ? ''
            : document.output.allowedResolutions.join(', '),
        ),
        hint: i18n.t('halftone.field.optionalHint'),
        mono: true,
        onCommit: (text) => {
          const trimmed = text.trim();
          if (trimmed === '') {
            scope.draft((current) => withOutput(current, { allowedResolutions: null }));
            return true;
          }
          const parts = trimmed.split(',').map((value) => Number(value.trim()));
          if (parts.length === 0 || parts.some((value) => !Number.isFinite(value) || value <= 0)) {
            return scope.reject('profile-allowed-resolutions', text);
          }
          scope.draft((current) => withOutput(current, { allowedResolutions: parts }));
          return true;
        },
      }),
    ]),
    Card(i18n.t('halftone.production.constraints'), [minimumCell, minimumSamples]),
    Card(i18n.t('halftone.production.separation'), [
      selectField({
        id: 'profile-separation-mode',
        label: i18n.t('halftone.field.separationMode'),
        value: document.separation.mode,
        choices: PROFILE_SEPARATION_MODES.map((mode) => ({
          value: mode,
          label: labelFor(i18n, SEPARATION_KEYS, mode),
        })),
        onCommit: (value) => {
          const mode = asSeparationMode(value);
          if (mode === null || mode === document.separation.mode) return;
          scope.draft((current) => withSeparation(current, initialSeparation(current, mode)));
        },
      }),
      ...separationFields,
    ]),
  ]);
}
