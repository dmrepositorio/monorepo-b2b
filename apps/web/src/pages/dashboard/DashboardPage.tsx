import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { MENU_PAINEL, podeVer, recursoLigado } from '@/lib/menu';
import { moeda } from '@/lib/moeda';
import {
  erroPeriodo,
  hojeIso,
  periodoDe,
  PERIODOS,
  textoPeriodo,
  type OpcaoPeriodo,
} from '@/lib/periodos';
import {
  apiErrorMessage,
  getInicioGeral,
  getInicioProdutos,
  getInicioVendas,
  getSettings,
} from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';
import { Avisos } from './Avisos';
import { Ranking } from './Ranking';

const inteiro = (n: number) => n.toLocaleString('pt-BR');
const notas = (n: number) => `${inteiro(n)} ${n === 1 ? 'nota' : 'notas'}`;
const unidades = (n: number) => `${inteiro(n)} ${n === 1 ? 'unidade' : 'unidades'}`;
/** O servidor guarda a leitura pelo mesmo tempo. */
const CINCO_MIN = 5 * 60_000;

/** Início: indicadores da empresa para quem pode ver; para os demais, os atalhos. */
export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  return (
    <div className="page">
      <header className="page-header">
        <h1>Início</h1>
        <p className="muted">Olá, {user?.nome}</p>
      </header>
      {podeVer(user, 'admin.indicadores.ver') ? <Indicadores /> : <Atalhos />}
    </div>
  );
}

