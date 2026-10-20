/**
 * Aplica as migrations de `prisma/migrations/manual/*.sql` que ainda não
 * rodaram neste banco, em ordem, uma vez cada. Roda no deploy, antes de subir
 * a versão nova da API.
 *
 * Uma vez só, e não "todas a cada deploy": 009 e 015 reescrevem `role` e
 * devolvem permissões em lote — rodar de novo desfaria o que o painel ajustou.
 * O que já rodou fica em `migrations_manuais`.
 *
 * Linha de base: até a 016 tudo foi aplicado à mão, antes desta tabela
 * existir. Quando ela é criada, essas entram como aplicadas sem rodar.
 *
 * Uso (DATABASE_URL no ambiente):
 *   node prisma/migrations/aplicar-manuais.js
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { PrismaClient } = require('@prisma/client');

const PASTA = path.join(__dirname, 'manual');
const SCHEMA = path.join(__dirname, '..', 'schema.prisma');
const LINHA_DE_BASE = '016';

const prisma = new PrismaClient();

(async () => {
  const [{ existe }] = await prisma.$queryRawUnsafe(
    `select to_regclass('public.migrations_manuais') is not null as existe`,
  );

  const arquivos = fs
    .readdirSync(PASTA)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();

  if (!existe) {
    await prisma.$executeRawUnsafe(
      `create table migrations_manuais (
         nome        varchar(255) not null primary key,
         aplicada_em timestamp(0) not null default now()
       )`,
    );
    for (const nome of arquivos.filter((f) => f.slice(0, 3) <= LINHA_DE_BASE)) {
      await prisma.$executeRawUnsafe(
        `insert into migrations_manuais (nome) values ($1)`,
        nome,
      );
    }
    console.log(`==> migrations_manuais criada; linha de base até ${LINHA_DE_BASE}`);
  }

  const aplicadas = new Set(
    (await prisma.$queryRawUnsafe(`select nome from migrations_manuais`)).map(
      (l) => l.nome,
    ),
  );
  const pendentes = arquivos.filter((f) => !aplicadas.has(f));

  if (pendentes.length === 0) {
    console.log('==> nenhuma migration pendente');
    return;
  }

  for (const nome of pendentes) {
    console.log(`==> aplicando ${nome}`);
    // O CLI do Prisma roda o arquivo inteiro (vários comandos), o que o
    // $executeRaw não faz. Falhou, para tudo: o deploy não sobe a versão nova.
    execFileSync(
      'prisma',
      ['db', 'execute', '--file', path.join(PASTA, nome), '--schema', SCHEMA],
      { stdio: 'inherit' },
    );
    await prisma.$executeRawUnsafe(
      `insert into migrations_manuais (nome) values ($1)`,
      nome,
    );
  }
})()
  .catch((erro) => {
    console.error(erro);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
