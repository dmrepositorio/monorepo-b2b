/** Contas e geração da arte do banner no tamanho do espaço. */

export type Medida = { largura: number; altura: number };
/** Zoom de 1 a 3; posição de 0 (esquerda/topo) a 1 (direita/base). */
export type Enquadre = { zoom: number; x: number; y: number };
export type Corte = { sx: number; sy: number; sw: number; sh: number };

export const ENQUADRE_INICIAL: Enquadre = { zoom: 1, x: 0.5, y: 0.5 };
export const ZOOM_MAXIMO = 3;

/** O pedaço da imagem que preenche o espaço, sem distorcer. */
export function cortar(imagem: Medida, alvo: Medida, { zoom, x, y }: Enquadre): Corte {
  const razao = alvo.largura / alvo.altura;
  const sw = Math.min(imagem.largura, imagem.altura * razao) / zoom;
  const sh = sw / razao;
  return { sx: (imagem.largura - sw) * x, sy: (imagem.altura - sh) * y, sw, sh };
}

export const inteira = (i: Medida): Corte => ({ sx: 0, sy: 0, sw: i.largura, sh: i.altura });

export type Nitidez = 'boa' | 'media' | 'ruim';

/** Compara os pixels do pedaço escolhido com os que o espaço pede. */
export function nitidez(corte: Corte, alvo: Medida): Nitidez {
  const r = Math.min(corte.sw / alvo.largura, 1);
  return r > 0.99 ? 'boa' : r >= 0.6 ? 'media' : 'ruim';
}

/** Quanto da imagem fica de fora, de 0 a 100. */
export function foraDoCorte(corte: Corte, imagem: Medida): number {
  return Math.round((1 - (corte.sw * corte.sh) / (imagem.largura * imagem.altura)) * 100);
}

export function lerImagem(arquivo: File): Promise<{ url: string } & Medida> {
  const url = URL.createObjectURL(arquivo);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ url, largura: img.naturalWidth, altura: img.naturalHeight });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Não foi possível abrir esta imagem. Use JPEG, PNG ou WebP.'));
    };
    img.src = url;
  });
}

const paraBlob = (c: HTMLCanvasElement, tipo: string) =>
  new Promise<Blob | null>((r) => c.toBlob(r, tipo, 0.86));

/**
 * Recorta e reduz para o tamanho do espaço, em WebP. Nunca amplia: esticar
 * não traz nitidez, só deixa o arquivo maior.
 */
export async function gerarArte(
  arquivo: File,
  url: string,
  corte: Corte,
  alvo: Medida,
): Promise<File> {
  const img = new Image();
  img.src = url;
  await img.decode();

  const largura = Math.round(Math.min(corte.sw, alvo.largura));
  const altura = Math.round((largura * corte.sh) / corte.sw);
  const canvas = document.createElement('canvas');
  canvas.width = largura;
  canvas.height = altura;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador não conseguiu preparar a imagem.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, corte.sx, corte.sy, corte.sw, corte.sh, 0, 0, largura, altura);

  let blob = await paraBlob(canvas, 'image/webp');
  if (blob?.type !== 'image/webp') {
    // Navegador sem WebP devolveria um PNG enorme. JPEG não tem transparência.
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, largura, altura);
    blob = await paraBlob(canvas, 'image/jpeg');
  }
  if (!blob) throw new Error('Este navegador não conseguiu preparar a imagem.');

  // Já estava no tamanho certo e era menor: refazer só perderia qualidade.
  const intacta =
    corte.sw >= img.naturalWidth && corte.sh >= img.naturalHeight && corte.sw <= alvo.largura;
  if (intacta && arquivo.size <= blob.size) return arquivo;

  const nome = arquivo.name.replace(/\.[^.]*$/, '') || 'banner';
  return new File([blob], `${nome}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`, { type: blob.type });
}