function Atalhos() {
  const user = useAuthStore((s) => s.user);
  const settings = useQuery({ queryKey: ['settings'], queryFn: getSettings });
  const telas = MENU_PAINEL.filter(
    (l) => !l.end && podeVer(user, l.permissao) && recursoLigado(settings.data?.recursos, l.recurso),
  );
  return (
    <section className="card">
      <h2>Suas telas</h2>
      {telas.length ? (
        <ul className="link-list">
          {telas.map((t) => (
            <li key={t.to}>
              <Link to={t.to}>{t.label}</Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Seu acesso ainda não inclui nenhuma tela. Fale com o administrador.</p>
      )}
    </section>
  );
}

function Indicadores() {
  const [opcao, setOpcao] = useState<OpcaoPeriodo>('mes');
  const [datas, setDatas] = useState(() => periodoDe('mes'));
  const [origem, setOrigem] = useState<'b2b' | 'todos'>('b2b');
  const periodo = opcao === 'outro' ? datas : periodoDe(opcao);
  const invalido = erroPeriodo(periodo);

  const geral = useQuery({ queryKey: ['inicio-geral'], queryFn: getInicioGeral });
  const vendas = useQuery({
    queryKey: ['inicio-vendas', periodo],
    queryFn: () => getInicioVendas(periodo),
    enabled: !invalido,
    staleTime: CINCO_MIN,
    retry: false,
  });
  const produtos = useQuery({
    queryKey: ['inicio-produtos', periodo],
    queryFn: () => getInicioProdutos(periodo),
    enabled: !invalido,
    staleTime: CINCO_MIN,
    retry: false,
  });

  const v = invalido ? undefined : vendas.data;
  const p = invalido ? undefined : produtos.data;
  const antes = v ? textoPeriodo(v.anterior) : '';
  const pedidos = v?.atual.pedidos[origem];
  const espera = invalido ? '—' : vendas.isError ? '—' : 'Lendo…';

  return (
    <>
      {geral.data ? <Avisos avisos={geral.data.avisos} /> : null}

      <section className="card" aria-labelledby="inicio-contas">
        <h2 id="inicio-contas">Contas</h2>
        {geral.isError ? (
          <Falha erro={geral.error} tentar={() => geral.refetch()} />
        ) : (
          <dl className="indicadores">
            <Indicador
              nome="Usuários com acesso"
              valor={geral.data ? inteiro(geral.data.usuarios.ativos) : 'Lendo…'}
              pronto={!!geral.data}
            >
              {geral.data
                ? `${inteiro(geral.data.usuarios.total)} cadastrados, ${inteiro(geral.data.usuarios.empresas)} de clientes`
                : null}
            </Indicador>
            <Indicador
              nome="Vendedores ativos no Sankhya"
              valor={geral.data ? inteiro(geral.data.vendedores.ativos) : 'Lendo…'}
              pronto={!!geral.data}
            >
              {geral.data
                ? `${inteiro(geral.data.vendedores.com_acesso)} com acesso ao B2B. Inclui compradores e técnicos.`
                : null}
            </Indicador>
          </dl>
        )}
      </section>

      <div className="toolbar card">
        <label>
          Período
          <select value={opcao} onChange={(e) => {
            const nova = e.target.value as OpcaoPeriodo;
            // Ao escolher datas, começa do período que estava na tela.
            if (nova === 'outro') setDatas(periodo);
            setOpcao(nova);
          }}>
            {PERIODOS.map(([k, nome]) => (
              <option key={k} value={k}>
                {nome}
              </option>
            ))}
          </select>
        </label>
        {opcao === 'outro' ? (
          <>
            <label>
              De
              <input
                type="date"
                value={datas.de}
                max={hojeIso()}
                onChange={(e) => setDatas({ ...datas, de: e.target.value })}
              />
            </label>
            <label>
              Até
              <input
                type="date"
                value={datas.ate}
                max={hojeIso()}
                onChange={(e) => setDatas({ ...datas, ate: e.target.value })}
              />
            </label>
          </>
        ) : null}
        <label>
          Pedidos
          <select value={origem} onChange={(e) => setOrigem(e.target.value as 'b2b' | 'todos')}>
            <option value="b2b">Só os feitos pelo B2B</option>
            <option value="todos">Todos do Sankhya</option>
          </select>
        </label>
        {invalido ? (
          <p className="error m-0 basis-full" role="alert">
            {invalido}
          </p>
        ) : null}
      </div>

      <section className="card" aria-labelledby="inicio-vendas" aria-busy={vendas.isFetching}>
        <h2 id="inicio-vendas">Vendas e pedidos</h2>
        <p className="muted">
          {invalido ? 'Corrija o período para ver os números.' : textoPeriodo(periodo)}
          {v ? `, comparado com ${antes}` : ''}
        </p>
        {vendas.isError && !invalido ? (
          <Falha erro={vendas.error} tentar={() => vendas.refetch()} />
        ) : (
          <dl className="indicadores">
            <Indicador nome="Valor vendido" valor={v ? moeda(v.atual.vendas.valor) : espera} pronto={!!v}>
              {v ? (
                <>
                  <Variacao atual={v.atual.vendas.valor} antes={v.antes.vendas.valor} />
                  {v.atual.vendas.devolucoes
                    ? ` Já sem ${moeda(v.atual.vendas.devolucoes)} de devoluções.`
                    : null}
                </>
              ) : null}
            </Indicador>
            <Indicador nome="Valor médio por nota" valor={v ? moeda(v.atual.vendas.ticket) : espera} pronto={!!v}>
              {v ? (
                <>
                  <Variacao atual={v.atual.vendas.ticket} antes={v.antes.vendas.ticket} />{' '}
                  {notas(v.atual.vendas.notas)} de venda.
                </>
              ) : null}
            </Indicador>
            <Indicador
              nome={origem === 'b2b' ? 'Pedidos pelo B2B' : 'Pedidos no Sankhya'}
              valor={pedidos ? inteiro(pedidos.quantidade) : espera}
              pronto={!!v}
            >
              {v && pedidos ? (
                <>
                  <Variacao atual={pedidos.quantidade} antes={v.antes.pedidos[origem].quantidade} />{' '}
                  {pedidos.quantidade ? `Somam ${moeda(pedidos.valor)}.` : null}
                </>
              ) : null}
            </Indicador>
            <Indicador
              nome="Pedidos a confirmar"
              valor={pedidos ? inteiro(pedidos.a_confirmar) : espera}
              pronto={!!v}
            >
              {v ? 'Feitos no período e ainda não confirmados no Sankhya.' : null}
            </Indicador>
          </dl>
        )}
      </section>

      <div className="grid gap-x-4 lg:grid-cols-2">
        <section className="card" aria-labelledby="inicio-produtos" aria-busy={produtos.isFetching}>
          <h2 id="inicio-produtos">Mais vendidos</h2>
          <Tabs defaultValue="produtos">
            <TabsList aria-label="Tipo de item">
              <TabsTrigger value="produtos">Produtos</TabsTrigger>
              <TabsTrigger value="servicos">Serviços</TabsTrigger>
            </TabsList>
            {(['produtos', 'servicos'] as const).map((k) => (
              <TabsContent key={k} value={k}>
                {p?.[k].length ? (
                  <Ranking
                    titulo={k === 'produtos' ? 'Produtos mais vendidos' : 'Serviços mais vendidos'}
                    coluna={k === 'produtos' ? 'Produto' : 'Serviço'}
                    unidade={unidades}
                    itens={p[k]}
                  />
                ) : (
                  <Vazio
                    consulta={produtos}
                    invalido={!!invalido}
                    texto={`Nenhum ${k === 'produtos' ? 'produto' : 'serviço'} vendido neste período.`}
                  />
                )}
              </TabsContent>
            ))}
          </Tabs>
        </section>

        <section className="card" aria-labelledby="inicio-vendedores" aria-busy={vendas.isFetching}>
          <h2 id="inicio-vendedores">Vendedores que mais venderam</h2>
          {v?.ranking_vendedores.length ? (
            <Ranking
              titulo="Vendedores que mais venderam"
              coluna="Vendedor"
              unidade={notas}
              itens={v.ranking_vendedores}
            />
          ) : (
            <Vazio
              consulta={vendas}
              invalido={!!invalido}
              texto="Nenhuma venda faturada neste período."
            />
          )}
        </section>
      </div>

      <p className="muted">
        Venda é a nota de venda confirmada que gera financeiro no Sankhya, menos as devoluções.
        Remessas, demonstrações e orçamentos ficam de fora.
        {v
          ? ` Lido às ${new Date(v.lido_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`
          : null}
      </p>
    </>
  );
}

function Indicador({
  nome,
  valor,
  pronto,
  children,
}: {
  nome: string;
  valor: string;
  pronto: boolean;
  children?: ReactNode;
}) {
  return (
    <div>
      <dt>{nome}</dt>
      <dd className={pronto ? 'indicador-valor' : 'indicador-valor muted'}>{valor}</dd>
      {children ? <dd className="muted">{children}</dd> : null}
    </div>
  );
}

/** Diferença para o período anterior: seta e texto, nunca só a cor. */
function Variacao({ atual, antes }: { atual: number; antes: number }) {
  if (antes <= 0) return <span>{atual > 0 ? 'Nada no período anterior.' : 'Igual ao período anterior.'}</span>;
  const pct = Math.round(((atual - antes) / antes) * 100);
  if (pct === 0) return <span>Igual ao período anterior.</span>;
  const Seta = pct > 0 ? ArrowUp : ArrowDown;
  return (
    <span className="whitespace-nowrap">
      <Seta
        className={`mr-0.5 inline size-3.5 align-[-2px] ${pct > 0 ? 'text-[var(--success)]' : 'text-[var(--danger)]'}`}
        aria-hidden
      />
      {inteiro(Math.abs(pct))}% {pct > 0 ? 'a mais' : 'a menos'}.
    </span>
  );
}

function Vazio({
  consulta,
  invalido,
  texto,
}: {
  consulta: { isError: boolean; isSuccess: boolean; error: unknown; refetch: () => unknown };
  invalido: boolean;
  texto: string;
}) {
  if (invalido) return <p className="muted">Corrija o período para ver a lista.</p>;
  if (consulta.isError) return <Falha erro={consulta.error} tentar={() => consulta.refetch()} />;
  return <p className="muted">{consulta.isSuccess ? texto : 'Lendo do Sankhya. Períodos longos demoram mais.'}</p>;
}

function Falha({ erro, tentar }: { erro: unknown; tentar: () => unknown }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3">
      <p className="error m-0">{apiErrorMessage(erro)}</p>
      <button type="button" className="btn" onClick={() => tentar()}>
        Tentar de novo
      </button>
    </div>
  );
}
