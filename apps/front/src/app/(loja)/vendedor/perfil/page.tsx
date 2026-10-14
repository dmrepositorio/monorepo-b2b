import type { Metadata } from 'next';
import { requireVendedor } from '@/features/auth/session';
import { CabecalhoVendedor, Cartao, Linha } from '../_vendedor/ui';
import { BotaoSair } from './sair';

export const metadata: Metadata = { title: 'Meu perfil' };

/** Dados do perfil, só leitura — como no app. */
export default async function PerfilVendedorPage() {
  const sessao = await requireVendedor();

  return (
    <>
      <CabecalhoVendedor titulo="Meu perfil" />
      <div className="grid gap-4 loja:grid-cols-2">
        <Cartao titulo="Dados do perfil">
          <Linha rotulo="Usuário" valor={sessao.nomeusu} />
          <Linha rotulo="Nome completo" valor={sessao.nomeusucplt} />
          <Linha rotulo="Código do vendedor" valor={String(sessao.codvend)} />
          <Linha rotulo="E-mail" valor={sessao.email} />
          <Linha
            rotulo="Empresa"
            valor={sessao.empresa.nomefantasia ?? sessao.empresa.razaosocial}
          />
        </Cartao>
        <Cartao titulo="Conta">
          <p className="mb-4 text-[13.5px] text-muted">
            A senha é a mesma do ERP. Para trocar ou excluir a conta, fale com o administrador.
          </p>
          <BotaoSair />
        </Cartao>
      </div>
    </>
  );
}
