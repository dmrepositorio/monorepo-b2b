import { useRef } from 'react';
import {
  cortar,
  foraDoCorte,
  inteira,
  nitidez,
  ZOOM_MAXIMO,
  type Enquadre,
  type Medida,
} from '../../lib/recorte';
import { Arte } from './PreviaLoja';

const limitar = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));

/**
 * Escolhe o pedaço da imagem que vai para o ar. Dá para arrastar a imagem; os
 * controles embaixo fazem o mesmo pelo teclado.
 */
export function Recorte({
  nome,
  url,
  medida,
  alvo,
  enquadre,
  usarInteira = false,
  onMudar,
}: {
  nome: string;
  url: string;
  medida: Medida;
  alvo: Medida;
  enquadre: Enquadre;
  usarInteira?: boolean;
  onMudar: (e: Enquadre) => void;
}) {
  const arrasto = useRef<{ x: number; y: number; de: Enquadre } | null>(null);
  const corte = usarInteira ? inteira(medida) : cortar(medida, alvo, enquadre);
  const nivel = nitidez(corte, alvo);
  const fora = foraDoCorte(corte, medida);
  // Sem folga naquele sentido, mover não muda nada: o controle fica desligado.
  const folgaX = medida.largura - corte.sw > 1;
  const folgaY = medida.altura - corte.sh > 1;

  return (
    <div className="recorte" role="group" aria-label={nome}>
      <p className="recorte-nome">
        <strong>{nome}</strong> <span className="muted">{alvo.largura} × {alvo.altura} px</span>
      </p>
      <div
        className="recorte-quadro"
        data-move={!usarInteira && (folgaX || folgaY)}
        style={{ maxWidth: `min(100%, ${Math.round((320 * corte.sw) / corte.sh)}px)` }}
        onPointerDown={(e) => {
          if (usarInteira) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          arrasto.current = { x: e.clientX, y: e.clientY, de: enquadre };
        }}
        onPointerMove={(e) => {
          const a = arrasto.current;
          if (!a) return;
          const escala = corte.sw / e.currentTarget.clientWidth;
          onMudar({
            ...enquadre,
            x: folgaX ? limitar(a.de.x - ((e.clientX - a.x) * escala) / (medida.largura - corte.sw)) : a.de.x,
            y: folgaY ? limitar(a.de.y - ((e.clientY - a.y) * escala) / (medida.altura - corte.sh)) : a.de.y,
          });
        }}
        onPointerUp={() => (arrasto.current = null)}
        onPointerCancel={() => (arrasto.current = null)}
      >
        <Arte url={url} medida={medida} corte={corte} />
      </div>

      {usarInteira ? null : (
        <div className="recorte-controles">
          <label>
            Aproximar
            <input
              type="range"
              min={1}
              max={ZOOM_MAXIMO}
              step={0.05}
              value={enquadre.zoom}
              aria-valuetext={`${Math.round(enquadre.zoom * 100)}%`}
              onChange={(e) => onMudar({ ...enquadre, zoom: Number(e.target.value) })}
            />
          </label>
          {(
            [
              ['x', 'Esquerda ou direita', folgaX],
              ['y', 'Cima ou baixo', folgaY],
            ] as const
          ).map(([eixo, rotulo, folga]) => (
            <label key={eixo}>
              {rotulo}
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                disabled={!folga}
                value={enquadre[eixo]}
                aria-valuetext={`${Math.round(enquadre[eixo] * 100)}%`}
                onChange={(e) => onMudar({ ...enquadre, [eixo]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
      )}

      <p className={`recorte-aviso ${nivel}`} role="status">
        {nivel === 'boa'
          ? 'Tamanho bom para este espaço.'
          : `${nivel === 'media' ? 'Pode perder nitidez em tela grande' : 'Imagem pequena: vai aparecer borrada'}. O pedaço escolhido tem ${Math.round(corte.sw)} px de largura e o espaço pede ${alvo.largura}. Só uma imagem maior resolve.`}
        {fora > 0 ? ` ${fora}% da imagem fica de fora.` : ''}
      </p>
    </div>
  );
}
