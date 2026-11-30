import type { AppContext } from '../../../app/context';
import type { TranslationKey } from '../../../i18n';
import type { ProfileIssue } from '../../../modules/halftone-studio/profiles/diagnostics';
import { issueFieldId } from '../../../modules/halftone-studio/profiles/issue-labels';
import type {
  HalftoneLevel,
  HalftoneWorkspaceState,
  ProfileStorageMode,
} from '../../../modules/halftone-studio/workspace';
import type { ProductionProfileDocument } from '../../../modules/halftone-studio/profiles/model';
import { Badge, Button, EmptyState } from '../../components';
import { clear, el } from '../../dom';
import { onDispose } from '../../lifecycle';
import {
  LevelTabs,
  NoticeBar,
  PreviewPanel,
  ProfileList,
  DiagnosticsPanel,
  TransferPanel,
} from './parts';
import { AdvancedPanel, BasicPanel, type PanelScope } from './panels';
import { ProductionPanel } from './production-panel';

const STORAGE_KEYS: Readonly<Record<ProfileStorageMode, TranslationKey>> = {
  'plugin-data': 'halftone.storage.pluginData',
  session: 'halftone.storage.session',
};

const LEVEL_FOR_PATH: readonly { readonly prefix: string; readonly level: HalftoneLevel }[] = [
  { prefix: 'channels[', level: 'advanced' },
  { prefix: 'metadata.', level: 'advanced' },
  { prefix: 'separation.', level: 'production' },
  { prefix: 'output.', level: 'production' },
  { prefix: 'constraints.', level: 'production' },
  { prefix: 'id', level: 'production' },
  { prefix: 'version', level: 'production' },
  { prefix: 'processKind', level: 'production' },
];

function levelForPath(path: string): HalftoneLevel {
  for (const entry of LEVEL_FOR_PATH) {
    if (path.startsWith(entry.prefix)) return entry.level;
  }
  return 'production';
}

/**
 * First professional Halftone Studio profile surface.
 *
 * Reads only `AppContext`, never a host module: the workspace owns the state and
 * the repository, and this screen renders it. The three levels are views over
 * the same document; switching levels never copies or transforms it. A preview
 * area is reserved and clearly marked unavailable — no halftone is simulated.
 */
