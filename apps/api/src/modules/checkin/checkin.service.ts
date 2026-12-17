import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { ClientesErpService } from '../erp-gateway/clientes-erp.service';
import {
  Checkin,
  ParceiroEndereco,
  SankhyaRepository,
} from '../sankhya/sankhya.repository';
import { CheckinStore } from './checkin.store';
import { GeocodeService } from './geocode.service';
import { CheckinFotoService } from './checkin-foto.service';
import { CreateCheckinDto } from './dto/checkin.dto';

/** Distância máxima entre o GPS do vendedor e o endereço do cliente. */
const RAIO_METROS = 200;

/** Tamanho da coluna `justificativa` da tabela `checkins`. */
const JUSTIF_MAX = 500;

/**
 * Check-in de visita.
 *
 * Grava na tabela `checkins` do próprio B2B: GPS do vendedor, coordenada do
 * cliente, a distância e o nome do cliente e do vendedor naquele momento.
 * Antes ia para a `AD_CHECKINB2B` do ERP, que só existe na Social; ficar no
 * B2B é o que deixa o check-in funcionar em qualquer Sankhya. O histórico
 * continua sobrevivendo a desinstalar o app, porque fica no servidor.
 *
 * Quem decide se a visita vale é o servidor, a cada check-in: ele resolve o
 * endereço do cliente na hora e compara com o GPS que veio do aparelho. Duas
 * provas são exigidas juntas — estar perto e a foto da fachada. Nenhuma das
 * duas sozinha registra visita.
 */
@Injectable()
export class CheckinService {
  private readonly logger = new Logger(CheckinService.name);

  constructor(
    private readonly repo: SankhyaRepository,
    private readonly store: CheckinStore,
    private readonly geocode: GeocodeService,
    private readonly fotos: CheckinFotoService,
    @Optional() private readonly clientesErp?: ClientesErpService,
  ) {}

  /**
   * A ordem aqui não é acidental:
   *
   *   1. a foto é conferida primeiro — recusa não deixa rastro;
   *   2. depois a distância, que pode pedir justificativa;
   *   3. a foto sobe para o armazenamento;
   *   4. só então o check-in entra na tabela `checkins`.
   *
   * Se o passo 4 falhar, a foto é apagada do armazenamento. É o que garante
   * que não exista visita sem prova nem prova sem visita.
   */
  async registrar(
    dto: CreateCheckinDto,
    foto?: Express.Multer.File,
    parceiro?: ParceiroEndereco,
  ) {
    const analise = await this.fotos.analisar(foto);

    const alvo = await this.geocode.doCliente(dto.codparc, parceiro);
    const distancia = alvo
      ? this.metrosEntre(
          dto.latitude,
          dto.longitude,
          alvo.latitude,
          alvo.longitude,
        )
      : null;

    const dentro = distancia !== null && distancia <= RAIO_METROS;

    // Fora do raio só passa com justificativa escrita — é o que separa
    // "cadastro errado" de "não fui lá". A justificativa fica gravada.
    if (!dentro && !dto.justificativa?.trim()) {
      throw new BadRequestException(
        alvo === null
          ? 'Não foi possível achar a coordenada do endereço deste cliente. ' +
            'Escreva o motivo para registrar mesmo assim.'
          : `Você está a ${this.formatar(distancia!)} do endereço do ` +
            `cliente (limite ${RAIO_METROS} m). Escreva o motivo para ` +
            'registrar mesmo assim.',
      );
    }

    const uploadPromessa = this.fotos.enviar(dto.codparc, analise);
    const nomesPromessa = this.nomes(dto.codparc, dto.codvend, parceiro);

    // Evita unhandledRejection se um lado falhar enquanto o outro ainda roda.
    uploadPromessa.catch(() => undefined);

    const [objectKey, nomes] = await Promise.all([uploadPromessa, nomesPromessa]);

    let codchk: number;

    try {
      codchk = await this.store.criar({
        codparc: dto.codparc,
        nomeparc: nomes.nomeparc,
        cliente_cnpj: nomes.cnpj,
        codvend: dto.codvend,
        nomevend: nomes.nomevend,
        registrado_em: this.dataDoCheckin(dto.registrado_em),
        latitude: dto.latitude,
        longitude: dto.longitude,
        latitude_cliente: alvo?.latitude ?? null,
        longitude_cliente: alvo?.longitude ?? null,
        distancia_metros: distancia === null ? null : Math.round(distancia),
        justificativa: this.cortarJustificativa(dto.justificativa),
      });
    } catch (erro) {
      await this.fotos.descartar(objectKey);
      throw erro;
    }

    try {
      await this.fotos.gravar(codchk, dto.codparc, dto.codvend, objectKey, analise, {
        latitude: dto.latitude,
        longitude: dto.longitude,
      });
    } catch (erro: any) {
      // O check-in já está gravado. A foto fica no armazenamento e o log
      // guarda a chave para religar à mão.
      this.logger.error(
        `Check-in ${codchk} gravado, mas a foto ${objectKey} não entrou no ` +
          `banco: ${erro?.message}`,
      );
    }

    return {
      codchk,
      validado: dentro,
      distancia_metros: distancia === null ? null : Math.round(distancia),
      justificado: !dentro,
      foto: {
        capturado_em: analise.capturadoEm,
        atraso_segundos: analise.atrasoSegundos,
      },
    };
  }

