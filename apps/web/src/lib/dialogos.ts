import { create } from 'zustand';

/** Um campo de texto da janela aberta por `perguntar`. */
export interface CampoPergunta {
  nome: string;
  rotulo: string;
  inicial?: string;
  ajuda?: string;
}

export interface PedidoDialogo {
  titulo: string;
  descricao?: string;
  /** Texto do botão que segue em frente; diga a ação ("Apagar"), não "OK". */
  acao: string;
  /** Ação que apaga ou bloqueia: botão vermelho. */
  perigo?: boolean;
  campos?: CampoPergunta[];
}

export type Resposta = Record<string, string> | null;

interface Aberto extends PedidoDialogo {
  id: number;
  responder: (r: Resposta) => void;
}

export const useDialogos = create<{ atual: Aberto | null }>(() => ({ atual: null }));

let proximo = 0;

function abrir(pedido: PedidoDialogo): Promise<Resposta> {
  // Só uma janela por vez: a que ficou sem resposta vale como cancelada.
  useDialogos.getState().atual?.responder(null);
  return new Promise((resolve) => {
    useDialogos.setState({ atual: { ...pedido, id: ++proximo, responder: resolve } });
  });
}

/** No lugar do `confirm()` do navegador: `if (await confirmar({...})) ...` */
export async function confirmar(pedido: Omit<PedidoDialogo, 'campos'>): Promise<boolean> {
  return (await abrir(pedido)) !== null;
}

/** No lugar do `prompt()`: devolve os valores por nome, ou null se cancelar. */
export function perguntar(pedido: PedidoDialogo & { campos: CampoPergunta[] }): Promise<Resposta> {
  return abrir(pedido);
}
