import { lazy, Suspense } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { RichEditor } from './RichEditor';

describe('RichEditor', () => {
  let raiz: Root | undefined;
  afterEach(() => {
    raiz?.unmount();
    document.body.innerHTML = '';
  });

  it('abre dentro de uma tela baixada só ao abrir', async () => {
    // Como no router: o React desenha a tela e segura a troca do "Carregando…"
    // por até 300 ms. Sem act(), que monta na hora e esconde essa espera.
    const Tela = lazy(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return { default: () => <RichEditor valor="<p>Política de trocas</p>" onChange={() => undefined} /> };
    });
    const alvo = document.body.appendChild(document.createElement('div'));
    raiz = createRoot(alvo);
    raiz.render(
      <Suspense fallback="Carregando…">
        <Tela />
      </Suspense>,
    );
    await new Promise((r) => setTimeout(r, 700));
    expect(alvo.querySelector('.ProseMirror')?.textContent).toBe('Política de trocas');
  });
});
