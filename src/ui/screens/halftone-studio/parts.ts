/** Presentational pieces of the Halftone Studio screen. */

import type { I18nService, TranslationKey } from '../../../i18n';
import type { ProductionProfileDocument } from '../../../modules/halftone-studio/profiles/model';
import type { ProfileIssue } from '../../../modules/halftone-studio/profiles/diagnostics';
import {
  issueFieldId,
  issueMessageKey,
  severityKey,
} from '../../../modules/halftone-studio/profiles/issue-labels';
import type {
  HalftoneLevel,
  HalftoneWorkspaceState,
  WorkspaceNotice,
  WorkspaceNoticeCode,
} from '../../../modules/halftone-studio/workspace';
import type { ProfileTransfer } from '../../../adapters/photoshop/profileTransfer';
import { Badge, Button, EmptyState, type BadgeTone } from '../../components';
import { el, type Child } from '../../dom';

export const LEVEL_KEYS: Readonly<Record<HalftoneLevel, TranslationKey>> = {
  basic: 'halftone.levels.basic',
  advanced: 'halftone.levels.advanced',
  production: 'halftone.levels.production',
};

const NOTICE_KEYS: Readonly<Record<WorkspaceNoticeCode, TranslationKey>> = {
  saved: 'halftone.notice.saved',
  created: 'halftone.notice.created',
  duplicated: 'halftone.notice.duplicated',
  deleted: 'halftone.notice.deleted',
  discarded: 'halftone.notice.discarded',
  imported: 'halftone.notice.imported',
  imported_renamed: 'halftone.notice.imported_renamed',
  conflict: 'halftone.notice.conflict',
  not_found: 'halftone.notice.not_found',
  invalid: 'halftone.notice.invalid',
  corrupt: 'halftone.notice.corrupt',
  storage: 'halftone.notice.storage',
  unsaved_changes: 'halftone.notice.unsaved_changes',
  no_selection: 'halftone.notice.no_selection',
  id_locked: 'halftone.notice.id_locked',
};

const NOTICE_TONES: Readonly<Record<WorkspaceNotice['tone'], BadgeTone>> = {
  ok: 'ok',
  warn: 'warn',
  danger: 'danger',
  info: 'accent',
};

const SEVERITY_TONES: Readonly<Record<ProfileIssue['severity'], BadgeTone>> = {
  error: 'danger',
  warning: 'warn',
  info: 'accent',
};

export const DOT_SHAPE_KEYS: Readonly<Record<string, TranslationKey>> = {
  round: 'halftone.dotShape.round',
  elliptical: 'halftone.dotShape.elliptical',
  square: 'halftone.dotShape.square',
};

export const DATA_KIND_KEYS: Readonly<Record<string, TranslationKey>> = {
  tone: 'halftone.dataKind.tone',
  mask: 'halftone.dataKind.mask',
};

export const SEPARATION_KEYS: Readonly<Record<string, TranslationKey>> = {
  'channel-preserving': 'halftone.separation.channelPreserving',
  'linear-mixing': 'halftone.separation.linearMixing',
};

export function labelFor(
  i18n: I18nService,
  keys: Readonly<Record<string, TranslationKey>>,
  value: string,
): string {
  const key = keys[value];
  return key === undefined ? value : i18n.t(key);
}

/** One localized bar for the workspace's last outcome. */
export function NoticeBar(i18n: I18nService, notice: WorkspaceNotice): HTMLElement {
  return el('p', {
    className: `rfc-notice rfc-notice--${NOTICE_TONES[notice.tone]}`,
    text: i18n.t(NOTICE_KEYS[notice.code], notice.params),
    attrs: { role: 'status' },
  });
}

export function LevelTabs(
  i18n: I18nService,
  active: HalftoneLevel,
  onSelect: (level: HalftoneLevel) => void,
): HTMLElement {
  const tabs = (Object.keys(LEVEL_KEYS) as HalftoneLevel[]).map((level) =>
    el('button', {
      className: `rfc-tab${level === active ? ' rfc-tab--active' : ''}`,
      text: i18n.t(LEVEL_KEYS[level]),
      attrs: { type: 'button', 'data-level': level, 'aria-pressed': String(level === active) },
      onClick: () => onSelect(level),
    }),
  );
  return el('div', { className: 'rfc-tabs', attrs: { role: 'tablist' } }, tabs);
}

/**
 * Status cell of a profile row. A block wrapper keeps the badge on its own line
 * and clear of the name and id; the badge itself stays inline.
 */
function profileStatus(badge: HTMLElement | null): HTMLElement {
  return el('div', { className: 'rfc-profile__status' }, [badge]);
}

