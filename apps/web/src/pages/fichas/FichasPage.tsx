import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listFichas, getFicha, type FichaFiltros, type FichaFoto } from '../../lib/fichas.api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

function formatarCnpj(cnpj: string) {
  if (cnpj.length !== 14) return cnpj;
  return cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

/** Texto curto explicando de onde vêm as fichas (pedido da #60). */
function OrigemFichas() {
  return (
    <p className="muted" style={{ maxWidth: '68ch' }}>
      As fichas são o cadastro de cliente que o vendedor levanta em campo pelo aplicativo. Ficam só
      aqui, como levantamento — não viram parceiro no ERP. Enquanto ninguém enviar uma ficha pelo
      app, esta lista fica vazia.
    </p>
  );
}

/** Barra de filtros: período, código do vendedor e CNPJ. */
function FiltrosFichas({ onAplicar }: { onAplicar: (f: FichaFiltros) => void }) {
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [vendedor, setVendedor] = useState('');
  const [cnpj, setCnpj] = useState('');

  function aplicar(e: FormEvent) {
    e.preventDefault();
    onAplicar({
      de: de || undefined,
      ate: ate || undefined,
      seller_code: vendedor ? Number(vendedor) : undefined,
      cnpj: cnpj.trim() || undefined,
    });
  }

  function limpar() {
    setDe('');
    setAte('');
    setVendedor('');
    setCnpj('');
    onAplicar({});
  }

  return (
    <form className="form-card card" onSubmit={aplicar}>
      <div className="form-grid">
        <div className="campo">
          <Label htmlFor="de">De</Label>
          <Input id="de" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
        </div>
        <div className="campo">
          <Label htmlFor="ate">Até</Label>
          <Input id="ate" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
        </div>
        <div className="campo">
          <Label htmlFor="vendedor">Código do vendedor</Label>
          <Input
            id="vendedor"
            type="number"
            min={1}
            inputMode="numeric"
            value={vendedor}
            onChange={(e) => setVendedor(e.target.value)}
            placeholder="todos"
          />
        </div>
        <div className="campo">
          <Label htmlFor="cnpj">CNPJ</Label>
          <Input
            id="cnpj"
            value={cnpj}
            onChange={(e) => setCnpj(e.target.value)}
            placeholder="com ou sem máscara"
          />
        </div>
      </div>
      <div className="form-actions">
        <Button type="button" variant="outline" onClick={limpar}>
          Limpar
        </Button>
        <Button type="submit">Filtrar</Button>
      </div>
    </form>
  );
}

function LinhaDado({
  rotulo,
  valor,
  amplo,
}: {
  rotulo: string;
  valor: string;
  amplo?: boolean;
}) {
  if (!valor) return null;
  return (
    <div className={amplo ? 'ficha-dado ficha-dado--amplo' : 'ficha-dado'}>
      <dt className="muted">{rotulo}</dt>
      <dd>{valor}</dd>
    </div>
  );
}

/** Modal paisagem com o detalhe da ficha e a faixa de fotos. */
function DetalheFicha({ id, onClose }: { id: number; onClose: () => void }) {
  const [fotoAberta, setFotoAberta] = useState<FichaFoto | null>(null);
  const {
    data: ficha,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['admin-ficha', id],
    queryFn: () => getFicha(id),
  });

  return (
    <Dialog open onOpenChange={(aberto) => (aberto ? null : onClose())}>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Ficha de visita</DialogTitle>
          <DialogDescription>
            {ficha
              ? `${ficha.vendedor.nome} · ${formatarCnpj(ficha.cnpj)}`
              : error
                ? 'Ficha indisponível'
                : 'Carregando…'}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? <p className="muted">Carregando…</p> : null}
        {error ? (
          <p className="error" role="alert">
            Não foi possível carregar a ficha.
          </p>
        ) : null}

        {ficha ? (
          <>
            <dl className="ficha-dados">
              <LinhaDado
                rotulo="Vendedor"
                valor={`${ficha.vendedor.nome} (${ficha.vendedor.codvend})`}
              />
              <LinhaDado rotulo="Código do cliente" valor={ficha.codigo_cliente} />
              <LinhaDado rotulo="Cidade" valor={ficha.cidade} />
              <LinhaDado rotulo="Região" valor={ficha.regiao} />
              <LinhaDado rotulo="Telefone fixo" valor={ficha.telefone_fixo} />
              <LinhaDado rotulo="Celular" valor={ficha.celular} />
              <LinhaDado rotulo="E-mail" valor={ficha.email} />
              <LinhaDado rotulo="Responsável financeiro" valor={ficha.responsavel_financeiro} />
              <LinhaDado rotulo="Tipo de cadastro" valor={ficha.tipo_cadastro} />
              <LinhaDado rotulo="Contrato social" valor={ficha.contrato_social ? 'Sim' : 'Não'} />
              <LinhaDado rotulo="Observações" valor={ficha.observacoes} amplo />
            </dl>

            <div>
              <p className="muted">
                {ficha.fotos.length ? `Fotos (${ficha.fotos.length})` : 'Sem fotos'}
              </p>
              <div className="ficha-fotos">
                {ficha.fotos.map((f, i) => (
                  <button
                    key={f.id}
                    type="button"
                    className="ficha-foto"
                    onClick={() => setFotoAberta(f)}
                    aria-label={`Ampliar foto ${i + 1} de ${ficha.fotos.length}`}
                  >
                    <img src={f.url} alt={`Foto ${f.id} da ficha`} loading="lazy" />
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </DialogContent>

      {/* Segundo diálogo: a foto ampliada. */}
      <Dialog open={!!fotoAberta} onOpenChange={(aberto) => (aberto ? null : setFotoAberta(null))}>
        <DialogContent className="sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle>Foto da ficha</DialogTitle>
            <DialogDescription>Clique fora ou em Fechar para voltar ao detalhe.</DialogDescription>
          </DialogHeader>
          {fotoAberta ? (
            <img
              className="ficha-foto-ampliada"
              src={fotoAberta.url}
              alt={`Foto ${fotoAberta.id} ampliada`}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

export default function FichasPage() {
  const [filtros, setFiltros] = useState<FichaFiltros>({});
  const [selecionada, setSelecionada] = useState<number | null>(null);

  const {
    data: fichas = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ['admin-fichas', filtros],
    queryFn: () => listFichas({ ...filtros, limit: 50 }),
  });

  return (
    <div className="page">
      <header className="page-header">
        <h1>Fichas de visita</h1>
        <OrigemFichas />
      </header>

      <FiltrosFichas onAplicar={setFiltros} />

      {isLoading ? <p className="muted">Carregando…</p> : null}
      {error ? (
        <p className="error" role="alert">
          Não foi possível carregar fichas.
        </p>
      ) : null}
      {!isLoading && !error && fichas.length === 0 ? (
        <p className="muted">Nenhuma ficha para os filtros atuais.</p>
      ) : null}

      {fichas.length ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Data</th>
                <th>Vendedor</th>
                <th>CNPJ</th>
                <th>Cidade</th>
                <th>Região</th>
                <th>Fotos</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {fichas.map((f) => (
                <tr key={f.id}>
                  <td>{f.id}</td>
                  <td>{new Date(f.created_at).toLocaleString('pt-BR')}</td>
                  <td>
                    {f.vendedor.nome} ({f.vendedor.codvend})
                  </td>
                  <td>{formatarCnpj(f.cnpj)}</td>
                  <td>{f.cidade}</td>
                  <td>{f.regiao}</td>
                  <td>
                    <Badge
                      variant={f.fotos_count ? 'secondary' : 'outline'}
                      aria-label={`${f.fotos_count} fotos`}
                    >
                      {f.fotos_count}
                    </Badge>
                  </td>
                  <td>
                    <Button variant="outline" onClick={() => setSelecionada(f.id)}>
                      Ver ficha
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {selecionada != null ? (
        <DetalheFicha id={selecionada} onClose={() => setSelecionada(null)} />
      ) : null}
    </div>
  );
}
