'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { apiClient } from '@/lib/api/client';
import type { CidadesUf, EnderecoCep, EnderecoEntrega } from '@/lib/api/types';
import { deApi } from '@/app/entrar/_entrar/erros';
import { mascaraCep, soDigitos } from '@/app/entrar/_entrar/mascaras';
import { botaoPrimario, botaoSecundario, campo } from '@/app/(loja)/vendedor/_vendedor/ui';
import { cn } from '@/lib/cn';

/**
 * Onde o pedido vai ser entregue, como endereço salvo de app de entrega: o
 * parceiro tem o endereço do cadastro, mas pode receber em outro salvo,
 * até em outra cidade — sempre na UF dele (regra fiscal), por isso a lista
 * de cidades vem só da UF do parceiro. A transportadora depende da cidade,
 * então quem usa este bloco libera a escolha dela só com endereço definido.
 */
export function EnderecoEntregaPicker({
  codparc,
  valor,
  onChange,
  carregando = false,
}: {
  codparc: number | null;
  /** Nulo = cidade escolhida ainda sem endereço. */
  valor: EnderecoEntrega | null;
  onChange: (endereco: EnderecoEntrega | null) => void;
  carregando?: boolean;
}) {
  const [enderecos, setEnderecos] = useState<EnderecoEntrega[] | null>(null);
  const [cidades, setCidades] = useState<CidadesUf | null>(null);
  const [codcid, setCodcid] = useState<number | null>(valor?.codcid ?? null);
  const [erro, setErro] = useState<string | null>(null);
  const [cadastrando, setCadastrando] = useState(false);
  // A carga é assíncrona: o pai pode ter zerado a escolha (troca de cliente)
  // depois do efeito começar, então a decisão usa o valor mais novo.
  const valorRef = useRef(valor);
  valorRef.current = valor;

  useEffect(() => {
    setEnderecos(null);
    setCidades(null);
    setCadastrando(false);
    setErro(null);
    if (!codparc) return;
    let ativo = true;
    Promise.all([
      apiClient<EnderecoEntrega[]>(`/customers/${codparc}/enderecos`),
      apiClient<CidadesUf>(`/customers/${codparc}/cidades`),
    ])
      .then(([lista, cid]) => {
        if (!ativo) return;
        setEnderecos(lista);
        setCidades(cid);
        // Se o pai já tem escolha, mantém; senão, o padrão é
        // o do cadastro — o mesmo pedido de antes, sem mexer em nada.
        const atual = valorRef.current;
        if (atual) {
          setCodcid(atual.codcid);
        } else {
          const oficial = lista[0] ?? null;
          setCodcid(oficial?.codcid ?? null);
          onChange(oficial);
        }
      })
      .catch((err) => {
        if (ativo) setErro(deApi(err).message || 'Não foi possível carregar os endereços.');
      });
    return () => {
      ativo = false;
    };
    // `onChange` fica fora: só a troca de cliente recarrega.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codparc]);

  if (!codparc) {
    return <p className="text-[13px] text-muted">Escolha o cliente para definir a entrega.</p>;
  }
  if (erro) return <p className="text-[13px] text-danger">{erro}</p>;
  if (!enderecos || !cidades) {
    return <p className="text-[13px] text-muted">Carregando endereços…</p>;
  }

  const daCidade = enderecos.filter((e) => e.codcid === codcid);
  // Cidade sem endereço: só segue cadastrando um.
  const formAberto = cadastrando || daCidade.length === 0;

  function trocarCidade(novo: number | null) {
    setCodcid(novo);
    setCadastrando(false);
    onChange(null);
  }

  return (
    <div className="grid gap-3">
      <div>
        <label htmlFor="cidade-entrega" className="mb-1.5 block text-[12.5px] font-bold text-ink-2">
          Cidade de entrega ({cidades.uf})
        </label>
        <select
          id="cidade-entrega"
          value={codcid ?? ''}
          onChange={(e) => trocarCidade(e.target.value ? Number(e.target.value) : null)}
          className={campo}
        >
          {codcid == null ? <option value="">Escolha a cidade</option> : null}
          {cidades.cidades.map((c) => (
            <option key={c.codcid} value={c.codcid}>
              {c.nome}
            </option>
          ))}
        </select>
      </div>

      {daCidade.length > 0 ? (
        <ul className="grid gap-2">
          {daCidade.map((e) => {
            const ativo = valor != null && valor.codcontato === e.codcontato;
            return (
              <li key={e.codcontato ?? 'cadastro'}>
                <button
                  type="button"
                  onClick={() => onChange(e)}
                  className={cn(
                    'w-full rounded-control-lg border px-4 py-3 text-left transition',
                    ativo ? 'border-accent bg-accent-soft' : 'border-line bg-warm-4 hover:border-line-strong',
                  )}
                >
                  <span className="block text-[13.5px] font-bold text-ink">
                    {e.descricao ?? 'Endereço salvo'}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] text-muted">{linhaEndereco(e)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : codcid != null ? (
        <p className="rounded-control bg-danger-soft px-3 py-2 text-[12.5px] font-semibold text-danger">
          Nenhum endereço nesta cidade. Cadastre um para continuar.
        </p>
      ) : null}

      {codcid != null && formAberto ? (
        <FormEndereco
          codparc={codparc}
          codcid={codcid}
          carregando={carregando}
          podeFechar={daCidade.length > 0}
          onFechar={() => setCadastrando(false)}
          onCriado={(novo) => {
            setEnderecos((lista) => [...(lista ?? []), novo]);
            setCodcid(novo.codcid);
            setCadastrando(false);
            onChange(novo);
          }}
        />
      ) : codcid != null ? (
        <button
          type="button"
          onClick={() => setCadastrando(true)}
          className="justify-self-start text-[13px] font-semibold text-accent hover:underline"
        >
          Cadastrar endereço
        </button>
      ) : null}
    </div>
  );
}

function linhaEndereco(e: EnderecoEntrega): string {
  const rua = [e.logradouro, e.numero].filter(Boolean).join(', ');
  const cidade = [e.cidade, e.uf].filter(Boolean).join('/');
  return [rua, e.complemento, e.bairro, cidade, e.cep ? `CEP ${mascaraCep(e.cep)}` : null]
    .filter(Boolean)
    .join(' · ');
}

/** Rua, bairro e cidade saem do CEP; aqui só o que o CEP não diz. */
function FormEndereco({
  codparc,
  codcid,
  carregando = false,
  podeFechar,
  onFechar,
  onCriado,
}: {
  codparc: number;
  codcid: number;
  carregando?: boolean;
  podeFechar: boolean;
  onFechar: () => void;
  onCriado: (novo: EnderecoEntrega) => void;
}) {
  const [cep, setCep] = useState('');
  const [achado, setAchado] = useState<EnderecoCep | null>(null);
  const [buscandoCep, setBuscandoCep] = useState(false);
  const [numero, setNumero] = useState('');
  const [complemento, setComplemento] = useState('');
  const [quadra, setQuadra] = useState('');
  const [lote, setLote] = useState('');
  const [descricao, setDescricao] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function buscarCep(valor: string) {
    const d = soDigitos(valor);
    setAchado(null);
    setErro(null);
    if (d.length !== 8) return;
    setBuscandoCep(true);
    try {
      setAchado(await apiClient<EnderecoCep>(`/customers/cep/${d}`));
    } catch (err) {
      setErro(deApi(err).message || 'CEP não encontrado.');
    } finally {
      setBuscandoCep(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (carregando || enviando) return;
    setErro(null);
    if (soDigitos(cep).length !== 8) return setErro('Informe o CEP com 8 dígitos.');
    if (!numero.trim()) return setErro('Informe o número (ou S/N).');
    setEnviando(true);
    try {
      const novo = await apiClient<EnderecoEntrega>(`/customers/${codparc}/enderecos`, {
        method: 'POST',
        body: {
          cep: soDigitos(cep),
          numero: numero.trim(),
          complemento: complemento.trim() || undefined,
          quadra: quadra.trim() || undefined,
          lote: lote.trim() || undefined,
          descricao: descricao.trim() || undefined,
          codcid,
        },
      });
      onCriado(novo);
    } catch (err) {
      // 412 vem com mapa por campo; 400 (outra UF, CEP de outra cidade) com
      // a mensagem pronta da API.
      const { message, fields } = deApi(err);
      setErro(Object.values(fields ?? {}).flat()[0] ?? message);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-2.5 rounded-control-lg border border-line p-3">
      <p className="text-[13px] font-bold text-ink">Novo endereço de entrega</p>
      <div className="grid grid-cols-[1fr_96px] gap-2">
        <input
          value={cep}
          onChange={(e) => {
            const v = mascaraCep(e.target.value);
            setCep(v);
            void buscarCep(v);
          }}
          inputMode="numeric"
          placeholder="CEP"
          aria-label="CEP"
          className={campo}
        />
        <input
          value={numero}
          onChange={(e) => setNumero(e.target.value)}
          maxLength={6}
          placeholder="Número"
          aria-label="Número"
          className={campo}
        />
      </div>
      {buscandoCep ? <p className="text-[12px] text-muted">Buscando CEP…</p> : null}
      {achado ? (
        <p className="text-[12.5px] text-ink-2">
          {[achado.logradouro, achado.bairro, [achado.cidade, achado.uf].filter(Boolean).join('/')]
            .filter(Boolean)
            .join(' · ')}
        </p>
      ) : null}
      {/* O ERP não tem quadra e lote: vão na frente do complemento ("QD 20
          LT 05 …"), que no contato tem 30 posições ao todo. */}
      <div className="grid grid-cols-[80px_80px_1fr] gap-2">
        <input
          value={quadra}
          onChange={(e) => setQuadra(e.target.value)}
          maxLength={6}
          placeholder="Quadra"
          aria-label="Quadra"
          className={campo}
        />
        <input
          value={lote}
          onChange={(e) => setLote(e.target.value)}
          maxLength={6}
          placeholder="Lote"
          aria-label="Lote"
          className={campo}
        />
        <input
          value={complemento}
          onChange={(e) => setComplemento(e.target.value)}
          maxLength={30}
          placeholder="Complemento (opcional)"
          aria-label="Complemento"
          className={campo}
        />
      </div>
      <input
        value={descricao}
        onChange={(e) => setDescricao(e.target.value)}
        maxLength={40}
        placeholder="Nome do endereço, ex.: Filial centro (opcional)"
        aria-label="Nome do endereço"
        className={campo}
      />
      {erro ? (
        <p className="rounded-control bg-danger-soft px-3 py-2 text-[12.5px] font-semibold text-danger">{erro}</p>
      ) : null}
      <div className="flex gap-2">
        <button type="submit" disabled={carregando || enviando} className={botaoPrimario}>
          {enviando ? 'Salvando…' : 'Salvar endereço'}
        </button>
        {podeFechar ? (
          <button type="button" onClick={onFechar} className={botaoSecundario}>
            Cancelar
          </button>
        ) : null}
      </div>
    </form>
  );
}
