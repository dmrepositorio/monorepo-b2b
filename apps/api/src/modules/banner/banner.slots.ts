/**
 * Onde um banner pode aparecer.
 *
 * Fica no código, e não no banco, pelo mesmo motivo do catálogo de permissões:
 * um espaço só existe se o layout desenhar ele. Slot inventado pelo painel não
 * apareceria em lugar nenhum, e viraria uma linha órfã que ninguém confere.
 *
 * `rotativo` diz se o espaço alterna entre várias artes (o carrossel com os
 * pontinhos) ou mostra uma só. O painel usa isso para avisar quando alguém
 * cadastra a segunda peça num espaço que não gira.
 */
export const BANNER_SLOTS = [
  {
    id: 'home_principal',
    nome: 'Home — banner principal',
    descricao: 'O bloco grande no topo da home. Alterna entre as artes.',
    rotativo: true,
    proporcao: '1240 × 330',
  },
  {
    id: 'home_revisao',
    nome: 'Home — faixa larga',
    descricao:
      'Faixa de ponta a ponta da tela, abaixo dos produtos mais procurados.',
    rotativo: false,
    proporcao: '1920 × 400 px',
  },
  {
    id: 'popup',
    nome: 'Popup ao entrar no site',
    descricao:
      'Quadrado que abre ao entrar ou recarregar o site e só fecha no "Continuar".',
    rotativo: false,
    proporcao: '1080 × 1080 px',
  },
  {
    id: 'popup_app',
    nome: 'Popup ao abrir o app',
    descricao:
      'Imagem em pé que abre ao entrar no app e só fecha no "Continuar".',
    rotativo: false,
    proporcao: '1080 × 1350 px',
  },
] as const;

export type BannerSlot = (typeof BANNER_SLOTS)[number]['id'];

export const IDS_DE_SLOT: BannerSlot[] = BANNER_SLOTS.map((s) => s.id);

export function slotExiste(valor: string): valor is BannerSlot {
  return (IDS_DE_SLOT as string[]).includes(valor);
}
