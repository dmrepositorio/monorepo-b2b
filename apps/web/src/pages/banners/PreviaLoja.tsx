import { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { BannerSlot } from '../../lib/api';
import type { Corte, Medida } from '../../lib/recorte';

/** Uma arte na prévia: a publicada (inteira) ou a que está sendo montada. */
export type ArtePrevia = {
  id: string;
  titulo: string;
  url: string;
  medida: Medida;
  /** Só no rascunho: o pedaço da imagem que vai para o ar. */
  corte?: Corte;
  /** Recorte de celular; sem ele, o celular mostra a arte de cima inteira. */
  celular?: { url: string; medida: Medida; corte?: Corte } | null;
  rascunho?: boolean;
};

/** Mostra a imagem ou só o pedaço dela, sem gerar arquivo. */
export function Arte({ url, medida, corte, alt = '' }: { url: string; medida: Medida; corte?: Corte; alt?: string }) {
  if (!corte) return <img src={url} alt={alt} className="previa-arte" />;
  return (
    <span className="previa-arte previa-corte" style={{ aspectRatio: `${corte.sw} / ${corte.sh}` }}>
      <img
        src={url}
        alt={alt}
        draggable={false}
        style={{
          width: `${(medida.largura / corte.sw) * 100}%`,
          left: `${(-corte.sx / corte.sw) * 100}%`,
          top: `${(-corte.sy / corte.sh) * 100}%`,
        }}
      />
    </span>
  );
}

/**
 * A loja em miniatura, com as artes que estão no ar e a que está sendo
 * montada. Segue as regras da loja (`carrossel-banners.tsx`, `banner-faixa.tsx`
 * e `PopupLojaCliente.tsx`): arte inteira, na largura da tela, e o recorte de
 * celular só no telefone. Mudou lá, mude aqui.
 */
export function PreviaLoja({
  slot,
  artes,
  segundos,
  marca,
}: {
  slot: BannerSlot;
  artes: ArtePrevia[];
  segundos: number;
  marca: { nome: string; escura: string };
}) {
  const soApp = slot.id === 'popup_app';
  const [aparelho, setAparelho] = useState<'computador' | 'celular'>('computador');
  const celular = soApp || aparelho === 'celular';
  const [atual, setAtual] = useState(0);
  const [parado, setParado] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  );

  // Espaço que não gira mostra uma arte só: a do rascunho, para conferir.
  const nova = artes.find((a) => a.rascunho);
  const mostradas = slot.rotativo ? artes : nova ? [nova] : artes.slice(0, 1);
  const indice = Math.min(atual, Math.max(mostradas.length - 1, 0));
  const arte = mostradas[indice];
  const varias = mostradas.length > 1;
  const rascunho = mostradas.findIndex((a) => a.rascunho);

  useEffect(() => {
    if (rascunho >= 0) setAtual(rascunho);
  }, [rascunho]);

  useEffect(() => {
    if (!varias || parado) return;
    const t = setTimeout(() => setAtual((indice + 1) % mostradas.length), segundos * 1000);
    return () => clearTimeout(t);
  }, [varias, parado, indice, mostradas.length, segundos]);

  const desenho = arte ? (
    <Arte {...(celular && arte.celular ? arte.celular : arte)} alt={arte.titulo} />
  ) : null;
  const popup = slot.id === 'popup' || soApp;
  const blocos = (n: number) => (
    <div className="previa-produtos" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  );

  return (
    <section className="card previa" aria-labelledby="previa-titulo">
      <div className="previa-topo">
        <div>
          <h2 id="previa-titulo">Prévia da loja</h2>
          <p className="muted">
            {!arte
              ? slot.id === 'home_principal'
                ? 'Sem arte no ar, a loja mostra os textos da marca neste lugar.'
                : 'Sem arte no ar, este espaço não aparece.'
              : `${arte.rascunho ? 'Arte nova, ainda não publicada' : 'No ar agora'}: ${arte.titulo}${varias ? ` (${indice + 1} de ${mostradas.length})` : ''}`}
          </p>
        </div>
        {soApp ? null : (
          <fieldset className="previa-aparelho">
            <legend className="sr-only">Aparelho da prévia</legend>
            {(['computador', 'celular'] as const).map((a) => (
              <label key={a}>
                <input type="radio" name="aparelho" checked={aparelho === a} onChange={() => setAparelho(a)} />
                {a === 'computador' ? 'Computador' : 'Celular'}
              </label>
            ))}
          </fieldset>
        )}
      </div>

      <div className={celular ? 'previa-tela previa-celular' : 'previa-tela'} style={{ ['--previa-escura' as string]: marca.escura }}>
        <div className="previa-cabecalho" aria-hidden>
          <strong>{marca.nome}</strong>
          <span />
        </div>
        {slot.id === 'home_principal' ? (
          <>
            {desenho ?? <div className="previa-textos">Chamada em texto da marca</div>}
            {varias ? (
              <div className="previa-pontos" aria-hidden>
                {mostradas.map((a, i) => (
                  <span key={a.id} data-atual={i === indice} />
                ))}
              </div>
            ) : null}
            <div className="previa-busca" aria-hidden>
              <span />
            </div>
            {blocos(celular ? 2 : 3)}
          </>
        ) : (
          <>
            <div className="previa-busca" aria-hidden>
              <span />
            </div>
            {blocos(celular ? 2 : 3)}
            {popup ? null : desenho}
            {blocos(celular ? 2 : 3)}
          </>
        )}
        {popup && desenho ? <div className="previa-popup">{desenho}</div> : null}
      </div>

      {varias ? (
        <div className="previa-controles">
          {mostradas.map((a, i) => (
            <button
              key={a.id}
              type="button"
              className="btn"
              aria-current={i === indice}
              aria-label={`Ver ${a.titulo} na prévia`}
              onClick={() => setAtual(i)}
            >
              {i + 1}
            </button>
          ))}
          <button type="button" className="btn" onClick={() => setParado((v) => !v)}>
            {parado ? <Play size={14} aria-hidden /> : <Pause size={14} aria-hidden />}
            {parado ? 'Girar a prévia' : 'Parar a prévia'}
          </button>
        </div>
      ) : null}
    </section>
  );
}
