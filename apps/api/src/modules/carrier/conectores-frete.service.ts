import { Injectable, Logger } from '@nestjs/common';
import {
  ConectorId,
  CotacaoConector,
  PedidoConector,
  URL_CONECTOR,
  corpoConector,
  erroConector,
  lerCotacoes,
} from './conectores-frete';

export type StatusConector = {
  id: ConectorId;
  /** Há token no ambiente da API (o valor nunca sai daqui). */
  configurado: boolean;
  ambiente: 'sandbox' | 'producao';
};

export type ResultadoConector =
  | { ok: true; cotacoes: CotacaoConector[] }
  | { ok: false; erro: string };

/** A cotação entra no carrinho: não pode segurar a tela. */
const TIMEOUT_MS = 8_000;

const ENV: Record<ConectorId, { token: string; ambiente: string }> = {
  melhor_envio: { token: 'MELHOR_ENVIO_TOKEN', ambiente: 'MELHOR_ENVIO_AMBIENTE' },
  superfrete: { token: 'SUPERFRETE_TOKEN', ambiente: 'SUPERFRETE_AMBIENTE' },
};

/**
 * Chamada aos conectores de frete (Melhor Envio, SuperFrete).
 *
 * O token fica só no ambiente da API (.env, permissão 600), nunca no banco
 * nem no painel: `MELHOR_ENVIO_TOKEN`/`SUPERFRETE_TOKEN`, e
 * `*_AMBIENTE=producao` para sair do sandbox. `FRETE_USER_AGENT` é o
 * "Aplicação (email de contato técnico)" que as duas APIs exigem.
 */
@Injectable()
export class ConectoresFreteService {
  private readonly log = new Logger(ConectoresFreteService.name);
  fetch: typeof globalThis.fetch = (...a) => globalThis.fetch(...a);
  env: NodeJS.ProcessEnv = process.env;

  status(id: ConectorId): StatusConector {
    return {
      id,
      configurado: !!this.env[ENV[id].token]?.trim(),
      ambiente: this.env[ENV[id].ambiente]?.trim().toLowerCase() === 'producao' ? 'producao' : 'sandbox',
    };
  }

  async cotar(id: ConectorId, pedido: PedidoConector): Promise<ResultadoConector> {
    const token = this.env[ENV[id].token]?.trim();
    if (!token) return { ok: false, erro: 'Token não configurado no servidor.' };
    const { ambiente } = this.status(id);
    let res: Response;
    try {
      res = await this.fetch(URL_CONECTOR[id][ambiente], {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'User-Agent': this.env.FRETE_USER_AGENT?.trim() || 'B2B',
        },
        body: JSON.stringify(corpoConector(id, pedido)),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      const erro = e instanceof Error && e.name === 'TimeoutError' ? 'Sem resposta a tempo.' : 'Falha de conexão.';
      this.log.warn(`Frete ${id}: ${erro}`);
      return { ok: false, erro };
    }
    const corpo: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const erro = res.status === 401 ? 'Token inválido ou vencido.' : erroConector(res.status, corpo);
      this.log.warn(`Frete ${id}: HTTP ${res.status}: ${erro}`);
      return { ok: false, erro };
    }
    return { ok: true, cotacoes: lerCotacoes(id, corpo) };
  }
}
