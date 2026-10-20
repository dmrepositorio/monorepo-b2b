import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import axios, { AxiosInstance } from 'axios';
import { SettingsService } from '../settings/settings.service';

/** Um item do pedido, como o modelo entendeu a linha. */
export type ItemPedido = {
  /** Número da linha de origem, para o vendedor achar no pedido original. */
  linha: number;
  /** Código que o cliente mandou (fornecedor, referência, barras), se houver. */
  codigo: string | null;
  /** A peça em poucas palavras-chave, para a busca por descrição. */
  descricao: string | null;
  /**
   * Marca pedida, fora da descrição: sem o produto dela, a busca tenta a
   * mesma peça de outra marca.
   */
  marca: string | null;
  quantidade: number;
};

const INSTRUCOES = `Você recebe linhas de um pedido de orçamento de autopeças, numeradas ("12: texto").
Devolva JSON {"itens":[{"linha":12,"codigo":"...","descricao":"...","marca":"...","quantidade":2}]}.
Regras:
- Um item por peça pedida. Ignore saudação, cabeçalho de planilha, totais, assinatura e linhas sem peça.
- "codigo": o código da peça se a linha tiver (código do fornecedor, referência do fabricante, código de barras), exatamente como veio. Senão null.
- "descricao": a peça em 2 a 5 palavras-chave em maiúsculas, nunca mais de 5, sem artigos, sem quantidade, sem a marca e sem lado, ano ou motor (ex.: "PASTILHA FREIO GOL G5"). Inclua no máximo dois veículos, separados por espaço, sem barra. Null se a linha só tiver código.
- "marca": o fabricante da peça, se vier (ex.: "NAKATA", "BOSCH"), em maiúsculas. Senão null.
- "quantidade": inteiro; 1 se não vier.
- Nunca invente código nem peça que não está no texto.`;

/**
 * Cliente do OpenRouter para o agente de orçamento.
 *
 * O modelo só separa o pedido em itens. Produto e preço saem da busca do
 * catálogo (ProductService) — o modelo não vê preço nem decide qual produto é.
 */
@Injectable()
export class OpenRouterClient {
  private readonly logger = new Logger(OpenRouterClient.name);
  private readonly http: AxiosInstance;

  constructor(private readonly settings: SettingsService) {
    this.http = axios.create({
      baseURL: 'https://openrouter.ai/api/v1',
      timeout: 120_000,
    });
  }

  /** Separa um lote de linhas em itens. */
  async extrairItens(
    linhas: { numero: number; texto: string }[],
  ): Promise<ItemPedido[]> {
    const { chave, modelo } = await this.settings.credenciaisAgente();
    if (!chave || !modelo) {
      throw new ServiceUnavailableException(
        'Agente sem configuração. Cadastre a chave do OpenRouter e o modelo no painel.',
      );
    }

    try {
      const { data } = await this.http.post(
        '/chat/completions',
        {
          model: modelo,
          temperature: 0,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: INSTRUCOES },
            {
              role: 'user',
              content: linhas.map((l) => `${l.numero}: ${l.texto}`).join('\n'),
            },
          ],
        },
        { headers: { Authorization: `Bearer ${chave}` } },
      );

      return this.itens(data?.choices?.[0]?.message?.content);
    } catch (error: any) {
      if (error instanceof ServiceUnavailableException) throw error;
      const detalhe = error?.response?.data?.error?.message ?? error?.message;
      this.logger.error(`OpenRouter falhou: ${String(detalhe).slice(0, 300)}`);
      throw new BadGatewayException(
        `O agente não respondeu: ${String(detalhe).slice(0, 200)}`,
      );
    }
  }

  /** Modelos disponíveis, para o select do painel. */
  async modelos(): Promise<{ id: string; nome: string }[]> {
    const { data } = await this.http.get('/models');
    return ((data?.data ?? []) as any[])
      .map((m) => ({ id: String(m.id), nome: String(m.name ?? m.id) }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Aceita o JSON mesmo vindo dentro de bloco ```json, e descarta lixo. */
  private itens(conteudo: unknown): ItemPedido[] {
    const texto = String(conteudo ?? '')
      .replace(/^```(?:json)?/m, '')
      .replace(/```\s*$/m, '');

    let bruto: any;
    try {
      bruto = JSON.parse(texto);
    } catch {
      throw new BadGatewayException('O agente devolveu uma resposta ilegível.');
    }

    const lista: any[] = Array.isArray(bruto) ? bruto : (bruto?.itens ?? []);
    const limpo = (v: unknown) => {
      const s = typeof v === 'string' ? v.trim() : '';
      return s.length > 0 ? s.slice(0, 80) : null;
    };

    return lista
      .map((i) => ({
        linha: Number(i?.linha) || 0,
        codigo: limpo(i?.codigo),
        descricao: limpo(i?.descricao),
        marca: limpo(i?.marca),
        quantidade: Math.max(1, Math.round(Number(i?.quantidade) || 1)),
      }))
      .filter((i) => i.codigo !== null || i.descricao !== null);
  }
}
