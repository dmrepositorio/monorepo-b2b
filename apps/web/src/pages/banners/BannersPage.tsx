import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  apiErrorMessage,
  createBanner,
  deleteBanner,
  getSettings,
  listBannerSlots,
  listBanners,
  reorderBanners,
  saveRotacao,
  updateBanner,
  type Banner,
  type BannerSlot,
  type Rotacao,
} from '../../lib/api';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { confirmar } from '@/lib/dialogos';
import {
  cortar,
  ENQUADRE_INICIAL,
  gerarArte,
  inteira,
  lerImagem,
  type Enquadre,
  type Medida,
} from '../../lib/recorte';
import { PreviaLoja, type ArtePrevia } from './PreviaLoja';
import { Recorte } from './Recorte';

type Imagem = { arquivo: File; url: string; enquadre: Enquadre } & Medida;
/** O celular mostra a arte larga inteira, um recorte dela ou outra imagem. */
type NoCelular = 'mesma' | 'recorte' | 'outra';
type Rascunho = {
  arte: Imagem;
  /** Fora do espaço principal dá para publicar sem recortar. */
  inteira: boolean;
  noCelular: NoCelular;
  enquadreCelular: Enquadre;
  outra: Imagem | null;
};

const ACEITA = 'image/jpeg,image/png,image/webp';

