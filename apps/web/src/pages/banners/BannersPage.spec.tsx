import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from '../../lib/api';
import * as recorte from '../../lib/recorte';
import BannersPage from './BannersPage';

const rotacao = { segundos: 6, minimo: 3, maximo: 30, padrao: 6 };
const slot = (id: string, extra = {}) => ({
  id, nome: id, descricao: 'x.', rotativo: false, proporcao: '', largura: 1080, altura: 1080, celular: null, ...extra,
});
const slots = [
  slot('home_principal', { rotativo: true, largura: 1920, altura: 600, celular: { largura: 1080, altura: 810 } }),
  slot('popup'),
];
const banner = (id: number, extra: Partial<api.Banner> = {}): api.Banner => ({
  id, slot: 'home_principal', url: `https://x/${id}`, url_celular: null, mime: 'image/webp', bytes: 1,
  titulo: `Arte ${id}`, link: null, ordem: id, ativo: true, inicia_em: null, termina_em: null, created_at: '', ...extra,
});

async function abrir(lista: api.Banner[] = []) {
  vi.spyOn(api, 'listBanners').mockResolvedValue(lista);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BannersPage />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Artes deste espaço' });
}
const previa = () => within(screen.getByRole('region', { name: 'Prévia da loja' }));
async function escolher(rotulo: RegExp, nome = 'foto.jpg') {
  fireEvent.change(screen.getByLabelText(rotulo), { target: { files: [new File(['x'], nome, { type: 'image/jpeg' })] } });
}

describe('BannersPage', () => {
  let criar: ReturnType<typeof vi.spyOn>;
  let gerar: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(api, 'listBannerSlots').mockResolvedValue({ slots, rotacao });
    vi.spyOn(api, 'getSettings').mockResolvedValue({} as api.Settings);
    criar = vi.spyOn(api, 'createBanner').mockResolvedValue(banner(9));
    vi.spyOn(recorte, 'lerImagem').mockResolvedValue({ url: 'blob:1', largura: 800, altura: 600 });
    gerar = vi.spyOn(recorte, 'gerarArte').mockImplementation(async (_a, _u, _c, alvo) => new File([], `${alvo.largura}.webp`));
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('a prévia mostra só o que está no ar e, por cima, a arte nova; avisa que a imagem é pequena', async () => {
    await abrir([banner(1), banner(2, { ativo: false }), banner(3, { inicia_em: '2999-01-01T00:00:00Z' })]);
    await waitFor(() => expect(previa().getByText(/No ar agora: Arte 1$/)).toBeTruthy());
    expect(previa().queryByText(/de 2/)).toBeNull();

    await escolher(/^Imagem/);
    expect(await previa().findByText(/Arte nova, ainda não publicada: foto.jpg \(2 de 2\)/)).toBeTruthy();
    expect(screen.getAllByText(/Imagem pequena: vai aparecer borrada/).length).toBeGreaterThan(0);
  });

  it('publica o recorte do computador e o do celular, com os campos', async () => {
    await abrir();
    await escolher(/^Imagem/);
    await screen.findByRole('group', { name: 'No celular' });
    fireEvent.change(screen.getByLabelText(/^Título/), { target: { value: ' Baterias ' } });
    fireEvent.change(screen.getByLabelText(/^Link/), { target: { value: '/busca?q=bateria' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publicar banner' }));
    await screen.findByText(/Banner publicado/);
    const enviado = (criar.mock.calls[0] as any)[0];
    expect(enviado).toMatchObject({ slot: 'home_principal', titulo: 'Baterias', link: '/busca?q=bateria' });
    expect([enviado.imagem.name, enviado.imagem_celular.name]).toEqual(['1920.webp', '1080.webp']);
    expect(gerar).toHaveBeenCalledTimes(2);
  });

  it('erro ao publicar mantém o recorte na tela', async () => {
    criar.mockRejectedValue(new Error('rede'));
    await abrir();
    await escolher(/^Imagem/);
    fireEvent.click(await screen.findByRole('button', { name: 'Publicar banner' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publicar banner' })).toBeTruthy();
  });

  it('"outra imagem" no celular só publica depois de escolher a imagem', async () => {
    await abrir();
    await escolher(/^Imagem/);
    fireEvent.click(await screen.findByRole('radio', { name: 'Outra imagem' }));
    const botao = () => screen.getByRole('button', { name: 'Publicar banner' }) as HTMLButtonElement;
    expect(botao().disabled).toBe(true);
    await escolher(/^Imagem para o celular/, 'cel.jpg');
    await waitFor(() => expect(botao().disabled).toBe(false));
  });

  it('salva o tempo escolhido', async () => {
    const salvar = vi.spyOn(api, 'saveRotacao').mockResolvedValue({ ...rotacao, segundos: 10 });
    await abrir();
    fireEvent.change(screen.getByRole('slider', { name: /Segundos/ }), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar tempo' }));
    await waitFor(() => expect(salvar).toHaveBeenCalledWith(10));
    expect(await screen.findByText('Tempo salvo. Já vale na loja.')).toBeTruthy();
  });

  it('descer manda a sequência inteira; o popup não tem tempo nem recorte de celular', async () => {
    const ordem = vi.spyOn(api, 'reorderBanners').mockResolvedValue([]);
    await abrir([banner(1), banner(2)]);
    fireEvent.click(await screen.findByRole('button', { name: 'Descer Arte 1' }));
    await waitFor(() => expect(ordem).toHaveBeenCalledWith('home_principal', [2, 1]));

    fireEvent.change(screen.getByLabelText('Onde aparece'), { target: { value: 'popup' } });
    expect(screen.queryByRole('heading', { name: 'Tempo de cada arte' })).toBeNull();
    await escolher(/^Imagem/);
    fireEvent.click(await screen.findByRole('checkbox', { name: /imagem inteira/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Publicar banner' }));
    await waitFor(() => expect(criar).toHaveBeenCalled());
    expect((criar.mock.calls[0] as any)[0].imagem_celular).toBeUndefined();
    expect((gerar.mock.calls[0] as any)[2]).toEqual({ sx: 0, sy: 0, sw: 800, sh: 600 });
  });

  it('falha na leitura mostra o erro e o botão de tentar de novo', async () => {
    vi.spyOn(api, 'listBannerSlots').mockRejectedValue(new Error('fora'));
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BannersPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
  });
});
