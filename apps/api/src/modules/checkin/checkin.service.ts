import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { SankhyaService } from '../sankhya/sankhya.service';
import {
  Checkin,
  ParceiroEndereco,
  SankhyaRepository,
  TABELA_CHECKIN,
} from '../sankhya/sankhya.repository';
import { GeocodeService } from './geocode.service';
import { CheckinFotoService } from './checkin-foto.service';
import { CreateCheckinDto } from './dto/checkin.dto';

/** Distância máxima entre o GPS do vendedor e o endereço do cliente. */
const RAIO_METROS = 200;

/** Tamanho da coluna JUSTIF quando o ERP não responde: o original, 100 bytes. */
const JUSTIF_BYTES_PADRAO = 100;
/** A coluna pode ser aumentada no ERP; relê o tamanho a cada hora. */
const JUSTIF_TAMANHO_TTL_MS = 60 * 60 * 1000;

/**
 * Check-in de visita.
 *
 * Grava na `AD_CHECKINB2B` do ERP: GPS do vendedor, coordenada do cliente e a
 * distância. Gravar lá é o que faz o histórico sobreviver a desinstalar o
 * app, que era o requisito.
 *
 * Quem decide se a visita vale é o servidor, a cada check-in: ele resolve o
 * endereço do cliente na hora e compara com o GPS que veio do aparelho. Duas
 * provas são exigidas juntas — estar perto e a foto da fachada. Nenhuma das
 * duas sozinha registra visita.
 */
@Injectable()
export class CheckinService {
  private readonly logger = new Logger(CheckinService.name);
  private justifBytes: { valor: number; lidoEm: number } | null = null;

  constructor(
    private readonly repo: SankhyaRepository,
    private readonly sankhya: SankhyaService,
    private readonly geocode: GeocodeService,
    private readonly fotos: CheckinFotoService,
  ) {}

