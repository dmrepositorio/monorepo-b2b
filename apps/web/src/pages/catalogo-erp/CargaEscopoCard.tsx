import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage, getEspelhoProdutos, sincronizarEspelho } from '../../lib/api';
import { getGruposLiberados } from '../../lib/catalogo-erp-api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/select';

const inteiro = (n: number) => n.toLocaleString('pt-BR');

/**
 * Carga avulsa de um grupo ou produto: relê do ERP só o escopo escolhido, sem
 * mexer no resto do catálogo. O grupo é escolhido pelo nome, entre os liberados.
 */
export default function CargaEscopoCard() {
  const qc = useQueryClient();
  const espelho = useQuery({
    queryKey: ['espelho-produtos'],
    queryFn: getEspelhoProdutos,
    refetchInterval: (q) => (q.state.data?.ultima?.rodando ? 3000 : false),
  });
  const grupos = useQuery({ queryKey: ['grupos-liberados'], queryFn: getGruposLiberados });

  const [tipo, setTipo] = useState<'grupo' | 'produto'>('grupo');
  const [grupo, setGrupo] = useState('');
  const [codprod, setCodprod] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useMutation({
    mutationFn: sincronizarEspelho,
    onMutate: () => setErro(null),
    onSuccess: (d) => {
      qc.setQueryData(['espelho-produtos'], d);
      setTimeout(() => qc.invalidateQueries({ queryKey: ['espelho-produtos'] }), 800);
    },
    onError: (e: unknown) => setErro(apiErrorMessage(e, 'Não foi possível iniciar a carga')),
  });

  const d = espelho.data;
  const rodando = !!d?.ultima?.rodando;
  const bloqueado = !d?.configurado || carregar.isPending || rodando;
  const opcoes = (grupos.data?.grupos ?? []).filter((g) => g.existe);

  function disparar() {
    if (tipo === 'grupo') {
      if (!grupo) {
        setErro('Escolha um grupo.');
        return;
      }
      carregar.mutate({ codgrupoprod: Number(grupo) });
      return;
    }
    const cod = Number(codprod.trim());
    if (!Number.isInteger(cod) || cod < 1) {
      setErro('Informe um código de produto válido.');
      return;
    }
    carregar.mutate({ codprod: cod });
  }

  return (
    <section className="card mt-4">
      <h2 className="mt-0">Carga por grupo ou produto</h2>
      <p className="muted">
        Relê do ERP só o escopo escolhido, sem alterar nem remover os demais produtos.
      </p>
      {grupos.error ? (
        <p className="error" role="alert">
          Não foi possível carregar os grupos: {apiErrorMessage(grupos.error, 'erro inesperado')}
        </p>
      ) : null}
      <div className="flex flex-col gap-2">
        <label className="inline-check">
          <input
            type="radio"
            name="escopo"
            checked={tipo === 'grupo'}
            onChange={() => {
              setTipo('grupo');
              setErro(null);
            }}
          />
          Por grupo
        </label>
        <label className="inline-check">
          <input
            type="radio"
            name="escopo"
            checked={tipo === 'produto'}
            onChange={() => {
              setTipo('produto');
              setErro(null);
            }}
          />
          Por produto
        </label>
      </div>
      {tipo === 'grupo' ? (
        <div className="form-grid mt-2">
          <div className="grid gap-1.5">
            <Label htmlFor="escopo-grupo">Grupo</Label>
            <NativeSelect
              id="escopo-grupo"
              value={grupo}
              onChange={(e) => {
                setGrupo(e.target.value);
                setErro(null);
              }}
            >
              <option value="">Escolha um grupo…</option>
              {opcoes.map((g) => (
                <option key={g.codigo} value={g.codigo}>
                  {g.nome ?? `Grupo ${g.codigo}`}
                </option>
              ))}
            </NativeSelect>
            {!opcoes.length ? (
              <small className="muted">Nenhum grupo liberado; use a carga por produto.</small>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="form-grid mt-2">
          <div className="grid gap-1.5">
            <Label htmlFor="escopo-codprod">Código do produto</Label>
            <Input
              id="escopo-codprod"
              value={codprod}
              inputMode="numeric"
              onChange={(e) => {
                setCodprod(e.target.value);
                setErro(null);
              }}
              placeholder="Ex.: 1234"
            />
          </div>
        </div>
      )}
      {erro ? (
        <p className="error" role="alert">
          {erro}
        </p>
      ) : null}
      {rodando && d?.ultima ? (
        <p className="muted">Carregando… ({inteiro(d.ultima.lidos)} lidos)</p>
      ) : null}
      <div className="form-actions justify-start">
        <Button type="button" disabled={bloqueado} onClick={disparar}>
          {carregar.isPending || rodando ? 'Carregando…' : 'Carregar escopo'}
        </Button>
      </div>
    </section>
  );
}