/**
 * A selectable profile row.
 *
 * Deliberately a `div` and not a native `<button>`: in UXP the button did not
 * lay these children out as separate boxes and rendered them as one clipped text
 * run ("Prueba1profile-1Guar…"). A `div` keeps each field its own element, which
 * is what gives the row its hierarchy. `role` and `tabindex` plus the key
 * handler preserve the button behaviour for keyboard and assistive use.
 */
function profileRow(
  className: string,
  attrs: Readonly<Record<string, string>>,
  children: readonly Child[],
  onSelect: () => void,
): HTMLElement {
  const row = el(
    'div',
    { className, attrs: { ...attrs, role: 'button', tabindex: '0' }, onClick: onSelect },
    children,
  );
  row.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onSelect();
  });
  return row;
}

export function ProfileList(
  i18n: I18nService,
  state: HalftoneWorkspaceState,
  onSelect: (id: string) => void,
): HTMLElement {
  const items: HTMLElement[] = [];

  if (state.isNew && state.draft !== null) {
    items.push(
      el('div', { className: 'rfc-profile rfc-profile--draft' }, [
        el('span', { className: 'rfc-profile__name', text: state.draft.metadata.name }),
        el('span', { className: 'rfc-profile__id', text: state.draft.id }),
        profileStatus(Badge(i18n.t('halftone.list.unsaved'), 'warn')),
      ]),
    );
  }

  for (const document of state.listing.documents) {
    if (state.isNew && document.id === state.draft?.id) continue;
    const active = document.id === state.selectedId;
    items.push(
      profileRow(
        `rfc-profile${active ? ' rfc-profile--active' : ''}`,
        { 'data-profile': document.id },
        [
          el('span', { className: 'rfc-profile__name', text: document.metadata.name }),
          el('span', { className: 'rfc-profile__id', text: document.id }),
          profileStatus(Badge(i18n.t('halftone.clean'), 'ok')),
        ],
        () => onSelect(document.id),
      ),
    );
  }

  for (const problem of state.listing.problems) {
    items.push(
      profileRow(
        'rfc-profile rfc-profile--problem',
        { 'data-problem': problem.id },
        [
          el('span', { className: 'rfc-profile__name', text: problem.id }),
          profileStatus(Badge(i18n.t('halftone.list.problemBadge'), 'danger')),
        ],
        () => onSelect(problem.id),
      ),
    );
  }

  if (items.length === 0) {
    items.push(el('p', { className: 'rfc-list__empty', text: i18n.t('halftone.list.empty') }));
  }

  return el('section', { className: 'rfc-card rfc-list' }, [
    el('h2', { className: 'rfc-card__title', text: i18n.t('halftone.list.title') }),
    ...items,
    ...(state.listing.storageError === null
      ? []
      : [el('p', { className: 'rfc-list__error', text: state.listing.storageError })]),
  ]);
}

export function DiagnosticsPanel(
  i18n: I18nService,
  issues: readonly ProfileIssue[],
  onFocus: (path: string) => void,
): HTMLElement {
  const errors = issues.filter((issue) => issue.severity === 'error').length;
  const warnings = issues.filter((issue) => issue.severity === 'warning').length;

  const rows = issues.map((issue) => {
    const fieldId = issueFieldId(issue.path);
    const details =
      issue.details === undefined
        ? null
        : Object.entries(issue.details)
            .map(([key, value]) => `${key}=${String(value)}`)
            .join(' · ');

    return el('li', { className: 'rfc-issue' }, [
      el('div', { className: 'rfc-issue__head' }, [
        Badge(i18n.t(severityKey(issue.severity)), SEVERITY_TONES[issue.severity]),
        el('code', { className: 'rfc-issue__code', text: issue.code }),
      ]),
      el('p', { className: 'rfc-issue__message', text: i18n.t(issueMessageKey(issue.code)) }),
      el('div', { className: 'rfc-issue__meta' }, [
        el('span', { className: 'rfc-issue__path', text: issue.path }),
        fieldId === null
          ? null
          : Button(i18n.t('halftone.diagnostics.focus'), () => onFocus(issue.path), {
              variant: 'ghost',
            }),
      ]),
      details === null ? null : el('p', { className: 'rfc-issue__details', text: details }),
    ]);
  });

  return el('section', { className: 'rfc-card' }, [
    el('div', { className: 'rfc-card__head' }, [
      el('h2', { className: 'rfc-card__title', text: i18n.t('halftone.diagnostics.title') }),
      issues.length === 0
        ? null
        : Badge(
            i18n.t('halftone.diagnostics.count', { errors, warnings }),
            errors > 0 ? 'danger' : 'warn',
          ),
    ]),
    issues.length === 0
      ? el('p', { className: 'rfc-list__empty', text: i18n.t('halftone.diagnostics.empty') })
      : el('ul', { className: 'rfc-issues' }, rows),
  ]);
}

