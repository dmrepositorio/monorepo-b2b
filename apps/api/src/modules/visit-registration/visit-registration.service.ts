import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../checkin/storage.service';
import { isCnpj, onlyDigits } from '../../common/utils/documento.util';
import { CreateVisitRegistrationDto } from './dto/visit-registration.dto';

/** Uma linha de `visit_registration_fotos` já subida no MinIO. */
type FotoGravada = {
  object_key: string;
  mime: string;
  bytes: number;
};

@Injectable()
export class VisitRegistrationService {
  private readonly logger = new Logger(VisitRegistrationService.name);

  private readonly MAX_FOTOS = 10;
  private readonly TAMANHO_MAXIMO_BYTES = 10 * 1024 * 1024;
  private readonly MIMES = ['image/jpeg', 'image/jpg', 'image/png'];

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /**
   * Grava a ficha e as fotos.
   *
   * As fotos sobem antes do INSERT: se o MinIO estiver fora, a ficha não é
   * criada — em vez de sobrar um cadastro dizendo que tem foto e não ter. Se o
   * INSERT falhar depois, os objetos já enviados são apagados.
   */
  async criar(dto: CreateVisitRegistrationDto, fotos: Express.Multer.File[]) {
    const cnpj = onlyDigits(dto.cnpj);

    if (!isCnpj(cnpj)) {
      throw new BadRequestException({ cnpj: ['CNPJ inválido'] });
    }

    this.conferirFotos(fotos);

    const enviadas = await this.enviarFotos(cnpj, fotos);

    try {
      const registro = await this.prisma.visit_registrations.create({
        data: {
          seller_code: dto.seller_code,
          seller_name: dto.seller_name,
          codigo_cliente: dto.codigo_cliente,
          regiao: dto.regiao,
          cidade: dto.cidade,
          cnpj,
          telefone_fixo: onlyDigits(dto.telefone_fixo),
          celular: onlyDigits(dto.celular),
          email: dto.email,
          responsavel_financeiro: dto.responsavel_financeiro,
          tipo_cadastro: dto.tipo_cadastro,
          contrato_social: dto.contrato_social,
          observacoes: dto.observacoes,
          fotos: { create: enviadas },
        },
        include: { fotos: true },
      });

      return this.formatar(registro);
    } catch (erro) {
      // O INSERT caiu, mas os arquivos já estão no bucket. Sem isso eles
      // ficariam órfãos, sem nenhuma linha apontando para eles.
      await Promise.all(enviadas.map((f) => this.descartar(f.object_key)));
      throw erro;
    }
  }

  /** Os cadastros do vendedor, do mais novo para o mais velho. */
  async doVendedor(sellerCode: number, limit = 50) {
    const registros = await this.prisma.visit_registrations.findMany({
      where: { seller_code: sellerCode },
      orderBy: { created_at: 'desc' },
      take: limit,
      include: { fotos: true },
    });

    return Promise.all(registros.map((r) => this.formatar(r)));
  }

  private conferirFotos(fotos: Express.Multer.File[]) {
    if (!fotos?.length) {
      throw new BadRequestException({
        fotos: ['Envie ao menos uma foto da fachada ou do interior'],
      });
    }

    // O FilesInterceptor já corta no limite, mas a mensagem dele é genérica.
    if (fotos.length > this.MAX_FOTOS) {
      throw new BadRequestException({
        fotos: [`Envie no máximo ${this.MAX_FOTOS} fotos`],
      });
    }

    for (const foto of fotos) {
      if (!this.MIMES.includes(foto.mimetype)) {
        throw new BadRequestException({
          fotos: [`Formato de imagem não aceito (${foto.mimetype})`],
        });
      }

      if (foto.size > this.TAMANHO_MAXIMO_BYTES) {
        throw new BadRequestException({
          fotos: [`A foto ${foto.originalname} passou de 10 MB`],
        });
      }
    }
  }

  /**
   * Sobe tudo para o MinIO. Uma falha no meio derruba o envio inteiro, e o que
   * já subiu é apagado — senão o bucket acumula arquivo sem dono.
   *
   * A chave é `{cnpj}/{aaaa-mm}/{uuid}.{ext}`. CNPJ na frente porque a busca
   * que se faz depois é "as fotos daquele cliente" — com esse prefixo o MinIO
   * lista tudo dele de uma vez, sem varrer o bucket. O mês separa visitas
   * diferentes ao mesmo CNPJ e é o recorte natural para regra de retenção.
   *
   * Quem manda mesmo é a tabela `visit_registration_fotos`: ela guarda a
   * `object_key` e liga a foto à ficha. O caminho é para o humano que vai
   * abrir o console do MinIO.
   */
  private async enviarFotos(
    cnpj: string,
    fotos: Express.Multer.File[],
  ): Promise<FotoGravada[]> {
    const enviadas: FotoGravada[] = [];
    const mes = new Date().toISOString().slice(0, 7);

    try {
      for (const foto of fotos) {
        const extensao = foto.mimetype.includes('png') ? 'png' : 'jpg';
        const chave = `${cnpj}/${mes}/${randomUUID()}.${extensao}`;

        await this.storage.enviar(chave, foto.buffer, foto.mimetype);

        enviadas.push({
          object_key: chave,
          mime: foto.mimetype,
          bytes: foto.size,
        });
      }

      return enviadas;
    } catch (erro) {
      await Promise.all(enviadas.map((f) => this.descartar(f.object_key)));
      throw erro;
    }
  }

  private async descartar(chave: string) {
    await this.storage.remover(chave).catch((erro) => {
      this.logger.warn(`Não deu para apagar ${chave}: ${erro?.message}`);
    });
  }

  /** O id é bigint no Postgres; o app lê como número. */
  private async formatar(registro: {
    id: bigint;
    seller_code: number;
    seller_name: string;
    codigo_cliente: string;
    regiao: string;
    cidade: string;
    cnpj: string;
    telefone_fixo: string;
    celular: string;
    email: string;
    responsavel_financeiro: string;
    tipo_cadastro: string;
    contrato_social: boolean;
    observacoes: string;
    created_at: Date;
    fotos: { id: bigint; object_key: string }[];
  }) {
    return {
      id: Number(registro.id),
      seller_code: registro.seller_code,
      seller_name: registro.seller_name,
      codigo_cliente: registro.codigo_cliente,
      regiao: registro.regiao,
      cidade: registro.cidade,
      cnpj: registro.cnpj,
      telefone_fixo: registro.telefone_fixo,
      celular: registro.celular,
      email: registro.email,
      responsavel_financeiro: registro.responsavel_financeiro,
      tipo_cadastro: registro.tipo_cadastro,
      contrato_social: registro.contrato_social,
      observacoes: registro.observacoes,
      created_at: registro.created_at.toISOString(),
      fotos: await Promise.all(
        registro.fotos.map(async (f) => ({
          id: Number(f.id),
          url: await this.storage.url(f.object_key),
        })),
      ),
    };
  }
}
