import { soDigitos } from './mascaras';

export const MENSAGEM_VERIFICACAO_D1 =
  'Enviamos um e-mail para o endereço cadastrado desse CNPJ, com o código ou com o que precisa ser corrigido. Se não receber em alguns minutos, fale com o seu vendedor.';

const STORAGE_KEY = 'b2b:entrar:verificar:detalhes';

type AvisoSalvo = {
  cnpj: string;
  detalhes: string;
};

let avisoEmMemoria: AvisoSalvo | null = null;

function parseAviso(raw: string | null): AvisoSalvo | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === 'object' &&
      'cnpj' in parsed &&
      'detalhes' in parsed &&
      typeof parsed.cnpj === 'string' &&
      typeof parsed.detalhes === 'string' &&
      parsed.detalhes.trim().length > 0
    ) {
      return {
        cnpj: soDigitos(parsed.cnpj),
        detalhes: parsed.detalhes.trim(),
      };
    }
  } catch {
    // Conteúdo inválido no storage: ignora e segue sem quebrar a tela.
  }
  return null;
}

/**
 * Guarda o texto `detalhes` retornado pelo POST /user (com fallback para o texto
 * padrão D1) para exibição em `/entrar/verificar`, sem colocá-lo na URL.
 */
export function salvarAvisoVerificacao(
  cnpj: string,
  detalhes?: string | null,
): string {
  const texto =
    typeof detalhes === 'string' && detalhes.trim().length > 0
      ? detalhes.trim()
      : MENSAGEM_VERIFICACAO_D1;
  const registro: AvisoSalvo = {
    cnpj: soDigitos(cnpj),
    detalhes: texto,
  };
  avisoEmMemoria = registro;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(registro));
  } catch {
    // Storage indisponível (ex.: aba restrita): mantém em memória na navegação SPA.
  }
  return texto;
}

export function lerAvisoVerificacao(cnpj?: string): string | null {
  const alvo = soDigitos(cnpj ?? '');
  let salvo = avisoEmMemoria;
  if (!salvo) {
    try {
      salvo = parseAviso(window.sessionStorage.getItem(STORAGE_KEY));
    } catch {
      salvo = null;
    }
  }
  if (!salvo) return null;
  if (alvo && salvo.cnpj && salvo.cnpj !== alvo) {
    return null;
  }
  return salvo.detalhes;
}

export function limparAvisoVerificacao(): void {
  avisoEmMemoria = null;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignora storage indisponível.
  }
}
