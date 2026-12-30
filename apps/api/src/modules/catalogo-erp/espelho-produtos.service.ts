import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { configGateway } from '../erp-gateway/gateway-config.store';
import { LinhaLR, LoadRecordsService } from '../erp-gateway/load-records.service';
import { origemGateway } from '../erp-gateway/vendedores-gateway.service';
import { CatalogoErpService } from './catalogo-erp.service';
import { GruposLiberadosService } from './grupos-liberados.service';
import { CargaProdutosService, EscopoCarga } from './carga-produtos.service';
import { ESPELHO_PRODUTOS, semMilissegundos, somarEstoque, StatusEspelho, VAZIO } from './linha-espelho';
import { lerChave, lerJson, salvarChave } from './espelho-produtos.settings';

// Reexportados pelo caminho antigo para não quebrar quem importa daqui.
export { dataHoraErp, linhaEspelho, somarEstoque, semMilissegundos, ESPELHO_PRODUTOS } from './linha-espelho';
export type { StatusEspelho, LinhaEspelho } from './linha-espelho';

/**
 * Espelho no Postgres dos produtos ativos de revenda (`erp_produtos`) e do
 * saldo (`erp_estoque`), alimentado pela API Gateway (loadRecords).
 *
 * Por que existe: a busca de produto pelo loadRecords levou de 3,9 s a 7,4 s
 * por página no sandbox, e a carga offline do app pede o catálogo e o saldo
 * inteiros, o que não cabe em chamadas de 50 linhas.
 *
 * Esta fachada expõe o espelho ao painel e aos timers; a carga dos produtos
 * fica no {@link CargaProdutosService} e o saldo (TGFEST inteira, só saldo ou
 * reserva diferentes de zero, apaga o que não veio) fica aqui.
 */
