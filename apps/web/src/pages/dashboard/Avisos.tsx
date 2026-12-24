import { Link } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import { podeVer, SO_ADMIN } from '../../lib/menu';
import type { AvisoInicio } from '../../lib/api';
import { useAuthStore } from '../../store/auth.store';

const n = (v: number) => v.toLocaleString('pt-BR');

function texto(a: AvisoInicio): string {
  const um = a.quantidade === 1;
  switch (a.tipo) {
    case 'gateway':
      return 'A conexão com o Sankhya não está configurada: vendas e pedidos não aparecem.';
    case 'acesso_indevido':
      return um
        ? `${a.detalhe ?? 'Uma pessoa'} está sem cadastro ativo no Sankhya e ainda entra no B2B.`
        : `${n(a.quantidade)} pessoas sem cadastro ativo no Sankhya ainda entram no B2B.`;
    case 'sincronizacao':
      return `A última sincronização com o Sankhya falhou: ${a.detalhe}.`;
    case 'sem_peso':
      return um
        ? 'Um produto está sem peso, e o frete dele pode sair errado.'
        : `${n(a.quantidade)} produtos estão sem peso, e o frete deles pode sair errado.`;
  }
}

const DESTINO: Record<AvisoInicio['tipo'], [to: string, acao: string, permissao: string]> = {
  gateway: ['/configuracoes?aba=integracoes', 'Configurar', SO_ADMIN],
  acesso_indevido: ['/vendedores', 'Ver vendedores', 'admin.usuarios.ver'],
  sincronizacao: ['/catalogo-erp', 'Ver sincronização', 'admin.catalogo.gerenciar'],
  sem_peso: ['/frete', 'Ver produtos', 'admin.config.gerenciar'],
};

export function Avisos({ avisos }: { avisos: AvisoInicio[] }) {
  const user = useAuthStore((s) => s.user);
  if (!avisos.length) return null;
  return (
    <section className="card" aria-labelledby="inicio-avisos">
      <h2 id="inicio-avisos">Precisa de atenção</h2>
      <ul className="inicio-avisos">
        {avisos.map((a) => {
          const [to, acao, permissao] =
            // Falha só nos vendedores se resolve na tela deles.
            a.tipo === 'sincronizacao' && a.detalhe === 'vendedores'
              ? ['/vendedores', 'Ver vendedores', 'admin.usuarios.ver']
              : DESTINO[a.tipo];
          return (
            <li key={a.tipo}>
              <TriangleAlert className="size-4 shrink-0 text-[var(--danger)]" aria-hidden />
              <span>
                {texto(a)} {podeVer(user, permissao) ? <Link to={to}>{acao}</Link> : null}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
