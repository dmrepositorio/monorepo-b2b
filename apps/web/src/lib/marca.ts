import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getSettings, http } from './api';

/** Nome quando o painel não configurou a marca (a instância original). */
export const NOME_PADRAO = 'Social Distribuidora';

/**
 * Nome e logo da instância, das Configurações → Marca. A rota é pública
 * (só a X-API-KEY), então vale também na tela de login.
 */
export function useMarcaPainel() {
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const base = (http.defaults.baseURL ?? '').replace(/\/$/, '');
  const logo = settings.data?.logo ?? null;
  const cor = settings.data?.marca?.cor_primaria ?? null;
  // A cor principal entra como variável no <html>; o Tailwind lê dela.
  useEffect(() => {
    aplicarCorMarca(cor);
  }, [cor]);
  return {
    carregando: settings.isLoading,
    nome: settings.data?.marca?.nome || NOME_PADRAO,
    /** A instância configurou um nome próprio (não é a Social). */
    propria: Boolean(settings.data?.marca?.nome),
    /** Logo para fundo claro; nulo = o desenho padrão. */
    logoUrl: logo ? `${base}/settings/logo?v=${logo.versao}` : null,
  };
}

/** Título da aba do navegador: a tela e o nome da empresa. */
export function useTituloAba(tela: string) {
  const { propria, nome } = useMarcaPainel();
  useEffect(() => {
    document.title = `${tela} · ${propria ? `${nome} Admin` : 'B2B Admin'}`;
  }, [tela, propria, nome]);
}

type Rgb = [number, number, number];

const BRANCO: Rgb = [255, 255, 255];
const PRETO: Rgb = [0, 0, 0];
const CONTRASTE_MINIMO = 4.5;

const misturar = (a: Rgb, b: Rgb, parteB: number): Rgb =>
  a.map((v, i) => Math.round(v + (b[i] - v) * parteB)) as Rgb;

function luminancia(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste WCAG entre duas cores (1 a 21). */
export function contraste(a: Rgb, b: Rgb): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/**
 * Tinta do botão e fundos em que a cor aparece como texto (`--surface-2` é o
 * mais difícil), por tema. Os mesmos valores de `styles.css`.
 */
const TEMAS = {
  light: { tinta: BRANCO, pagina: BRANCO, fundo: [244, 244, 245] as Rgb, rumo: PRETO },
  dark: { tinta: [17, 17, 17] as Rgb, pagina: [9, 9, 11] as Rgb, fundo: [24, 24, 27] as Rgb, rumo: BRANCO },
};

/**
 * A cor da marca no tom mais próximo que se lê no tema: escurece no claro e
 * clareia no escuro só até chegar a 4,5. Conta também o botão com o mouse em
 * cima, que fica 10% transparente.
 */
export function corLegivel(cor: Rgb, tema: keyof typeof TEMAS): Rgb {
  const t = TEMAS[tema];
  for (let p = 0; p < 1; p += 0.01) {
    const c = misturar(cor, t.rumo, p);
    if (
      contraste(c, t.tinta) >= CONTRASTE_MINIMO &&
      contraste(misturar(c, t.pagina, 0.1), t.tinta) >= CONTRASTE_MINIMO &&
      contraste(c, t.fundo) >= CONTRASTE_MINIMO
    ) {
      return c;
    }
  }
  return t.rumo;
}

/**
 * Cor principal da marca no painel: `--marca-primaria` ("R G B", como foi
 * cadastrada) e os tons legíveis `--marca-claro` e `--marca-escuro`, de onde
 * `styles.css` tira o `--primary` de cada tema. Nulo ou inválido volta às
 * cores do tema.
 */
export function aplicarCorMarca(hex: string | null) {
  const raiz = document.documentElement.style;
  const nomes = ['--marca-primaria', '--marca-claro', '--marca-escuro', '--marca-suave'];
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) {
    nomes.forEach((n) => raiz.removeProperty(n));
    return;
  }
  const n = Number.parseInt(hex.slice(1), 16);
  const cor: Rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  raiz.setProperty('--marca-primaria', cor.join(' '));
  raiz.setProperty('--marca-claro', `rgb(${corLegivel(cor, 'light').join(' ')})`);
  raiz.setProperty('--marca-escuro', `rgb(${corLegivel(cor, 'dark').join(' ')})`);
  raiz.setProperty('--marca-suave', `color-mix(in srgb, ${hex} 12%, transparent)`);
}
