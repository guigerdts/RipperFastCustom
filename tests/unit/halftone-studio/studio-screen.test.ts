import { beforeEach, describe, expect, it } from 'vitest';

import { createAppContext } from '../../../src/app/bootstrap';
import { HalftoneStudioScreen } from '../../../src/ui/screens/halftone-studio/HalftoneStudioScreen';
import { serializeProfileDocument } from '../../../src/modules/halftone-studio/profiles/serialization';
import { validProfile } from '../../helpers/profileFixtures';
import {
  createFakeLoader,
  createFakePhotoshopModule,
  createFakeUxpModule,
} from '../../helpers/fakeHost';

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function mount(): { root: HTMLElement; context: ReturnType<typeof createAppContext> } {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const context = createAppContext({
    loader: createFakeLoader({
      photoshop: createFakePhotoshopModule({ document: {} }),
      uxp: createFakeUxpModule(),
    }),
  });
  root.appendChild(HalftoneStudioScreen(context));
  return { root, context };
}

function click(root: HTMLElement, selector: string): void {
  const button = root.querySelector<HTMLButtonElement>(selector);
  expect(button, selector).not.toBeNull();
  button?.click();
}

function commitText(root: HTMLElement, selector: string, value: string): void {
  const control = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  expect(control, selector).not.toBeNull();
  if (control === null) return;
  control.value = value;
  control.dispatchEvent(new Event('input'));
  control.dispatchEvent(new Event('change'));
}

describe('Halftone Studio screen', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders the profile surface with the three levels over one document', async () => {
    const { root } = mount();
    await flush();

    expect(root.textContent).toContain('Halftone Studio');
    expect(root.querySelectorAll('.rfc-tab')).toHaveLength(3);
    expect(root.textContent).toContain('Perfiles');
    expect(root.textContent).toContain('No hay perfiles guardados.');
    expect(root.textContent).toContain('Diagnósticos');
    expect(root.textContent).toContain('Sin previsualización disponible');
  });

  it('creates an unsaved draft at the advanced level and reports it as dirty', async () => {
    const { root } = mount();
    await flush();

    click(root, '#rfc-profile-new');
    await flush();

    expect(root.querySelector('.rfc-tab--active')?.textContent).toBe('Avanzado');
    expect(root.textContent).toContain('Cambios sin guardar');
    expect(root.querySelector('#profile-name')).not.toBeNull();
    expect(root.textContent).toContain('Sin guardar');
  });

  it('renders the identity controls as form controls styled by the shared input rule', async () => {
    const { root } = mount();
    await flush();

    click(root, '#rfc-profile-new');
    await flush();

    const name = root.querySelector('#profile-name');
    const description = root.querySelector('#profile-description');

    expect(name?.tagName).toBe('INPUT');
    expect(description?.tagName).toBe('TEXTAREA');
    expect(name?.classList.contains('rfc-input')).toBe(true);
    expect(description?.classList.contains('rfc-input')).toBe(true);
    // UXP ignores `rows`; the height comes from the stylesheet instead.
    expect(description?.getAttribute('rows')).toBe('3');
  });

  it('discards a new draft and returns to the empty state', async () => {
    const { root } = mount();
    await flush();

    click(root, '#rfc-profile-new');
    await flush();
    click(root, '#rfc-profile-discard');
    await flush();

    expect(root.textContent).toContain('Sin perfil seleccionado');
    expect(root.textContent).toContain('Cambios descartados.');
  });

  it('saves a new profile through the workspace and lists it as stored', async () => {
    const { root } = mount();
    await flush();

    click(root, '#rfc-profile-new');
    await flush();
    click(root, '#rfc-profile-save');
    await flush();

    expect(root.textContent).toContain('Perfil guardado');
    expect(root.textContent).toContain('Guardado');
    expect(root.querySelector('.rfc-profile')).not.toBeNull();
    expect(root.textContent).not.toContain('Sin guardar');
  });

  it('refuses to save a profile that reports an error and keeps it a draft', async () => {
    const { root } = mount();
    await flush();

    click(root, '#rfc-profile-new');
    await flush();
    commitText(root, '#profile-name', '');
    await flush();

    expect(root.querySelector('.rfc-issue')).not.toBeNull();

    click(root, '#rfc-profile-save');
    await flush();

    expect(root.textContent).toContain('El perfil tiene errores y no se puede guardar.');
    expect(root.textContent).toContain('Cambios sin guardar');
  });

  it('jumps to the reporting level and focuses the field from diagnostics', async () => {
    const { root } = mount();
    await flush();

    click(root, '#rfc-profile-new');
    await flush();
    commitText(root, '#profile-name', '');
    await flush();
    click(root, '[data-level="basic"]');
    await flush();

    expect(root.querySelector('.rfc-tab--active')?.textContent).toBe('Básico');

    const focusButton = [...root.querySelectorAll<HTMLButtonElement>('.rfc-issue button')].find(
      (button) => button.textContent === 'Ir al campo',
    );
    expect(focusButton).toBeDefined();
    focusButton?.click();
    await flush();

    expect(root.querySelector('.rfc-tab--active')?.textContent).toBe('Avanzado');
    expect(document.activeElement).toBe(root.querySelector('#profile-name'));
  });

  it('imports a profile as an unsaved draft without overwriting storage', async () => {
    const { root } = mount();
    await flush();

    click(root, '#rfc-profile-import');
    await flush();

    const text = serializeProfileDocument(validProfile({ id: 'imported-profile' }));
    commitText(root, '#rfc-transfer-text', text);
    click(root, '.rfc-transfer__actions button');
    await flush();

    expect(root.textContent).toContain('Perfil importado como borrador sin guardar.');
    expect(root.textContent).toContain('Cambios sin guardar');
    expect(root.querySelector('#rfc-transfer-text')).toBeNull();
  });

  it('requires an explicit confirmation before deleting a stored profile', async () => {
    const { root } = mount();
    await flush();

    click(root, '#rfc-profile-new');
    await flush();
    click(root, '#rfc-profile-save');
    await flush();

    click(root, '#rfc-profile-delete');
    await flush();
    expect(root.querySelector('#rfc-profile-delete-confirm')).not.toBeNull();
    expect(root.textContent).toContain('Perfil guardado');

    click(root, '#rfc-profile-delete-confirm');
    await flush();

    expect(root.textContent).toContain('Perfil eliminado');
    expect(root.querySelector('.rfc-profile')).toBeNull();
  });
});