  async doVendedor(codvend: number, limit?: number) {
    const checkins = await this.store.doVendedor(codvend, limit);
    return checkins.map((c) => this.format(c));
  }

  /**
   * Último check-in de cada cliente — é o "Último checkin: 20/02 - 153 dias"
   * da lista de clientes.
   */
  async ultimoPorCliente(codvend: number) {
    const checkins = await this.store.doVendedor(codvend, 1000);
    const ultimo = new Map<number, Checkin>();

    // A consulta já vem do mais recente para o mais antigo, então o primeiro
    // de cada cliente é o último check-in dele.
    for (const c of checkins) {
      const codparc = Number(c.codparc);
      if (!ultimo.has(codparc)) ultimo.set(codparc, c);
    }

    return [...ultimo.values()].map((c) => this.format(c));
  }

  /**
   * Nome e CNPJ do cliente e apelido do vendedor, guardados junto do
   * check-in. Falha de leitura não impede a visita: grava sem o nome.
   */
  private async nomes(codparc: number, codvend: number, parceiro?: ParceiroEndereco) {
    const [cliente, nomevend] = await Promise.all([
      (this.clientesErp?.emUso()
        ? this.clientesErp.resumo(codparc)
        : this.repo.findClienteResumoCheckout(codparc)
      ).catch((erro: any) => {
        this.logger.warn(`Dados do cliente ${codparc} não lidos: ${erro?.message ?? erro}`);
        return null;
      }),
      (this.clientesErp?.emUso()
        ? this.clientesErp.apelidoVendedor(codvend)
        : this.repo.findApelidoVendedor(codvend)
      ).catch((erro: any) => {
        this.logger.warn(`Apelido do vendedor ${codvend} não lido: ${erro?.message ?? erro}`);
        return null;
      }),
    ]);
    return {
      nomeparc: cliente?.nomeparc ?? parceiro?.nomeparc?.trim() ?? null,
      cnpj: cliente?.cnpj ?? null,
      nomevend,
    };
  }

  /** O app deixa digitar mais do que a coluna cabe: corta em vez de recusar. */
  private cortarJustificativa(texto: string | undefined): string | null {
    const t = texto?.trim();
    if (!t) return null;
    return t.slice(0, JUSTIF_MAX).trimEnd();
  }

  /** O app manda ISO; sem data ou com data inválida vale a hora do servidor. */
  private dataDoCheckin(iso?: string): Date {
    const data = iso ? new Date(iso) : new Date();
    return Number.isNaN(data.getTime()) ? new Date() : data;
  }

  /** Haversine. Em distância de bairro, a curvatura da Terra não muda nada,
   * mas a fórmula é curta o bastante para não valer aproximar. */
  private metrosEntre(
    lat1: number,
    lng1: number,
    lat2: number,
    lng2: number,
  ): number {
    const R = 6_371_000;
    const rad = (g: number) => (g * Math.PI) / 180;

    const p1 = rad(lat1);
    const p2 = rad(lat2);
    const dp = rad(lat2 - lat1);
    const dl = rad(lng2 - lng1);

    const a =
      Math.sin(dp / 2) ** 2 +
      Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;

    return 2 * R * Math.asin(Math.sqrt(a));
  }

  private formatar(metros: number) {
    return metros >= 1000
      ? `${(metros / 1000).toFixed(1)} km`
      : `${Math.round(metros)} m`;
  }

  /**
   * O gateway devolve data como `ddMMyyyy HH:mm:ss` — sem separador na parte
   * da data. O app faz `DateTime.parse`, que não entende isso e cairia no
   * "agora": toda visita apareceria como feita hoje.
   */
  private paraIso(bruto: string | null): string | null {
    if (!bruto) return null;

    const m = /^(\d{2})(\d{2})(\d{4})[ T]?(\d{2}:\d{2}:\d{2})?/.exec(
      bruto.trim(),
    );

    if (!m) return bruto;

    const [, dia, mes, ano, hora] = m;
    return `${ano}-${mes}-${dia}T${hora ?? '00:00:00'}`;
  }

  private format(c: Checkin) {
    const distancia = c.distancia === null ? null : Number(c.distancia);

    return {
      codchk: Number(c.codchk),
      codparc: Number(c.codparc),
      nomeparc: c.nomeparc,
      codvend: Number(c.codvend),
      registrado_em: this.paraIso(c.dhchk),
      latitude: c.numlat,
      longitude: c.numlong,
      distancia_metros: distancia === null ? null : Math.round(distancia * 1000),
      // Sem justificativa e dentro do raio = visita conferida pelo GPS.
      validado: !c.justif && distancia !== null && distancia * 1000 <= RAIO_METROS,
      justificativa: c.justif,
    };
  }
}
