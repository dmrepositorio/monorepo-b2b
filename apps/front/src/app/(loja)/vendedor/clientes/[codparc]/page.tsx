import type { Metadata } from 'next';
import Link from 'next/link';
import { requireVendedor } from '@/features/auth/session';
import { pode } from '@/features/auth/vendedor';
import { carregarCliente } from '../_clientes/carregar';
import { BotaoAtender } from '../../_vendedor/atendimento';
import {
  CabecalhoVendedor,
  Cartao,
  Linha,
  botaoSecundario,
  documentoFormatado,
} from '../../_vendedor/ui';

type Props = { params: Promise<{ codparc: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { codparc } = await params;
  return { title: `Cliente ${codparc}` };
}

export default async function ClienteDetalhePage({ params }: Props) {
  const sessao = await requireVendedor();
  const { codparc } = await params;
  const c = await carregarCliente(codparc);
  const e = c.endereco;
  const atendendo = sessao.customer?.codparc === c.codparc;

  return (
    <>
      <Link href="/vendedor/clientes" className="text-[13px] font-bold text-muted hover:text-ink">
        ← Clientes
      </Link>
      <div className="mt-4">
        <CabecalhoVendedor
          rotulo={`CLIENTE #${c.codparc}`}
          titulo={c.nomeparc ?? c.razaosocial ?? 'Cliente'}
          acao={
            <div className="flex flex-wrap gap-2">
              {pode(sessao, 'clientes.editar') ? (
                <Link href={`/vendedor/clientes/${c.codparc}/editar`} className={botaoSecundario}>
                  Editar
                </Link>
              ) : null}
              {pode(sessao, 'agenda.editar') ? (
                <Link href={`/vendedor/visitas/nova?codparc=${c.codparc}`} className={botaoSecundario}>
                  Agendar visita
                </Link>
              ) : null}
              <BotaoAtender codparc={c.codparc} destino="/busca">
                {atendendo ? 'Continuar pedido' : 'Novo pedido'}
              </BotaoAtender>
            </div>
          }
        />
      </div>

      <div className="grid gap-4 loja:grid-cols-2">
        <Cartao titulo="Dados">
          <Linha rotulo="Razão social" valor={c.razaosocial} />
          <Linha rotulo={c.tippessoa === 'F' ? 'CPF' : 'CNPJ'} valor={documentoFormatado(c.cgc_cpf)} />
          <Linha rotulo="Inscrição estadual" valor={c.identinscestad} />
          <Linha rotulo="E-mail" valor={c.email} />
          <Linha rotulo="Telefone" valor={c.telefone} />
          <Linha rotulo="Situação" valor={c.ativo === false ? 'Inativo' : 'Ativo'} />
        </Cartao>
        <Cartao titulo="Endereço">
          <Linha rotulo="Logradouro" valor={e?.logradouro} />
          <Linha rotulo="Número" valor={e?.numend} />
          <Linha rotulo="Complemento" valor={e?.complemento} />
          <Linha rotulo="Bairro" valor={e?.bairro} />
          <Linha rotulo="Cidade/UF" valor={e?.cidade ? `${e.cidade}${e.uf ? `/${e.uf}` : ''}` : null} />
          <Linha rotulo="CEP" valor={e?.cep} />
        </Cartao>
      </div>
    </>
  );
}
