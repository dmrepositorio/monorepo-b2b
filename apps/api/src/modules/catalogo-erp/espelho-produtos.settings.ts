import { PrismaService } from '../../prisma/prisma.service';

/** Marcos, origem e resumos do espelho ficam na tabela `settings` (chave/valor). */

export async function lerChave(prisma: PrismaService, chave: string): Promise<string | null> {
  const l = await prisma.settings.findUnique({ where: { chave } });
  return l?.valor ?? null;
}

export async function lerJson(
  prisma: PrismaService,
  chave: string,
): Promise<Record<string, unknown> | null> {
  const v = await lerChave(prisma, chave);
  if (!v) return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

export async function salvarChave(prisma: PrismaService, chave: string, valor: string) {
  await prisma.settings.upsert({
    where: { chave },
    create: { chave, valor },
    update: { valor, updated_at: new Date() },
  });
}