export function PreviewPanel(
  i18n: I18nService,
  document: ProductionProfileDocument | null,
): HTMLElement {
  const head = el('div', { className: 'rfc-card__head' }, [
    el('h2', { className: 'rfc-card__title', text: i18n.t('halftone.preview.title') }),
    Badge(i18n.t('halftone.preview.unavailable'), 'muted'),
  ]);

  if (document === null) {
    return el('section', { className: 'rfc-card rfc-preview' }, [
      head,
      EmptyState(
        i18n.t('halftone.preview.unavailable'),
        i18n.t('halftone.preview.unavailableReason'),
      ),
    ]);
  }

  const channels = document.channels.map((channel) =>
    el('div', { className: 'rfc-preview__channel' }, [
      el('span', {
        className: 'rfc-swatch',
        attrs: { style: `background:${channel.displayColor ?? 'transparent'}` },
      }),
      el('span', { className: 'rfc-preview__ink', text: channel.inkName }),
      el('span', {
        className: 'rfc-mono',
        text: `${channel.screening.lpi} LPI · ${channel.screening.angle}° · ${labelFor(
          i18n,
          DOT_SHAPE_KEYS,
          channel.screening.dotShape,
        )}`,
      }),
    ]),
  );

  return el('section', { className: 'rfc-card rfc-preview' }, [
    head,
    el('p', {
      className: 'rfc-preview__reason',
      text: i18n.t('halftone.preview.unavailableReason'),
    }),
    el('h3', { className: 'rfc-card__subtitle', text: i18n.t('halftone.preview.screening') }),
    el('div', { className: 'rfc-preview__channels' }, channels),
    el('div', { className: 'rfc-preview__frame' }, [
      el('span', {
        className: 'rfc-preview__result',
        text: i18n.t('halftone.preview.notGenerated'),
      }),
    ]),
  ]);
}

export interface TransferPanelActions {
  readonly onChange: (text: string) => void;
  readonly onLoad: () => void;
  readonly onOpenFile: () => void;
  readonly onSaveFile: () => void;
  readonly onClose: () => void;
}

export function TransferPanel(
  i18n: I18nService,
  mode: 'import' | 'export',
  text: string,
  transfer: ProfileTransfer | null,
  actions: TransferPanelActions,
): HTMLElement {
  const isImport = mode === 'import';
  const textarea = el('textarea', {
    className: 'rfc-input rfc-input--mono rfc-transfer__text',
    attrs: {
      id: 'rfc-transfer-text',
      rows: '8',
      ...(isImport
        ? { placeholder: i18n.t('halftone.transfer.importPlaceholder') }
        : { readonly: 'readonly' }),
    },
  });
  textarea.value = text;
  textarea.addEventListener('input', () => actions.onChange(textarea.value));

  const fileActions: HTMLElement[] = [];
  if (isImport) {
    fileActions.push(
      Button(i18n.t('halftone.actions.loadFromText'), actions.onLoad, { variant: 'primary' }),
    );
    if (transfer !== null) {
      fileActions.push(
        Button(i18n.t('halftone.actions.openFile'), actions.onOpenFile, { variant: 'ghost' }),
      );
    }
  } else if (transfer === null) {
    fileActions.push(
      el('p', { className: 'rfc-field__hint', text: i18n.t('halftone.actions.copyHint') }),
    );
  } else {
    fileActions.push(
      Button(i18n.t('halftone.actions.writeFile'), actions.onSaveFile, { variant: 'primary' }),
    );
  }
  if (transfer === null) {
    fileActions.push(
      el('p', { className: 'rfc-field__hint', text: i18n.t('halftone.transfer.unavailable') }),
    );
  }

  return el('section', { className: 'rfc-card rfc-transfer' }, [
    el('div', { className: 'rfc-card__head' }, [
      el('h2', {
        className: 'rfc-card__title',
        text: i18n.t(isImport ? 'halftone.transfer.importTitle' : 'halftone.transfer.exportTitle'),
      }),
      Button(i18n.t('halftone.actions.cancel'), actions.onClose, { variant: 'ghost' }),
    ]),
    textarea,
    el('div', { className: 'rfc-transfer__actions' }, fileActions),
  ]);
}
