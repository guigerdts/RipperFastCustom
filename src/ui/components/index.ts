import { el, type Child } from '../dom';

export type BadgeTone = 'accent' | 'ok' | 'warn' | 'danger' | 'muted';

/** Titled content block. */
export function Card(title: string, children: readonly Child[] = []): HTMLElement {
  return el('section', { className: 'rfc-card' }, [
    el('h2', { className: 'rfc-card__title', text: title }),
    ...children,
  ]);
}

export function Badge(text: string, tone: BadgeTone = 'muted'): HTMLElement {
  return el('span', { className: `rfc-badge rfc-badge--${tone}`, text });
}

/** Label/value line used by the dashboard and settings readouts. */
export function StatusRow(label: string, value: string | Node): HTMLElement {
  const valueNode =
    typeof value === 'string'
      ? el('span', { className: 'rfc-status-row__value', text: value })
      : value;
  return el('div', { className: 'rfc-status-row' }, [
    el('span', { className: 'rfc-status-row__label', text: label }),
    valueNode,
  ]);
}

/** Explicit "nothing implemented here yet" block — never a fake screen. */
export function EmptyState(
  title: string,
  body: string,
  children: readonly Child[] = [],
): HTMLElement {
  return el('div', { className: 'rfc-empty' }, [
    el('h3', { className: 'rfc-empty__title', text: title }),
    el('p', { className: 'rfc-empty__body', text: body }),
    ...children,
  ]);
}

export type ButtonVariant = 'default' | 'primary' | 'danger' | 'ghost';

export interface ButtonOptions {
  readonly variant?: ButtonVariant;
  readonly disabled?: boolean;
  readonly title?: string;
  readonly id?: string;
}

/** Toolbar/form button; disabled state is explicit, never implied by styling. */
export function Button(
  label: string,
  onClick: () => void,
  options: ButtonOptions = {},
): HTMLButtonElement {
  const button = el('button', {
    className: `rfc-button rfc-button--${options.variant ?? 'default'}`,
    text: label,
    attrs: { type: 'button' },
    onClick,
  });
  if (options.title !== undefined) button.setAttribute('title', options.title);
  if (options.id !== undefined) button.id = options.id;
  if (options.disabled === true) button.disabled = true;
  return button;
}
