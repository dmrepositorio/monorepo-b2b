import type { Metadata } from 'next';
import { requireVendedor } from '@/features/auth/session';
import { CabecalhoVendedor, Cartao, Linha } from '../_vendedor/ui';
import { BotaoSair } from './sair';
import { AlterarEmail, AlterarSenha } from './conta';

export const metadata: Metadata = { title: 'Meu perfil' };

/**
 * Perfil do vendedor. Os dados vêm do ERP e não mudam aqui; e-mail e senha
 * mudam, e a mudança vale no ERP (TSIUSU) — a senha é a mesma do Sankhya.
 */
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
        <AlterarEmail atual={sessao.email} />
        <AlterarSenha />
        <Cartao titulo="Conta">
          <p className="mb-4 text-[13.5px] text-muted">
            Para excluir a conta, fale com o administrador.
          </p>
          <BotaoSair />
        </Cartao>
      </div>
    </>
  );
}