  /**
   * A ordem aqui não é acidental:
   *
   *   1. a foto é conferida primeiro — recusa não deixa rastro no ERP;
   *   2. depois a distância, que pode pedir justificativa;
   *   3. a foto sobe para o MinIO;
   *   4. só então o check-in entra na AD_CHECKINB2B.
   *
   * Se o passo 4 falhar, a foto é apagada do MinIO. É o que garante que não
   * exista visita sem prova nem prova sem visita.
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
    const preparoPromessa = this.prepararGravacao(dto.justificativa);

    // Evita unhandledRejection se um lado falhar enquanto o outro ainda roda.
    uploadPromessa.catch(() => undefined);
    preparoPromessa.catch(() => undefined);

    let objectKey: string;
    let preparo: { codchkInicial: number; justif: string | null };

    try {
      [objectKey, preparo] = await Promise.all([
        uploadPromessa,
        preparoPromessa,
      ]);
    } catch (erro) {
      const chaveEnviada = await uploadPromessa.catch(() => null);
      if (chaveEnviada) {
        await this.fotos.descartar(chaveEnviada);
      }
      throw erro;
    }

    let codchk: number;

    try {
      codchk = await this.gravar(
        dto,
        alvo,
        distancia,
        preparo.codchkInicial,
        preparo.justif,
      );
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
      // O check-in já está no ERP e não dá para desfazer sem risco. A foto
      // fica no MinIO e o log guarda a chave para religar à mão.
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
    const checkins = await this.repo.findCheckins(codvend, limit);
    return checkins.map((c) => this.format(c));
  }

  /**
   * Último check-in de cada cliente — é o "Último checkin: 20/02 - 153 dias"
   * da lista de clientes.
   */
  async ultimoPorCliente(codvend: number) {
    const checkins = await this.repo.findCheckins(codvend, 1000);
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
   * Prepara os dados de leitura necessários antes de gravar no ERP:
   *  - busca o próximo CODCHK;
   *  - só consulta o tamanho da coluna JUSTIF no dicionário do ERP quando a
   *    justificativa ultrapassa o tamanho original (100 bytes), rodando em
   *    paralelo com `proximoCodchk`.
   */
  private async prepararGravacao(
    justificativa?: string,
  ): Promise<{ codchkInicial: number; justif: string | null }> {
    const limpa = justificativa?.trim();
    const precisaConsultarTamanho =
      !!limpa && Buffer.byteLength(limpa, 'utf8') > JUSTIF_BYTES_PADRAO;

    const [codchkInicial, maxBytes] = await Promise.all([
      this.repo.proximoCodchk(),
      precisaConsultarTamanho
        ? this.tamanhoJustif()
        : Promise.resolve(JUSTIF_BYTES_PADRAO),
    ]);

    return {
      codchkInicial,
      justif: limpa ? this.cortarJustificativa(limpa, maxBytes) : null,
    };
  }

  /**
   * Grava na AD_CHECKINB2B.
   *
   * A tabela não tem sequence nem trigger para o CODCHK (conferido em
   * ALL_SEQUENCES e ALL_TRIGGERS), então o número sai de max+1 — e duas
   * gravações no mesmo instante pegariam o mesmo. A repetição cobre apenas
   * colisão de chave (ORA-00001); timeout ou outra falha sobe sem repetir
   * a escrita para não duplicar o check-in.
   */
  private async gravar(
    dto: CreateCheckinDto,
    alvo: { latitude: number; longitude: number } | null,
    distancia: number | null,
    codchkInicial: number,
    justif: string | null,
  ): Promise<number> {
    for (let tentativa = 0; tentativa < 3; tentativa++) {
      const codchk =
        tentativa === 0
          ? codchkInicial
          : (await this.repo.proximoCodchk()) + tentativa;

      try {
        await this.sankhya.saveRecord(TABELA_CHECKIN, {
          CODCHK: codchk,
          CODPARC: dto.codparc,
          CODVEND: dto.codvend,
          // O ERP guarda como texto, com ponto decimal — mesmo formato da
          // AD_CHECKINVIDYA.
          NUMLAT: String(dto.latitude),
          NUMLONG: String(dto.longitude),
          NUMLATPARC: alvo ? String(alvo.latitude) : '0',
          NUMLONGPARC: alvo ? String(alvo.longitude) : '0',
          // DISTANCIA é em km na tabela existente.
          DISTANCIA: distancia === null ? 0 : Number((distancia / 1000).toFixed(4)),
          DHCHK: this.paraSankhya(dto.registrado_em),
          JUSTIF: justif,
          GERVENDA: 'N',
          CHKOUTCOMPLETED: 'N',
          // Só chega aqui com foto: `registrar` recusa sem ela.
          FOTO: 'S',
        });

        return codchk;
      } catch (erro: any) {
        const duplicado = /unique|duplicate|ORA-00001/i.test(
          erro?.message ?? '',
        );

        if (!duplicado || tentativa === 2) throw erro;

        this.logger.warn(`CODCHK ${codchk} já usado, tentando o seguinte.`);
      }
    }

    throw new BadRequestException('Não foi possível registrar o check-in.');
  }

  /**
   * O app deixa digitar mais do que a coluna pode caber: corta em vez de
   * recusar a visita. Por bytes porque acento ocupa dois.
   */
  private cortarJustificativa(texto: string | undefined, bytes: number): string | null {
    let t = texto?.trim();
    if (!t) return null;
    while (Buffer.byteLength(t, 'utf8') > bytes) t = t.slice(0, -1);
    return t.trimEnd();
  }

  /**
   * Tamanho real da JUSTIF no ERP. Lido do banco para que aumentar a coluna
   * (ALTER TABLE) passe a valer sem nova versão da API, e para que a API
   * nunca mande mais do que a coluna cabe.
   */
  private async tamanhoJustif(): Promise<number> {
    const agora = Date.now();
    if (this.justifBytes && agora - this.justifBytes.lidoEm < JUSTIF_TAMANHO_TTL_MS) {
      return this.justifBytes.valor;
    }
    try {
      const row = await this.sankhya.queryFirst<{ tamanho: number | string }>(
        `select DATA_LENGTH as tamanho from ALL_TAB_COLUMNS
          where TABLE_NAME = '${TABELA_CHECKIN}' and COLUMN_NAME = 'JUSTIF'`,
      );
      const valor = Number(row?.tamanho);
      if (Number.isFinite(valor) && valor > 0) {
        this.justifBytes = { valor, lidoEm: agora };
        return valor;
      }
    } catch (erro: any) {
      this.logger.warn(`Tamanho da JUSTIF não lido: ${erro?.message ?? erro}`);
    }
    return this.justifBytes?.valor ?? JUSTIF_BYTES_PADRAO;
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
   * O app manda ISO; o CRUD do Sankhya quer `dd/MM/yyyy HH:mm:ss`.
   *
   * Medido: mandando `2026-07-27 15:05:35` ele recusa com "Erro de conversão
   * de valor para o campo 'DHCHK'".
   */
  private paraSankhya(iso?: string) {
    const data = iso ? new Date(iso) : new Date();
    const valida = Number.isNaN(data.getTime()) ? new Date() : data;

    const dois = (n: number) => String(n).padStart(2, '0');

    return (
      `${dois(valida.getDate())}/${dois(valida.getMonth() + 1)}/` +
      `${valida.getFullYear()} ${dois(valida.getHours())}:` +
      `${dois(valida.getMinutes())}:${dois(valida.getSeconds())}`
    );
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
