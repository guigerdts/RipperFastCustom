/** Labelled form controls for the Halftone Studio levels. */

import { el } from '../../dom';

export interface InputFieldOptions {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  readonly placeholder?: string;
  readonly mono?: boolean;
  readonly multiline?: boolean;
  readonly inputMode?: 'text' | 'decimal' | 'numeric';
  /**
   * Applies the typed text. Returning `false` rejects it: the control keeps the
   * typed text and marks itself invalid, and the screen never re-renders over an
   * unaccepted edit.
   */
  readonly onCommit: (text: string) => boolean;
}

function controlId(options: InputFieldOptions): string {
  return options.id;
}

function wrapper(options: InputFieldOptions, control: HTMLElement): HTMLElement {
  const parts: HTMLElement[] = [
    el('label', {
      className: 'rfc-field__label',
      attrs: { for: controlId(options) },
      text: options.label,
    }),
    control,
  ];
  if (options.hint !== undefined) {
    parts.push(el('span', { className: 'rfc-field__hint', text: options.hint }));
  }
  return el('div', { className: 'rfc-field' }, parts);
}

/** Text, numeric or multi-line input that validates on commit, not per keystroke. */
export function inputField(options: InputFieldOptions): HTMLElement {
  const common = {
    className: `rfc-input${options.mono === true ? ' rfc-input--mono' : ''}`,
    attrs: { id: controlId(options) },
  };

  const control =
    options.multiline === true
      ? el('textarea', {
          ...common,
          attrs: { ...common.attrs, rows: '3' },
          text: options.value,
        })
      : el('input', {
          ...common,
          attrs: {
            ...common.attrs,
            type: 'text',
            ...(options.inputMode === undefined ? {} : { inputmode: options.inputMode }),
            ...(options.placeholder === undefined ? {} : { placeholder: options.placeholder }),
          },
        });
  if (!options.multiline) control.value = options.value;

  control.addEventListener('change', () => {
    const accepted = options.onCommit(control.value);
    control.classList.toggle('rfc-input--invalid', !accepted);
    control.setAttribute('aria-invalid', accepted ? 'false' : 'true');
  });

  return wrapper(options, control);
}

export interface SelectFieldOptions {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly hint?: string;
  readonly choices: readonly { readonly value: string; readonly label: string }[];
  readonly onCommit: (value: string) => void;
}

export function selectField(options: SelectFieldOptions): HTMLElement {
  const select = el('select', {
    className: 'rfc-input rfc-select',
    attrs: { id: options.id },
  });
  for (const choice of options.choices) {
    const option = el('option', { text: choice.label, attrs: { value: choice.value } });
    if (choice.value === options.value) option.selected = true;
    select.appendChild(option);
  }
  select.addEventListener('change', () => options.onCommit(select.value));
  return wrapper({ ...options, onCommit: () => true }, select);
}

export function checkboxField(options: {
  readonly id: string;
  readonly label: string;
  readonly checked: boolean;
  readonly onCommit: (checked: boolean) => void;
}): HTMLElement {
  const input = el('input', {
    className: 'rfc-checkbox',
    attrs: { id: options.id, type: 'checkbox' },
  });
  input.checked = options.checked;
  input.addEventListener('change', () => options.onCommit(input.checked));
  return el('div', { className: 'rfc-field rfc-field--inline' }, [
    input,
    el('label', {
      className: 'rfc-field__label',
      attrs: { for: options.id },
      text: options.label,
    }),
  ]);
}
