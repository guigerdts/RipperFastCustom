/**
 * Screen lifecycle hook.
 *
 * The shell builds a fresh screen element on every navigation and locale change.
 * A screen that subscribes to a service must be able to release that
 * subscription when its element is replaced; this symbol is how the shell asks.
 * It is a symbol, not a method name, so it can never collide with a screen's own
 * DOM surface.
 */

export const SCREEN_DISPOSE = Symbol('rfc.screen.dispose');

export interface DisposableElement extends HTMLElement {
  [SCREEN_DISPOSE]?: () => void;
}

/** Registers the function the shell calls before discarding `element`. */
export function onDispose<T extends HTMLElement>(element: T, dispose: () => void): T {
  (element as DisposableElement)[SCREEN_DISPOSE] = dispose;
  return element;
}

/** Releases the screen's resources, if it registered any. */
export function disposeScreen(element: HTMLElement): void {
  const dispose = (element as DisposableElement)[SCREEN_DISPOSE];
  if (dispose !== undefined) dispose();
}
