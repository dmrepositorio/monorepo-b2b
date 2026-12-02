import type { Metadata } from 'next';
import { requireVendedor } from '@/features/auth/session';
import { CabecalhoVendedor, Cartao } from '../_vendedor/ui';
import { BotaoSair } from './sair';
import { AlterarSenha, DadosPerfilVendedor } from './conta';

export const metadata: Metadata = { title: 'Meu perfil' };

/**
 * Perfil do vendedor. Os dados vêm do ERP e não mudam aqui; e-mail e senha
 * mudam, e a mudança vale no ERP (TSIUSU) — a senha é a mesma do Sankhya.
 *
 * O e-mail não é serializado no HTML inicial (PII): é carregado sob demanda
 * pela API autenticada (`/api/gateway/sessao`).
 */
export default async function PerfilVendedorPage() {
  const sessao = await requireVendedor();

  return (
    <>
      <CabecalhoVendedor titulo="Meu perfil" />
      <div className="grid gap-4 loja:grid-cols-2">
        <DadosPerfilVendedor
          nomeusu={sessao.nomeusu}
          nomeusucplt={sessao.nomeusucplt}
          codvend={sessao.codvend}
          empresa={sessao.empresa.nomefantasia ?? sessao.empresa.razaosocial}
        />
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