export function HalftoneStudioScreen(context: AppContext): HTMLElement {
  const { i18n, profiles, profileTransfer } = context;
  const root = el('div', { className: 'rfc-halftone' });

  const raw = new Map<string, string>();
  let transferMode: 'import' | 'export' | null = null;
  let transferText = '';
  let transferNotice: { readonly tone: 'ok' | 'danger'; readonly text: string } | null = null;
  let confirmDelete = false;
  let focusAfterRender: string | null = null;

  function scopeFor(state: HalftoneWorkspaceState): PanelScope {
    return {
      i18n,
      state,
      text: (fieldId, derived) => raw.get(fieldId) ?? derived,
      reject: (fieldId, text) => {
        raw.set(fieldId, text);
        return false;
      },
      draft: (updater: (document: ProductionProfileDocument) => ProductionProfileDocument) => {
        raw.clear();
        profiles.draft(updater);
      },
    };
  }

  function rememberFocus(): void {
    const active = document.activeElement;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      if (active.id !== '') focusAfterRender = active.id;
    }
  }

  function restoreFocus(): void {
    if (focusAfterRender === null) return;
    const target = root.querySelector<HTMLElement>(`[id="${focusAfterRender}"]`);
    focusAfterRender = null;
    if (target === null) return;
    target.focus();
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const end = target.value.length;
      target.setSelectionRange(end, end);
    }
  }

  function focusIssue(issue: ProfileIssue): void {
    const fieldId = issueFieldId(issue.path);
    if (fieldId === null) return;
    const level = levelForPath(issue.path);
    focusAfterRender = fieldId;
    if (profiles.getState().level === level) render();
    else profiles.setLevel(level);
  }

  function toolbar(state: HalftoneWorkspaceState): HTMLElement {
    const hasDraft = state.draft !== null;
    const buttons: HTMLElement[] = [
      Button(i18n.t('halftone.actions.new'), () => profiles.newProfile(), {
        variant: 'primary',
        id: 'rfc-profile-new',
      }),
      Button(i18n.t('halftone.actions.save'), () => void profiles.save(), {
        variant: 'primary',
        id: 'rfc-profile-save',
        disabled: !hasDraft,
      }),
      Button(i18n.t('halftone.actions.discard'), () => profiles.discard(), {
        id: 'rfc-profile-discard',
        disabled: !hasDraft || !state.dirty,
      }),
      Button(i18n.t('halftone.actions.duplicate'), () => void profiles.duplicate(), {
        id: 'rfc-profile-duplicate',
        disabled: state.stored === null || state.dirty,
      }),
      Button(
        i18n.t('halftone.actions.import'),
        () => {
          transferMode = 'import';
          transferText = '';
          transferNotice = null;
          confirmDelete = false;
          render();
        },
        { id: 'rfc-profile-import' },
      ),
      Button(
        i18n.t('halftone.actions.export'),
        () => {
          transferMode = 'export';
          transferText = profiles.exportJson() ?? '';
          transferNotice = null;
          confirmDelete = false;
          render();
        },
        { id: 'rfc-profile-export', disabled: !hasDraft },
      ),
    ];

    const deletable = state.stored !== null && !state.dirty;
    if (confirmDelete) {
      buttons.push(
        Button(
          i18n.t('halftone.actions.confirmDelete'),
          () => {
            const id = profiles.getState().stored?.id;
            confirmDelete = false;
            if (id !== undefined) void profiles.remove(id);
            render();
          },
          { variant: 'danger', id: 'rfc-profile-delete-confirm', disabled: !deletable },
        ),
        Button(
          i18n.t('halftone.actions.cancel'),
          () => {
            confirmDelete = false;
            render();
          },
          { variant: 'ghost' },
        ),
      );
    } else {
      buttons.push(
        Button(
          i18n.t('halftone.actions.delete'),
          () => {
            confirmDelete = true;
            render();
          },
          {
            variant: 'danger',
            id: 'rfc-profile-delete',
            disabled: !deletable,
            title: state.dirty ? i18n.t('halftone.notice.unsaved_changes') : undefined,
          },
        ),
      );
    }

    return el('div', { className: 'rfc-toolbar' }, buttons);
  }

  /**
   * An import lands as a draft under one of two codes: `imported` when the id
   * was free, `imported_renamed` when it collided with a stored profile and was
   * reassigned. Both mean the transfer panel did its job and can close.
   */
  function importLanded(): boolean {
    const code = profiles.getState().notice?.code;
    return code === 'imported' || code === 'imported_renamed';
  }

  function transferSection(): HTMLElement | null {
    if (transferMode === null) return null;

    const section = TransferPanel(i18n, transferMode, transferText, profileTransfer, {
      onChange: (text) => {
        transferText = text;
      },
      onLoad: () => {
        profiles.importJson(transferText);
        if (importLanded()) {
          transferMode = null;
          transferText = '';
        }
        render();
      },
      onOpenFile: () => {
        if (profileTransfer === null) return;
        void profileTransfer.load().then((result) => {
          if (result.ok) {
            profiles.importJson(result.value.text);
            if (importLanded()) transferMode = null;
            transferNotice = null;
          } else if (result.reason === 'unavailable') {
            transferNotice = { tone: 'danger', text: i18n.t('halftone.transfer.unavailable') };
          } else if (result.reason === 'failed') {
            transferNotice = {
              tone: 'danger',
              text: result.message ?? i18n.t('halftone.transfer.invalid'),
            };
          }
          render();
        });
      },
      onSaveFile: () => {
        if (profileTransfer === null) return;
        const text = profiles.exportJson();
        const name = profiles.getState().draft;
        if (text === null || name === null) return;
        const suggested = `${name.id}.json`;
        void profileTransfer.save(suggested, text).then((result) => {
          if (result.ok) {
            transferNotice = {
              tone: 'ok',
              text: i18n.t('halftone.transfer.saved', { name: result.value.fileName }),
            };
          } else if (result.reason === 'failed') {
            transferNotice = {
              tone: 'danger',
              text: result.message ?? i18n.t('halftone.transfer.invalid'),
            };
          }
          render();
        });
      },
      onClose: () => {
        transferMode = null;
        transferNotice = null;
        render();
      },
    });

    if (transferNotice !== null) {
      section.appendChild(
        el('p', {
          className: `rfc-notice rfc-notice--${transferNotice.tone}`,
          text: transferNotice.text,
          attrs: { role: 'alert' },
        }),
      );
    }
    return section;
  }

  function content(state: HalftoneWorkspaceState): HTMLElement {
    const scope = scopeFor(state);
    const panel =
      state.draft === null
        ? EmptyState(i18n.t('halftone.empty.title'), i18n.t('halftone.empty.body'))
        : state.level === 'basic'
          ? BasicPanel(scope)
          : state.level === 'advanced'
            ? AdvancedPanel(scope)
            : ProductionPanel(scope);

    const issues = [...state.issues, ...state.pendingIssues];
    const transfer = transferSection();

    return el('div', { className: 'rfc-halftone__content' }, [
      LevelTabs(i18n, state.level, (level) => profiles.setLevel(level)),
      ...(transfer === null ? [] : [transfer]),
      panel,
      DiagnosticsPanel(i18n, issues, (path) => {
        const issue = issues.find((candidate) => candidate.path === path);
        if (issue !== undefined) focusIssue(issue);
      }),
      PreviewPanel(i18n, state.draft),
    ]);
  }

  function render(): void {
    const state = profiles.getState();
    rememberFocus();
    clear(root);

    const storageBadge = Badge(
      i18n.t(STORAGE_KEYS[state.storage]),
      state.storage === 'plugin-data' ? 'accent' : 'warn',
    );
    if (state.storage === 'session') {
      storageBadge.setAttribute('title', i18n.t('halftone.storage.sessionHint'));
    }

    root.appendChild(
      el('div', { className: 'rfc-halftone__layout' }, [
        el('header', { className: 'rfc-halftone__header' }, [
          el('div', {}, [
            el('h1', { className: 'rfc-screen__title', text: i18n.t('halftone.title') }),
            el('p', { className: 'rfc-screen__subtitle', text: i18n.t('halftone.subtitle') }),
          ]),
          el('div', { className: 'rfc-halftone__badges' }, [
            state.draft === null
              ? null
              : Badge(
                  i18n.t(state.dirty ? 'halftone.dirty' : 'halftone.clean'),
                  state.dirty ? 'warn' : 'ok',
                ),
            storageBadge,
          ]),
        ]),
        toolbar(state),
        ...(state.notice === null ? [] : [NoticeBar(i18n, state.notice)]),
        el('div', { className: 'rfc-halftone__body' }, [
          el('aside', { className: 'rfc-halftone__side' }, [
            ProfileList(i18n, state, (id) => void profiles.select(id)),
          ]),
          content(state),
        ]),
      ]),
    );

    restoreFocus();
  }

  const unsubscribe = profiles.subscribe(() => render());

  onDispose(root, unsubscribe);
  render();
  void profiles.refresh();

  return root;
}