@Injectable()
export class EspelhoProdutosService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EspelhoProdutosService.name);
  private readonly cargaProdutos: CargaProdutosService;
  private timers: NodeJS.Timeout[] = [];
  private execucaoEstoque: Promise<StatusEspelho> | null = null;
  private statusEstoque: StatusEspelho = { ...VAZIO };

  constructor(
    private readonly prisma: PrismaService,
    private readonly lr: LoadRecordsService,
    private readonly erp: CatalogoErpService,
    @Optional() grupos?: GruposLiberadosService,
  ) {
    this.cargaProdutos = new CargaProdutosService(prisma, lr, erp, grupos);
  }

  onModuleInit(): void {
    const agendar = (env: string, padrao: number, f: () => Promise<unknown>, nome: string) => {
      const v = process.env[env];
      const minutos = v === undefined || v === '' ? padrao : Number(v);
      if (!(minutos > 0)) return;
      const rodar = () => {
        if (!configGateway()) return;
        f().catch((e: Error) => this.logger.warn(`${nome} falhou: ${e.message}`));
      };
      const t = setInterval(rodar, minutos * 60_000);
      t.unref();
      const primeira = setTimeout(rodar, 120_000);
      primeira.unref();
      this.timers.push(t, primeira);
    };
    agendar('GATEWAY_PRODUTOS_SYNC_MIN', 15, () => this.sincronizar(), 'Espelho de produtos');
    agendar('GATEWAY_ESTOQUE_SYNC_MIN', 360, () => this.sincronizarEstoque(), 'Espelho de estoque');
  }

  onModuleDestroy(): void {
    this.timers.forEach((t) => clearTimeout(t));
  }

  /**
   * A lista de grupos mudou: tira já quem saiu e roda a carga completa em
   * segundo plano para trazer quem entrou.
   */
  aplicarGruposLiberados() {
    return this.cargaProdutos.aplicarGruposLiberados();
  }

  /** O espelho já tem uma carga completa deste Gateway (a busca pode usá-lo). */
  async pronto(): Promise<boolean> {
    const origem = origemGateway();
    if (!origem) return false;
    const [o, c] = await Promise.all([
      lerChave(this.prisma, ESPELHO_PRODUTOS.origem),
      lerChave(this.prisma, ESPELHO_PRODUTOS.completa),
    ]);
    return o === origem && !!c;
  }

  async ver() {
    const origem = origemGateway();
    const produtos = this.cargaProdutos.statusAtual;
    const [contagemProdutos, estoque, completa, estoqueEm, ultima, ultimaEstoque] =
      await Promise.all([
        origem ? this.prisma.erp_produtos.count({ where: { origem } }) : 0,
        origem ? this.prisma.erp_estoque.count({ where: { origem } }) : 0,
        lerChave(this.prisma, ESPELHO_PRODUTOS.completa),
        lerChave(this.prisma, ESPELHO_PRODUTOS.estoque),
        produtos.iniciado_em ? produtos : lerJson(this.prisma, ESPELHO_PRODUTOS.ultima),
        this.statusEstoque.iniciado_em
          ? this.statusEstoque
          : lerJson(this.prisma, ESPELHO_PRODUTOS.ultimaEstoque),
      ]);
    return {
      configurado: !!origem,
      produtos: contagemProdutos,
      estoque,
      ultima_completa: completa,
      ultimo_estoque: estoqueEm,
      ultima,
      ultima_estoque: ultimaEstoque,
    };
  }

  /** Botão do painel: começa em segundo plano. */
  async iniciar(opcoes: { completa?: boolean; estoque?: boolean; escopo?: EscopoCarga }) {
    if (!configGateway()) {
      throw new BadRequestException('Configure a API Gateway do Sankhya antes.');
    }
    if (opcoes.escopo) void this.cargaProdutos.sincronizarEscopo(opcoes.escopo).catch(() => undefined);
    else if (opcoes.estoque) void this.sincronizarEstoque().catch(() => undefined);
    else void this.sincronizar(opcoes.completa === true).catch(() => undefined);
    return this.ver();
  }

  sincronizar(forcarCompleta = false): Promise<StatusEspelho> {
    return this.cargaProdutos.sincronizar(forcarCompleta);
  }

  sincronizarEstoque(): Promise<StatusEspelho> {
    if (!this.execucaoEstoque) {
      this.execucaoEstoque = this.rodarEstoque().finally(() => {
        this.execucaoEstoque = null;
      });
    }
    return this.execucaoEstoque;
  }

  private async rodarEstoque(): Promise<StatusEspelho> {
    const s: StatusEspelho = {
      ...VAZIO,
      tipo: 'completa',
      rodando: true,
      iniciado_em: new Date().toISOString(),
    };
    this.statusEstoque = s;
    // TIMESTAMP(0): ver a carga completa de produtos.
    const inicio = semMilissegundos(new Date());
    try {
      const origem = origemGateway();
      if (!origem) throw new Error('API Gateway do Sankhya não configurada.');
      let cursor = 0;
      for (;;) {
        const r = await this.lr.pagina(
          {
            fundo: true,
            entidade: 'Estoque',
            campos: 'CODPROD,CODEMP,CODLOCAL,ESTOQUE,RESERVADO',
            expressao: '(this.ESTOQUE <> 0 OR this.RESERVADO <> 0) AND this.CODPROD > ?',
            parametros: [{ valor: cursor, tipo: 'I' }],
            ordem: 'this.CODPROD, this.CODEMP, this.CODLOCAL',
          },
          0,
        );
        if (!r.linhas.length) break;
        let linhas = r.linhas;
        const ultimo = Number(linhas[linhas.length - 1].CODPROD);
        if (r.temMais) {
          // O último produto da página pode continuar na próxima: ele é lido
          // inteiro à parte, e o cursor passa dele.
          linhas = linhas.filter((l) => Number(l.CODPROD) !== ultimo);
          linhas.push(
            ...(await this.erp.todas(
              {
                entidade: 'Estoque',
                campos: 'CODPROD,CODEMP,CODLOCAL,ESTOQUE,RESERVADO',
                expressao: '(this.ESTOQUE <> 0 OR this.RESERVADO <> 0) AND this.CODPROD = ?',
                parametros: [{ valor: ultimo, tipo: 'I' }],
                ordem: 'this.CODEMP, this.CODLOCAL',
              },
              100,
            )),
          );
        }
        await this.gravarEstoque(origem, linhas, inicio);
        s.lidos += linhas.length;
        cursor = ultimo;
        if (!r.temMais) break;
      }
      const removidos = await this.prisma.$executeRaw`
        DELETE FROM erp_estoque WHERE origem <> ${origem} OR sincronizado_em < ${inicio}`;
      s.removidos = Number(removidos);
      await salvarChave(this.prisma, ESPELHO_PRODUTOS.estoque, new Date().toISOString());
      this.logger.log(`Espelho de estoque: ${s.lidos} linhas, ${s.gravados} gravadas`);
    } catch (e) {
      s.erro = e instanceof Error ? e.message : String(e);
      throw e;
    } finally {
      s.rodando = false;
      s.terminado_em = new Date().toISOString();
      await salvarChave(this.prisma, ESPELHO_PRODUTOS.ultimaEstoque, JSON.stringify(s)).catch(
        () => undefined,
      );
    }
    return s;
  }

  /** Soma por produto, empresa e local (a TGFEST tem mais chaves) e grava. */
  private async gravarEstoque(origem: string, linhas: LinhaLR[], quando: Date) {
    const soma = somarEstoque(linhas);
    if (!soma.length) return;
    const valores = soma.map(
      (e) =>
        Prisma.sql`(${e.codprod}, ${e.codemp}, ${e.codlocal}, ${e.estoque}, ${e.reservado}, ${origem}, ${quando})`,
    );
    await this.prisma.$executeRaw`
      INSERT INTO erp_estoque (codprod, codemp, codlocal, estoque, reservado, origem, sincronizado_em)
      VALUES ${Prisma.join(valores)}
      ON CONFLICT (codprod, codemp, codlocal) DO UPDATE SET
        estoque = EXCLUDED.estoque, reservado = EXCLUDED.reservado,
        origem = EXCLUDED.origem, sincronizado_em = EXCLUDED.sincronizado_em`;
    this.statusEstoque.gravados += soma.length;
  }
}
