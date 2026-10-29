import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateVisitDto, UpdateVisitDto } from './dto/visit.dto';

@Injectable()
export class VisitService {
  constructor(private readonly prisma: PrismaService) {}

  /** Agenda do vendedor, da mais próxima para a mais distante. */
  async findBySeller(sellerId: number, status?: string) {
    const visits = await this.prisma.visits.findMany({
      where: { seller_code: sellerId, ...(status ? { status } : {}) },
      orderBy: { scheduled_at: 'asc' },
    });

    return visits.map((v) => this.format(v));
  }

  /** Quantas visitas o vendedor ainda tem pela frente — é o card do dashboard. */
  async countUpcoming(sellerId: number) {
    const total = await this.prisma.visits.count({
      where: {
        seller_code: sellerId,
        status: 'scheduled',
        scheduled_at: { gte: new Date() },
      },
    });

    return { total };
  }

  async create(dto: CreateVisitDto) {
    const visit = await this.prisma.visits.create({
      data: {
        seller_code: dto.seller_id,
        codparc: dto.codparc ?? null,
        customer_name: dto.customer_name.trim(),
        phone: dto.phone?.trim() || null,
        scheduled_at: new Date(dto.scheduled_at),
        notes: dto.notes?.trim() || null,
      },
    });

    return this.format(visit);
  }

  async update(id: number, dto: UpdateVisitDto) {
    await this.findOrFail(id);

    const visit = await this.prisma.visits.update({
      where: { id },
      data: {
        ...(dto.codparc !== undefined && { codparc: dto.codparc }),
        ...(dto.customer_name !== undefined && {
          customer_name: dto.customer_name.trim(),
        }),
        ...(dto.phone !== undefined && { phone: dto.phone.trim() || null }),
        ...(dto.scheduled_at !== undefined && {
          scheduled_at: new Date(dto.scheduled_at),
        }),
        ...(dto.status !== undefined && { status: dto.status }),
        ...(dto.notes !== undefined && { notes: dto.notes.trim() || null }),
        updated_at: new Date(),
      },
    });

    return this.format(visit);
  }

  async remove(id: number) {
    await this.findOrFail(id);
    await this.prisma.visits.delete({ where: { id } });

    return { deleted: true };
  }

  /** CODVEND da agenda onde a visita está; nulo se a visita não existe. */
  async vendedorDa(id: number): Promise<number | null> {
    const visit = await this.prisma.visits.findUnique({
      where: { id },
      select: { seller_code: true },
    });
    return visit ? Number(visit.seller_code) : null;
  }

  private async findOrFail(id: number) {
    const visit = await this.prisma.visits.findUnique({ where: { id } });

    if (!visit) throw new NotFoundException('Visita não encontrada');

    return visit;
  }

  /** O id é bigint no Postgres; o app lê como número. */
  private format(visit: {
    id: bigint;
    seller_code: number;
    codparc: number | null;
    customer_name: string;
    phone: string | null;
    scheduled_at: Date;
    status: string;
    notes: string | null;
  }) {
    return {
      id: Number(visit.id),
      seller_id: visit.seller_code,
      codparc: visit.codparc,
      customer_name: visit.customer_name,
      phone: visit.phone,
      scheduled_at: visit.scheduled_at.toISOString(),
      status: visit.status,
      notes: visit.notes,
    };
  }
}
