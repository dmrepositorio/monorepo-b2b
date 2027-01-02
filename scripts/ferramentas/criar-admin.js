/**
 * Cria (ou promove) a conta de admin do painel.
 *
 * Existe porque criar usuário pelo painel exige a permissão
 * `admin.usuarios.gerenciar` — sem uma conta de admin de partida ninguém
 * conseguiria entrar para criar a primeira. Depois desta, todo o resto sai
 * pela tela.
 *
 * Uso:
 *   node -r dotenv/config scripts/ferramentas/criar-admin.js <email> <senha> "<nome>"
 *
 * Rodar de novo com o mesmo e-mail troca a senha e promove a conta a admin —
 * é o caminho para recuperar acesso perdido.
 */
const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const [, , emailBruto, senha, nome] = process.argv;

if (!emailBruto || !senha) {
  console.error(
    'uso: node -r dotenv/config scripts/ferramentas/criar-admin.js <email> <senha> "<nome>"',
  );
  process.exit(1);
}

if (senha.length < 8) {
  console.error('a senha precisa de ao menos 8 caracteres');
  process.exit(1);
}

const prisma = new PrismaClient();
const email = emailBruto.trim().toLowerCase();

(async () => {
  const agora = new Date();
  const hash = await bcrypt.hash(senha, 10);
  const existente = await prisma.users.findUnique({ where: { email } });

  const conta = existente
    ? await prisma.users.update({
        where: { email },
        data: {
          password: hash,
          role: 'admin',
          released: true,
          ...(nome ? { name: nome } : {}),
          updated_at: agora,
        },
      })
    : await prisma.users.create({
        data: {
          name: nome || 'Administrador',
          email,
          password: hash,
          role: 'admin',
          released: true,
          email_verified_at: agora,
          created_at: agora,
          updated_at: agora,
        },
      });

  // Admin não recebe linha em user_permissions de propósito: o guard libera
  // pelo papel. Assim ninguém se tranca para fora desmarcando a caixa errada.
  console.log(
    `${existente ? 'promovido a' : 'criado'} admin: ${conta.email} (id ${conta.id})`,
  );

  await prisma.$disconnect();
})().catch(async (erro) => {
  console.error('erro:', erro.message);
  await prisma.$disconnect();
  process.exit(1);
});
