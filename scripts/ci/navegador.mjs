// Caminho principal num navegador de verdade: entrar no painel, publicar banner e vê-lo na loja.
import { deflateSync, crc32 } from 'node:zlib';
import { chromium } from 'playwright';

const PAINEL = 'http://127.0.0.1:4301';
const LOJA = 'http://127.0.0.1:4310';
const TITULO = 'Banner do CI';

/** PNG de uma cor só, para não guardar imagem no repositório. */
function png(largura, altura) {
  const bloco = (tipo, corpo) => {
    const miolo = Buffer.concat([Buffer.from(tipo), corpo]);
    const tam = Buffer.alloc(4);
    tam.writeUInt32BE(corpo.length);
    const soma = Buffer.alloc(4);
    soma.writeUInt32BE(crc32(miolo));
    return Buffer.concat([tam, miolo, soma]);
  };
  const cab = Buffer.alloc(13);
  cab.writeUInt32BE(largura, 0);
  cab.writeUInt32BE(altura, 4);
  cab.set([8, 2, 0, 0, 0], 8);
  const linha = Buffer.concat([Buffer.from([0]), Buffer.alloc(largura * 3, 0x55)]);
  const pontos = deflateSync(Buffer.concat(Array(altura).fill(linha)));
  const inicio = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    inicio,
    bloco('IHDR', cab),
    bloco('IDAT', pontos),
    bloco('IEND', Buffer.alloc(0)),
  ]);
}

const navegador = await chromium.launch();
try {
  const contexto = await navegador.newContext({ viewport: { width: 1280, height: 900 } });
  contexto.setDefaultTimeout(15_000);
  const falhas = new Set();
  contexto.on('response', (r) => {
    // 503 é o esperado sem Sankhya, que o CI não tem.
    if (r.status() >= 500 && r.status() !== 503)
      falhas.add(`${r.status()} ${new URL(r.url()).pathname}`);
  });

  const painel = await contexto.newPage();
  await painel.goto(`${PAINEL}/login`);
  await painel.locator('input[type=email],input[name=email]').first().fill('admin@ci.local');
  await painel.locator('input[type=password]').first().fill(process.env.CI_SENHA);
  await painel.locator('button[type=submit]').first().click();
  await painel.waitForURL((u) => !u.pathname.includes('login'));
  console.log('ok    painel: login');

  await painel.goto(`${PAINEL}/banners`);
  const arte = { name: 'arte.png', mimeType: 'image/png', buffer: png(1920, 600) };
  await painel
    .getByLabel(/^Imagem/)
    .first()
    .setInputFiles(arte);
  await painel.getByRole('group', { name: 'No celular', exact: true }).waitFor();
  await painel.getByLabel(/^Título/).fill(TITULO);
  await painel.getByRole('button', { name: 'Publicar banner' }).click();
  await painel.getByText(/Banner publicado/).waitFor();
  console.log('ok    painel: banner publicado');

  const loja = await contexto.newPage();
  await loja.goto(`${LOJA}/`);
  const imagem = loja.getByAltText(TITULO).first();
  await imagem.waitFor();
  await loja.waitForFunction(
    (t) => document.querySelector(`img[alt="${t}"]`)?.naturalWidth > 0,
    TITULO,
  );
  console.log('ok    loja: banner aparece');

  await loja.goto(`${LOJA}/entrar`);
  await loja.locator('input').first().waitFor();
  console.log('ok    loja: tela de entrada');
  if (falhas.size) throw new Error(`Erros no servidor: ${[...falhas].join(', ')}`);
} finally {
  await navegador.close();
}
