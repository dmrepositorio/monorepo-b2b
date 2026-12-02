import { Injectable, Logger } from '@nestjs/common';
import { createHash } from 'crypto';
import { onlyDigits } from '../../common/utils/documento.util';

export type RequisicaoIp = {
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  socket?: { remoteAddress?: string };
};

/**
 * Resolve o IP do cliente respeitando Cloudflare (`CF-Connecting-IP`) quando
 * habilitado, com fallback para `req.ip` e `socket.remoteAddress`.
 *
 * Mantido local ao módulo `user` para não criar conflito com o PR #63 / B2B-15;
 * quando `resolverIpReal` entrar na `homolog`, pode ser unificado lá.
 */
export function resolverIpCliente(
  req: RequisicaoIp,
  confiarCf = process.env.THROTTLE_CONFIAR_CF !== 'false',
): string {
  if (confiarCf) {
    const cf = req.headers?.['cf-connecting-ip'];
    const ip = Array.isArray(cf) ? cf[0] : cf;
    if (typeof ip === 'string' && ip.trim()) return ip.trim();
  }
  return req.ip ?? req.socket?.remoteAddress ?? 'desconhecido';
}

export const VARREDURA_JANELA_MS = 10 * 60_000;
export const VARREDURA_LIMIAR_DOCUMENTOS = 5;
const MAX_IPS_RASTREADOS = 10_000;
const MAX_DOCUMENTOS_POR_IP = 100;

export type ResultadoVarredura = {
  ip: string;
  documentosDistintos: number;
  suspeito: boolean;
};

type RegistroIp = {
  documentos: Map<string, number>;
  ultimoAcesso: number;
  ultimoAlertaContagem: number;
};

/**
 * Detecta tentativas repetidas com múltiplos CNPJs/documentos distintos a
 * partir do mesmo IP em `POST /api/user` (varredura sequencial ou em lote).
 *
 * Nunca armazena nem registra em log o CNPJ completo ou e-mail: cada documento
 * é reduzido a um hash SHA-256 truncado apenas para contagem de distintos.
 * O bloqueio efetivo permanece com o `@Throttle` (HTTP 429).
 */
@Injectable()
export class RegisterScanDetector {
  private readonly logger = new Logger(RegisterScanDetector.name);
  private readonly historico = new Map<string, RegistroIp>();

  private readonly janelaMs: number;
  private readonly limiar: number;

  constructor() {
    this.janelaMs = VARREDURA_JANELA_MS;
    this.limiar = VARREDURA_LIMIAR_DOCUMENTOS;
  }

  registrar(
    ip: string,
    cgcCpf: string,
    agora = Date.now(),
  ): ResultadoVarredura {
    const chaveIp = ip.trim() || 'desconhecido';
    const docHash = this.hashDocumento(cgcCpf);

    let registro = this.historico.get(chaveIp);
    if (!registro) {
      this.limparExcesso(agora);
      registro = {
        documentos: new Map(),
        ultimoAcesso: agora,
        ultimoAlertaContagem: 0,
      };
      this.historico.set(chaveIp, registro);
    }

    // Remove entradas fora da janela deslizante.
    const corte = agora - this.janelaMs;
    for (const [hash, vistoEm] of registro.documentos) {
      if (vistoEm < corte) {
        registro.documentos.delete(hash);
      }
    }
    if (registro.documentos.size < this.limiar) {
      registro.ultimoAlertaContagem = 0;
    }

    if (
      !registro.documentos.has(docHash) &&
      registro.documentos.size >= MAX_DOCUMENTOS_POR_IP
    ) {
      const maisAntigo = registro.documentos.keys().next().value;
      if (maisAntigo !== undefined) registro.documentos.delete(maisAntigo);
    }

    registro.documentos.set(docHash, agora);
    registro.ultimoAcesso = agora;

    const documentosDistintos = registro.documentos.size;
    const suspeito = documentosDistintos >= this.limiar;

    // Registra ao atingir o limiar e depois a cada novo múltiplo do limiar,
    // evitando flood de logs sob rajada.
    if (
      suspeito &&
      (registro.ultimoAlertaContagem === 0 ||
        documentosDistintos - registro.ultimoAlertaContagem >= this.limiar)
    ) {
      registro.ultimoAlertaContagem = documentosDistintos;
      const janelaMin = Math.round(this.janelaMs / 60_000);
      this.logger.warn(
        `Possível varredura de CNPJs em POST /api/user: ip=${chaveIp} ` +
          `tentou ${documentosDistintos} documentos distintos nos últimos ${janelaMin} min.`,
      );
    }

    return { ip: chaveIp, documentosDistintos, suspeito };
  }

  limpar() {
    this.historico.clear();
  }

  private hashDocumento(valor: string): string {
    const normalizado = onlyDigits(valor) || String(valor ?? '').trim();
    return createHash('sha256').update(normalizado).digest('hex').slice(0, 16);
  }

  private limparExcesso(agora: number) {
    if (this.historico.size < MAX_IPS_RASTREADOS) return;

    const corte = agora - this.janelaMs;
    for (const [ip, reg] of this.historico) {
      if (reg.ultimoAcesso < corte) {
        this.historico.delete(ip);
      }
    }

    if (this.historico.size >= MAX_IPS_RASTREADOS) {
      const primeiro = this.historico.keys().next().value;
      if (primeiro !== undefined) this.historico.delete(primeiro);
    }
  }
}
