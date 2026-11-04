'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import {
  COOKIE_SESSAO,
  cookieOptions,
  tokenDoCookie,
} from '@/lib/api/session-cookie';
import type {
  LoginApiResponse,
  LoginResult,
} from '@/lib/api/types';

/**
 * Login B2B. O token fica só no cookie httpOnly — a resposta para o
 * client é `{ autorizado, usuario }`, nunca o JWT.
 */
export async function login(cgcCpf: string, password: string): Promise<LoginResult> {
  let data: LoginApiResponse;
  try {
    data = await apiServer<LoginApiResponse>('/gateway/login?type=b2b', {
      method: 'POST',
      body: { cgc_cpf: cgcCpf, password },
      token: null,
    });
  } catch (err) {
    // Throw de server action em produção vira o texto genérico do Next
    // ("Server Components render"). Credencial recusada tem que voltar
    // como motivo, senão o formulário não mostra "senha inválida".
    if (err instanceof ApiRequestError) {
      return { autorizado: false, motivo: err.message };
    }
    throw err;
  }

  if (!data.autorizado) {
    return { autorizado: false, motivo: data.motivo };
  }

  const store = await cookies();
  store.set(
    COOKIE_SESSAO,
    data.token,
    cookieOptions(),
  );
  revalidatePath('/', 'layout');

  return { autorizado: true, usuario: data.usuario };
}

export async function logout(): Promise<void> {
  const store = await cookies();
  const token = tokenDoCookie(store.get(COOKIE_SESSAO)?.value);
  // Encerra no servidor: o mesmo token passa a dar 401 mesmo se alguém
  // tiver copiado o cookie. Falha aqui não impede de sair.
  if (token) {
    await apiServer('/gateway/logout', { method: 'POST', token }).catch(() => {});
  }
  store.delete(COOKIE_SESSAO);
  revalidatePath('/', 'layout');
}

/**
 * Vendedor passa a atender um cliente.
 *
 * O cliente fica na sessão do servidor, que confere se ele é da carteira:
 * assim preço, frete, carrinho e pedidos usam o parceiro dele exatamente como
 * se a empresa tivesse entrado — sem um segundo caminho em cada tela, e sem o
 * browser escolher cliente por conta própria.
 */
export async function atenderCliente(
  codparc: number,
): Promise<{ ok: true } | { ok: false; motivo: string }> {
  try {
    await apiServer('/customers/atendimento', { method: 'PUT', body: { codparc } });
  } catch (err) {
    if (err instanceof ApiRequestError) return { ok: false, motivo: err.message };
    throw err;
  }
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function pararAtendimento(): Promise<void> {
  await apiServer('/customers/atendimento', { method: 'PUT', body: { codparc: null } }).catch(
    () => undefined,
  );
  revalidatePath('/', 'layout');
}
