import { Injectable } from '@nestjs/common';
import { GatewayClient } from './gateway.client';

/**
 * `DatasetSP.save` pela API Gateway (mesmo token do REST): grava campos de
 * uma entidade do dicionário, só os enviados.
 *
 * Exceção ao "só REST", aprovada pelo usuário para qualquer gravação que a
 * API REST não faça ou faça errado. Primeiro caso: clientes, cujo
 * `PUT /v1/parceiros/clientes` recusa toda alteração e cujo POST ignora
 * vendedor e observações. Prefira o endpoint REST quando ele funcionar; só
 * campos nativos (nada de AD_*).
 */
const SERVICO = '/gateway/v1/mge/service.sbr?serviceName=DatasetSP.save&outputType=json';

export type ValorDS = string | number;

/** O ERP respondeu, mas recusou a gravação (`status` diferente de `1`). */
export class DatasetSaveError extends Error {
  constructor(
    readonly entidade: string,
    readonly detalhe: string | null,
  ) {
    super(detalhe || `O ERP recusou a gravação em ${entidade}`);
    this.name = 'DatasetSaveError';
  }
}

type RespostaDS = {
  status?: string;
  statusMessage?: string;
  responseBody?: { total?: string; result?: (string | null)[][] };
};

type RegistroDS = { pk?: Record<string, string>; values: Record<string, string> };

@Injectable()
export class DatasetSaveService {
  constructor(private readonly gateway: GatewayClient) {}

  get disponivel(): boolean {
    return this.gateway.configurado;
  }

  /**
   * Inclui um registro e devolve os valores gravados, pelo nome do campo. A
   * chave gerada pelo ERP (ex.: CODCONTATO) não volta: quem precisar dela lê
   * o registro de volta pelo loadRecords.
   *
   * @example ds.incluir('Contato', { CODPARC: 172, NOMECONTATO: 'ENTREGA' })
   */
  async incluir(
    entidade: string,
    campos: Record<string, ValorDS>,
  ): Promise<Record<string, string | null>> {
    const fields = Object.keys(campos);
    if (!fields.length) throw new Error('DatasetSP.save: nenhum campo para gravar');
    const values = Object.fromEntries(fields.map((n, i) => [String(i), String(campos[n])]));
    return this.enviar(entidade, fields, { values });
  }

  /**
   * Altera um registro pela chave e devolve os valores gravados, pelo nome do
   * campo. Não é repetido em falha: quem chama decide.
   *
   * @example ds.alterar('Parceiro', { CODPARC: 172 }, { CODVEND: 9 })
   */
  async alterar(
    entidade: string,
    chave: Record<string, ValorDS>,
    campos: Record<string, ValorDS>,
  ): Promise<Record<string, string | null>> {
    const nomesChave = Object.keys(chave);
    const nomes = Object.keys(campos).filter((n) => !nomesChave.includes(n));
    if (!nomesChave.length) throw new Error('DatasetSP.save: chave obrigatória');
    if (!nomes.length) throw new Error('DatasetSP.save: nenhum campo para gravar');

    const fields = [...nomesChave, ...nomes];
    const values = Object.fromEntries(
      nomes.map((n, i) => [String(i + nomesChave.length), String(campos[n])]),
    );
    const pk = Object.fromEntries(nomesChave.map((n) => [n, String(chave[n])]));

    return this.enviar(entidade, fields, { pk, values });
  }

  /**
   * Grava vários registros da mesma entidade numa chamada só. Com `incluir`,
   * o registro é novo; sem ele, muda o da chave. Todos usam a mesma lista de
   * campos, mas cada um envia só os que traz. Não é repetido em falha.
   */
  async gravarVarios(
    entidade: string,
    camposChave: string[],
    registros: {
      chave: Record<string, ValorDS>;
      campos: Record<string, ValorDS>;
      incluir?: boolean;
    }[],
  ): Promise<void> {
    if (!camposChave.length) throw new Error('DatasetSP.save: chave obrigatória');
    if (!registros.length) return;
    const nomes = [...new Set(registros.flatMap((r) => Object.keys(r.campos)))];
    const fields = [...camposChave, ...nomes.filter((n) => !camposChave.includes(n))];
    const numerar = (o: Record<string, ValorDS>) =>
      Object.fromEntries(Object.entries(o).map(([n, v]) => [String(fields.indexOf(n)), String(v)]));
    await this.salvar(
      entidade,
      fields,
      registros.map((r) => {
        if (r.incluir) return { values: numerar({ ...r.chave, ...r.campos }) };
        const faltam = camposChave.filter((c) => r.chave[c] === undefined);
        if (faltam.length) throw new Error(`DatasetSP.save: chave sem ${faltam.join(', ')}`);
        return {
          pk: Object.fromEntries(camposChave.map((c) => [c, String(r.chave[c])])),
          values: numerar(r.campos),
        };
      }),
    );
  }

  private async enviar(entidade: string, fields: string[], registro: RegistroDS) {
    const linha = (await this.salvar(entidade, fields, [registro]))[0] ?? [];
    return Object.fromEntries(fields.map((f, i) => [f, linha[i] ?? null]));
  }

  private async salvar(entidade: string, fields: string[], records: RegistroDS[]) {
    const r = await this.gateway.post<RespostaDS>(SERVICO, {
      serviceName: 'DatasetSP.save',
      requestBody: { entityName: entidade, standAlone: false, fields, records },
    });
    if (r?.status !== '1') throw new DatasetSaveError(entidade, r?.statusMessage ?? null);
    return r.responseBody?.result ?? [];
  }
}