/** `datetime-local` trabalha sem fuso; a API guarda com fuso (ISO). */
function paraCampo(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function paraIso(campo: string) {
  return campo ? new Date(campo).toISOString() : null;
}

function situacao(b: Banner) {
  const agora = Date.now();
  if (!b.ativo) return 'Desligado';
  if (b.inicia_em && new Date(b.inicia_em).getTime() > agora) return 'Agendado';
  if (b.termina_em && new Date(b.termina_em).getTime() <= agora) return 'Saiu do ar';
  return 'No ar';
}

const nomeDo = (b: Banner) => b.titulo ?? `Banner ${b.id}`;
const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * Cadastro dos banners da vitrine.
 *
 * A ordem da lista É a ordem da rotação. Mover uma peça manda a sequência
 * inteira do espaço de uma vez (`reorderBanners`): item a item deixaria a
 * rotação embaralhada no meio do caminho.
 *
 * A arte é recortada e reduzida aqui, no navegador, antes de subir; a prévia
 * usa o mesmo corte, então o que ela mostra é o que vai para a loja.
 */
export default function BannersPage() {
  const qc = useQueryClient();
  const [slot, setSlot] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [editando, setEditando] = useState<Banner | null>(null);
  /** Nulo = vale o tempo gravado. */
  const [segundos, setSegundos] = useState<number | null>(null);

  const espacos = useQuery({ queryKey: ['banner-slots'], queryFn: listBannerSlots });
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const slots = espacos.data?.slots;
  const slotAtual = useMemo(() => slots?.find((s) => s.id === slot) ?? slots?.[0], [slots, slot]);
  const slotId = slotAtual?.id ?? '';
  const rotacao = espacos.data?.rotacao;

  const banners = useQuery({
    queryKey: ['banners', slotId],
    queryFn: () => listBanners(slotId),
    enabled: Boolean(slotId),
  });

  const aoSalvar = {
    onSuccess: () => {
      setErro(null);
      void qc.invalidateQueries({ queryKey: ['banners', slotId] });
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível salvar o banner')),
  };
  const alterar = useMutation({
    mutationFn: ({ id, ...dados }: { id: number } & Parameters<typeof updateBanner>[1]) =>
      updateBanner(id, dados),
    ...aoSalvar,
  });
  const reordenar = useMutation({
    mutationFn: (ids: number[]) => reorderBanners(slotId, ids),
    ...aoSalvar,
  });
  const apagar = useMutation({ mutationFn: deleteBanner, ...aoSalvar });

  const lista = banners.data ?? [];
  const noAr = lista.filter((b) => situacao(b) === 'No ar');

  function mover(indice: number, direcao: -1 | 1) {
    const ids = lista.map((b) => b.id);
    const destino = indice + direcao;
    [ids[indice], ids[destino]] = [ids[destino], ids[indice]];
    reordenar.mutate(ids);
  }

  const artes: ArtePrevia[] = noAr.map((b) => ({
    id: String(b.id),
    titulo: nomeDo(b),
    url: b.url,
    medida: { largura: 0, altura: 0 },
    celular: b.url_celular ? { url: b.url_celular, medida: { largura: 0, altura: 0 } } : null,
  }));
  if (rascunho && slotAtual) artes.push(arteDoRascunho(rascunho, slotAtual));

  const falhou = espacos.isError ? espacos : banners.isError ? banners : null;

  return (
    <div className="page">
      <header className="page-header">
        <h1>Banners</h1>
        <p className="muted">As artes da loja, por espaço, na ordem em que aparecem.</p>
      </header>

      {falhou ? (
        <p className="card error" role="alert">
          {apiErrorMessage(falhou.error, 'Não foi possível ler os banners')}{' '}
          <button type="button" className="btn" onClick={() => void falhou.refetch()}>
            Tentar de novo
          </button>
        </p>
      ) : null}
      {espacos.isLoading ? <p className="muted">Carregando espaços…</p> : null}

      {slots && slotAtual ? (
        <div className="toolbar card">
          <label>
            Onde aparece
            <select
              value={slotId}
              onChange={(e) => {
                setSlot(e.target.value);
                setErro(null);
              }}
            >
              {slots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
          </label>
          <p className="muted" style={{ margin: 0, flex: '1 1 300px' }}>
            {slotAtual.descricao} Tamanho da arte: {slotAtual.largura} × {slotAtual.altura} px.
          </p>
        </div>
      ) : null}

      {erro ? (
        <p className="card error" role="alert">
          {erro}
        </p>
      ) : null}

      {slotAtual ? (
        <>
          <NovoBanner
            key={slotAtual.id}
            slot={slotAtual}
            rascunho={rascunho}
            onRascunho={setRascunho}
            onPublicado={aoSalvar.onSuccess}
          />
          <PreviaLoja
            key={`previa-${slotAtual.id}`}
            slot={slotAtual}
            artes={artes}
            segundos={segundos ?? rotacao?.segundos ?? 6}
            marca={{
              nome: settings.data?.marca?.nome ?? 'Sua loja',
              escura: settings.data?.marca?.cor_escura ?? '#1D2127',
            }}
          />
          {slotAtual.rotativo && rotacao ? (
            <TempoDaRotacao rotacao={rotacao} segundos={segundos} onMudar={setSegundos} />
          ) : null}

          <section className="card" aria-labelledby="cadastrados">
            <h2 id="cadastrados">Artes deste espaço</h2>
            {banners.isLoading ? <p className="muted">Carregando banners…</p> : null}
            {banners.data && !lista.length ? (
              <p className="muted">Nenhuma arte ainda. Escolha a primeira imagem acima.</p>
            ) : null}
            {!slotAtual.rotativo && noAr.length > 1 ? (
              <p className="muted">
                Este espaço mostra uma arte por vez: aparece só a primeira da lista que estiver no ar.
              </p>
            ) : null}
            <ul className="banner-lista">
              {lista.map((b, i) => (
                <li key={b.id} className="banner-item">
                  <img src={b.url} alt="" loading="lazy" />
                  <div className="banner-info">
                    <strong>{nomeDo(b)}</strong> <span className="badge">{situacao(b)}</span>
                    <p className="muted">
                      {[
                        b.link ? `Leva para ${b.link}` : 'Sem link',
                        slotAtual.celular
                          ? b.url_celular
                            ? 'com versão de celular'
                            : 'no celular aparece a arte larga'
                          : null,
                        b.inicia_em ? `entra em ${quando(b.inicia_em)}` : null,
                        b.termina_em ? `sai em ${quando(b.termina_em)}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="banner-acoes">
                    <label className="banner-ligado">
                      <Switch
                        checked={b.ativo}
                        disabled={alterar.isPending}
                        aria-label={`${nomeDo(b)} ligado`}
                        onCheckedChange={(ativo) => alterar.mutate({ id: b.id, ativo })}
                      />
                      Ligado
                    </label>
                    <button
                      type="button"
                      className="btn btn-icone"
                      aria-label={`Subir ${nomeDo(b)}`}
                      disabled={i === 0 || reordenar.isPending}
                      onClick={() => mover(i, -1)}
                    >
                      <ArrowUp size={16} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="btn btn-icone"
                      aria-label={`Descer ${nomeDo(b)}`}
                      disabled={i === lista.length - 1 || reordenar.isPending}
                      onClick={() => mover(i, 1)}
                    >
                      <ArrowDown size={16} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="btn"
                      aria-label={`Editar ${nomeDo(b)}`}
                      onClick={() => setEditando(b)}
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      aria-label={`Apagar ${nomeDo(b)}`}
                      disabled={apagar.isPending}
                      onClick={async () => {
                        const segue = await confirmar({
                          titulo: `Apagar "${nomeDo(b)}"?`,
                          descricao: 'A imagem também é apagada do armazenamento. Não dá para desfazer.',
                          acao: 'Apagar',
                          perigo: true,
                        });
                        if (segue) apagar.mutate(b.id);
                      }}
                    >
                      Apagar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}

      {editando ? (
        <EditarBanner
          banner={editando}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            aoSalvar.onSuccess();
          }}
        />
      ) : null}
    </div>
  );
}

function arteDoRascunho(r: Rascunho, slot: BannerSlot): ArtePrevia {
  const fonte = r.noCelular === 'outra' ? r.outra : r.arte;
  return {
    id: 'rascunho',
    titulo: r.arte.arquivo.name,
    rascunho: true,
    url: r.arte.url,
    medida: r.arte,
    corte: r.inteira ? inteira(r.arte) : cortar(r.arte, slot, r.arte.enquadre),
    celular:
      slot.celular && r.noCelular !== 'mesma' && fonte
        ? { url: fonte.url, medida: fonte, corte: cortar(fonte, slot.celular, r.enquadreCelular) }
        : null,
  };
}

function Campos({
  titulo,
  link,
  inicia,
  termina,
}: {
  titulo?: string | null;
  link?: string | null;
  inicia?: string | null;
  termina?: string | null;
}) {
  return (
    <div className="banner-campos">
      <label>
        Título
        <input name="titulo" defaultValue={titulo ?? ''} maxLength={120} aria-describedby="titulo-ajuda" />
        <small id="titulo-ajuda" className="muted">
          Descreve a arte para quem não vê a imagem.
        </small>
      </label>
      <label>
        Link
        <input
          name="link"
          defaultValue={link ?? ''}
          maxLength={500}
          placeholder="/busca?q=bateria"
          aria-describedby="link-ajuda"
        />
        <small id="link-ajuda" className="muted">
          Página da loja, começando com /, ou endereço https://. Vazio: sem clique.
        </small>
      </label>
      <label>
        Entra no ar
        <input type="datetime-local" name="inicia" defaultValue={paraCampo(inicia ?? null)} />
        <small className="muted">Vazio: entra já.</small>
      </label>
      <label>
        Sai do ar
        <input type="datetime-local" name="termina" defaultValue={paraCampo(termina ?? null)} />
        <small className="muted">Vazio: fica até desligar.</small>
      </label>
    </div>
  );
}

function lerCampos(form: HTMLFormElement) {
  const d = new FormData(form);
  const texto = (n: string) => String(d.get(n) ?? '').trim();
  return {
    titulo: texto('titulo'),
    link: texto('link'),
    inicia_em: paraIso(texto('inicia')),
    termina_em: paraIso(texto('termina')),
  };
}

function NovoBanner({
  slot,
  rascunho,
  onRascunho,
  onPublicado,
}: {
  slot: BannerSlot;
  rascunho: Rascunho | null;
  onRascunho: (r: Rascunho | null) => void;
  onPublicado: () => void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [publicado, setPublicado] = useState(false);
  /** Endereços `blob:` abertos, para soltar a memória ao sair. */
  const urls = useRef<string[]>([]);

  function limpar() {
    urls.current.forEach((u) => URL.revokeObjectURL(u));
    urls.current = [];
    onRascunho(null);
    form.current?.reset();
  }
  // Trocou de espaço ou saiu da tela: o recorte era deste espaço.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => limpar(), []);

  async function abrir(arquivo: File | undefined, usar: (i: Imagem) => void) {
    if (!arquivo) return;
    setErro(null);
    setPublicado(false);
    try {
      const lida = await lerImagem(arquivo);
      urls.current.push(lida.url);
      usar({ arquivo, ...lida, enquadre: ENQUADRE_INICIAL });
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  const publicar = useMutation({
    mutationFn: async (campos: ReturnType<typeof lerCampos>) => {
      const r = rascunho!;
      const previa = arteDoRascunho(r, slot);
      const { celular } = previa;
      const fonte = r.noCelular === 'outra' ? r.outra : r.arte;
      return createBanner({
        slot: slot.id,
        imagem: await gerarArte(r.arte.arquivo, r.arte.url, previa.corte!, slot),
        imagem_celular:
          celular?.corte && fonte && slot.celular
            ? await gerarArte(fonte.arquivo, fonte.url, celular.corte, slot.celular)
            : undefined,
        titulo: campos.titulo || undefined,
        link: campos.link || undefined,
        inicia_em: campos.inicia_em ?? undefined,
        termina_em: campos.termina_em ?? undefined,
      });
    },
    onSuccess: () => {
      limpar();
      setErro(null);
      setPublicado(true);
      onPublicado();
    },
    // O rascunho fica: erro de link ou de rede não pode custar o recorte.
    onError: (e) => setErro(apiErrorMessage(e, 'Não foi possível publicar o banner')),
  });

  const falta = rascunho?.noCelular === 'outra' && !rascunho.outra;

  return (
    <form
      ref={form}
      className="card"
      aria-labelledby="novo-titulo"
      onSubmit={(e: FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        if (rascunho && !falta) publicar.mutate(lerCampos(e.currentTarget));
      }}
    >
      <h2 id="novo-titulo">Novo banner</h2>
      <label className="banner-arquivo">
        Imagem
        <input
          type="file"
          accept={ACEITA}
          onChange={(e) =>
            void abrir(e.target.files?.[0], (arte) =>
              onRascunho({
                arte,
                inteira: false,
                noCelular: slot.celular ? 'recorte' : 'mesma',
                enquadreCelular: ENQUADRE_INICIAL,
                outra: null,
              }),
            )
          }
        />
        <small className="muted">
          JPEG, PNG ou WebP. O painel recorta e reduz o arquivo para o tamanho do espaço.
        </small>
      </label>

      {rascunho ? (
        <>
          {slot.rotativo ? null : (
            <label className="banner-inteira">
              <input
                type="checkbox"
                checked={rascunho.inteira}
                onChange={(e) => onRascunho({ ...rascunho, inteira: e.target.checked })}
              />
              Usar a imagem inteira, sem recortar
            </label>
          )}
          <Recorte
            nome={slot.celular ? 'No computador' : 'Recorte'}
            url={rascunho.arte.url}
            medida={rascunho.arte}
            alvo={slot}
            enquadre={rascunho.arte.enquadre}
            usarInteira={rascunho.inteira}
            onMudar={(enquadre) => onRascunho({ ...rascunho, arte: { ...rascunho.arte, enquadre } })}
          />

          {slot.celular ? (
            <>
              <fieldset className="banner-celular">
                <legend>No celular, mostrar</legend>
                {(
                  [
                    ['recorte', 'Um recorte desta imagem'],
                    ['outra', 'Outra imagem'],
                    ['mesma', 'A arte do computador, bem menor'],
                  ] as const
                ).map(([valor, rotulo]) => (
                  <label key={valor}>
                    <input
                      type="radio"
                      name="no-celular"
                      checked={rascunho.noCelular === valor}
                      onChange={() =>
                        onRascunho({ ...rascunho, noCelular: valor, enquadreCelular: ENQUADRE_INICIAL })
                      }
                    />
                    {rotulo}
                  </label>
                ))}
              </fieldset>
              {rascunho.noCelular === 'outra' ? (
                <label className="banner-arquivo" style={{ marginTop: 12 }}>
                  Imagem para o celular
                  <input
                    type="file"
                    accept={ACEITA}
                    onChange={(e) =>
                      void abrir(e.target.files?.[0], (outra) =>
                        onRascunho({ ...rascunho, outra, enquadreCelular: ENQUADRE_INICIAL }),
                      )
                    }
                  />
                </label>
              ) : null}
              {rascunho.noCelular === 'recorte' || (rascunho.noCelular === 'outra' && rascunho.outra) ? (
                <Recorte
                  nome="No celular"
                  url={(rascunho.noCelular === 'outra' ? rascunho.outra! : rascunho.arte).url}
                  medida={rascunho.noCelular === 'outra' ? rascunho.outra! : rascunho.arte}
                  alvo={slot.celular}
                  enquadre={rascunho.enquadreCelular}
                  onMudar={(enquadreCelular) => onRascunho({ ...rascunho, enquadreCelular })}
                />
              ) : null}
            </>
          ) : null}

          <Campos />
          <div className="banner-acoes-form">
            <button type="submit" className="btn btn-primary" disabled={publicar.isPending || falta}>
              {publicar.isPending ? 'Publicando…' : 'Publicar banner'}
            </button>
            <button type="button" className="btn" disabled={publicar.isPending} onClick={limpar}>
              Descartar
            </button>
            <span className="muted">
              {falta ? 'Falta escolher a imagem do celular.' : 'Confira na prévia antes de publicar.'}
            </span>
          </div>
        </>
      ) : null}

      {erro ? (
        <p className="error" role="alert">
          {erro}
        </p>
      ) : null}
      {publicado ? <p role="status">Banner publicado. Ele entrou no fim da lista.</p> : null}
    </form>
  );
}

function TempoDaRotacao({
  rotacao,
  segundos,
  onMudar,
}: {
  rotacao: Rotacao;
  segundos: number | null;
  onMudar: (s: number | null) => void;
}) {
  const qc = useQueryClient();
  const valor = segundos ?? rotacao.segundos;
  const salvar = useMutation({
    mutationFn: () => saveRotacao(valor),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['banner-slots'] });
      onMudar(null);
    },
  });

  return (
    <section className="card" aria-labelledby="tempo-titulo">
      <h2 id="tempo-titulo">Tempo de cada arte</h2>
      <div className="banner-rotacao">
        <label>
          {valor} segundos
          <input
            type="range"
            aria-label="Segundos que cada arte fica na tela"
            aria-valuetext={`${valor} segundos`}
            min={rotacao.minimo}
            max={rotacao.maximo}
            value={valor}
            onChange={(e) => {
              salvar.reset();
              onMudar(Number(e.target.value));
            }}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary"
          disabled={valor === rotacao.segundos || salvar.isPending}
          onClick={() => salvar.mutate()}
        >
          {salvar.isPending ? 'Salvando…' : 'Salvar tempo'}
        </button>
      </div>
      <p className="muted" role="status">
        {salvar.isSuccess
          ? 'Tempo salvo. Já vale na loja.'
          : `De ${rotacao.minimo} a ${rotacao.maximo} segundos. A prévia acima já usa o tempo escolhido. Com uma arte só, nada gira.`}
      </p>
      {salvar.isError ? (
        <p className="error" role="alert">
          {apiErrorMessage(salvar.error, 'Não foi possível salvar o tempo')}
        </p>
      ) : null}
    </section>
  );
}

function EditarBanner({
  banner,
  onFechar,
  onSalvo,
}: {
  banner: Banner;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const salvar = useMutation({
    mutationFn: (dados: ReturnType<typeof lerCampos>) => updateBanner(banner.id, dados),
    onSuccess: onSalvo,
  });
  return (
    <Dialog open onOpenChange={(aberto) => (aberto ? null : onFechar())}>
      <DialogContent>
        <DialogTitle>Editar banner</DialogTitle>
        <DialogDescription>Para trocar a imagem, publique outro banner e apague este.</DialogDescription>
        <form
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            salvar.mutate(lerCampos(e.currentTarget));
          }}
        >
          <Campos
            titulo={banner.titulo}
            link={banner.link}
            inicia={banner.inicia_em}
            termina={banner.termina_em}
          />
          {salvar.isError ? (
            <p className="error" role="alert">
              {apiErrorMessage(salvar.error, 'Não foi possível salvar o banner')}
            </p>
          ) : null}
          <div className="banner-acoes-form">
            <button type="submit" className="btn btn-primary" disabled={salvar.isPending}>
              {salvar.isPending ? 'Salvando…' : 'Salvar'}
            </button>
            <button type="button" className="btn" onClick={onFechar}>
              Cancelar
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
