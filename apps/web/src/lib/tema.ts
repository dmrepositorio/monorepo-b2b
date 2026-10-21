export type Tema = 'light' | 'dark';

const CHAVE = 'b2b-admin-tema';

/** O escolhido no painel; sem escolha, o do sistema. */
export function temaAtual(): Tema {
  try {
    const salvo = localStorage.getItem(CHAVE);
    if (salvo === 'light' || salvo === 'dark') return salvo;
  } catch {
    // Sem storage (aba privada): segue o sistema.
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function aplicarTema(tema: Tema) {
  document.documentElement.dataset.theme = tema;
  try {
    localStorage.setItem(CHAVE, tema);
  } catch {
    // Vale só nesta aba.
  }
}
