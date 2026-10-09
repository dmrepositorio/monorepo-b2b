import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  hrefBusca,
  type FiltrosBusca,
  type OrdemBusca,
} from '@/app/(loja)/busca/query';

const VAZIO: FiltrosBusca = {
  q: '',
  marca: '',
  grupo: '',
  placa: '',
  ordem: 'relevancia',
  montadora: '',
  veiculo: '',
  soEstoque: false,
  precoMin: '',
  precoMax: '',
};

type BuscaStore = FiltrosBusca & {
  salvar: (p: Partial<FiltrosBusca>) => void;
  limpar: () => void;
  href: () => string;
};

export const useBuscaStore = create<BuscaStore>()(
  persist(
    (set, get) => ({
      ...VAZIO,
      salvar(p) {
        set(p);
      },
      limpar() {
        set(VAZIO);
      },
      href() {
        const s = get();
        return hrefBusca({
          q: s.q,
          marca: s.marca,
          grupo: s.grupo,
          placa: s.placa,
          ordem: s.ordem as OrdemBusca,
          montadora: s.montadora,
          veiculo: s.veiculo,
          soEstoque: s.soEstoque,
          precoMin: s.precoMin,
          precoMax: s.precoMax,
        });
      },
    }),
    { name: 'b2b-busca-pendente' },
  ),
);
