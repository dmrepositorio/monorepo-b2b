import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Switch } from '@/components/ui/switch';
import { confirmar } from '@/lib/dialogos';
import { apiErrorMessage, getLicenca, saveLicenca, type RecursoLicenca } from '../../lib/api';

/** O que só faz sentido com o cliente comprando sozinho. */
const DO_CLIENTE = ['acesso_cliente', 'catalogo_publico', 'pagamento_online'];

const PACOTES = [
  {
    id: 'completo',
    nome: 'B2B completo',
    texto: 'O cliente entra na loja e compra sozinho. O vendedor atende a carteira dele.',
  },
  {
    id: 'portal',
    nome: 'Só portal do vendedor',
    texto:
      'Só o vendedor entra. O cliente não faz login nem cadastro, e saem o catálogo público e o pagamento online.',
  },
] as const;

const GRUPOS: [titulo: string, chaves: string[]][] = [
  ['Quem entra', ['acesso_vendedor', 'acesso_cliente']],
  ['Loja', ['catalogo_publico', 'pagamento_online', 'personalizacao', 'busca_veiculo', 'fotos_sync', 'frete_conectores']],
  ['Equipe de vendas', ['metas', 'forca_campo', 'agente_orcamento']],
];

/** O que a empresa contratou. Só o administrador (o fornecedor) abre. */
export default function LicencaPage() {
  const qc = useQueryClient();
  const licenca = useQuery({ queryKey: ['licenca'], queryFn: getLicenca });
  /** Nulo = nada mudou: vale o que está gravado. */
  const [rascunho, setRascunho] = useState<string[] | null>(null);
  const [salvo, setSalvo] = useState(false);

  const recursos = licenca.data?.recursos ?? [];
  const gravados = recursos.filter((r) => !r.ligado).map((r) => r.chave);
  const desligados = rascunho ?? gravados;
  const ligado = (chave: string) => !desligados.includes(chave);
  const mudancas = recursos.filter((r) => r.ligado !== ligado(r.chave));

  const salvar = useMutation({
    mutationFn: () => saveLicenca(desligados),
    onSuccess: (d) => {
      qc.setQueryData(['licenca'], d);
      qc.invalidateQueries({ queryKey: ['settings'] }); // o menu esconde o que saiu
      setRascunho(null);
      setSalvo(true);
    },
  });

  function mudar(proximos: string[]) {
    setSalvo(false);
    salvar.reset();
    setRascunho([...new Set(proximos)]);
  }

  function alternar(chave: string, liga: boolean) {
    if (liga) return mudar(desligados.filter((d) => d !== chave));
    // Só o cliente paga pela loja: sem ele, o pagamento online não tem uso.
    mudar([...desligados, chave, ...(chave === 'acesso_cliente' ? ['pagamento_online'] : [])]);
  }

  const pacote = !ligado('acesso_vendedor') ? null : ligado('acesso_cliente') ? 'completo' : 'portal';

  function escolher(id: 'completo' | 'portal') {
    const resto = desligados.filter((d) => d !== 'acesso_vendedor' && !DO_CLIENTE.includes(d));
    mudar(id === 'portal' ? [...resto, ...DO_CLIENTE] : resto);
  }

  async function confirmarESalvar() {
    const perdem = [
      ['acesso_cliente', 'conta de cliente', 'contas de cliente'],
      ['acesso_vendedor', 'conta de vendedor', 'contas de vendedor'],
    ].flatMap(([chave, um, varios]) => {
      const n = licenca.data?.contas?.[chave] ?? 0;
      return n && mudancas.some((m) => m.chave === chave && m.ligado) ? [`${n} ${n === 1 ? um : varios}`] : [];
    });
    if (perdem.length) {
      const segue = await confirmar({
        titulo: 'Cortar o acesso destas contas?',
        descricao: `Ao salvar, ${perdem.join(' e ')} deixam de entrar. Nada é apagado: ligando de novo, o acesso volta.`,
        acao: 'Salvar e cortar o acesso',
        perigo: true,
      });
      if (!segue) return;
    }
    salvar.mutate();
  }

  const conhecidos = GRUPOS.flatMap(([, chaves]) => chaves);
  const grupos: [string, RecursoLicenca[]][] = [
    ...GRUPOS.map(([titulo, chaves]): [string, RecursoLicenca[]] => [
      titulo,
      chaves.flatMap((c) => recursos.find((r) => r.chave === c) ?? []),
    ]),
    ['Outros', recursos.filter((r) => !conhecidos.includes(r.chave))],
  ];

  return (
    <div className="page licenca">
      <header className="page-header">
        <h1>Licenciamento</h1>
        <p className="muted">
          O que esta empresa contratou. Ao salvar, vale na hora na loja, no painel e no aplicativo.
        </p>
      </header>

      {licenca.isLoading ? <p className="muted">Carregando…</p> : null}
      {licenca.isError ? (
        <p className="card error" role="alert">
          {apiErrorMessage(licenca.error, 'Não foi possível ler a licença')}{' '}
          <button type="button" className="btn" onClick={() => void licenca.refetch()}>
            Tentar de novo
          </button>
        </p>
      ) : null}

      {licenca.data ? (
        <>
          <fieldset className="licenca-pacotes" disabled={salvar.isPending}>
            <legend>Pacote</legend>
            {PACOTES.map((p) => (
              <label key={p.id} className="licenca-pacote">
                <input type="radio" name="pacote" checked={pacote === p.id} onChange={() => escolher(p.id)} />
                <span>
                  <strong>{p.nome}</strong>
                  <span className="muted">{p.texto}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <section className="card" aria-label="Recursos">
            {grupos
              .filter(([, itens]) => itens.length)
              .map(([titulo, itens]) => (
                <div key={titulo} className="licenca-grupo">
                  <h2>{titulo}</h2>
                  <ul>
                    {itens.map((r) => {
                      const preso = r.chave === 'pagamento_online' && !ligado('acesso_cliente');
                      return (
                        <li key={r.chave}>
                          <div>
                            <label htmlFor={`recurso-${r.chave}`}>{r.nome}</label>
                            <p id={`recurso-${r.chave}-ajuda`} className="muted">
                              {r.descricao}
                              {preso ? ' Precisa do acesso do cliente.' : ''}
                            </p>
                          </div>
                          <Switch
                            id={`recurso-${r.chave}`}
                            aria-describedby={`recurso-${r.chave}-ajuda`}
                            checked={ligado(r.chave)}
                            disabled={preso || salvar.isPending}
                            onCheckedChange={(v) => alternar(r.chave, v)}
                          />
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
          </section>

          {salvar.isError ? (
            <p className="error" role="alert">
              {apiErrorMessage(salvar.error, 'Não foi possível salvar a licença')}
            </p>
          ) : null}

          <div className="licenca-acoes">
            <p className="muted" role="status">
              {mudancas.length
                ? `Ainda não salvo: ${mudancas.map((m) => `${m.ligado ? 'desligar' : 'ligar'} ${m.nome}`).join(', ')}.`
                : salvo
                  ? 'Licença salva.'
                  : 'Nenhuma mudança.'}
            </p>
            <button
              type="button"
              className="btn"
              disabled={!mudancas.length || salvar.isPending}
              onClick={() => setRascunho(null)}
            >
              Descartar
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!mudancas.length || salvar.isPending}
              onClick={() => void confirmarESalvar()}
            >
              {salvar.isPending ? 'Salvando…' : 'Salvar licença'}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
