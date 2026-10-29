'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import {
  COOKIE_SESSAO,
  cookieOptions,
  parseSessionCookie,
  serializeSession,
} from '@/lib/api/session-cookie';
import type {
  ClienteSessao,
  LoginApiResponse,
  LoginResult,
} from '@/lib/api/types';
import { ehVendedor } from './vendedor';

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
    serializeSession({ token: data.token, usuario: data.usuario }),
    cookieOptions(),
  );
  revalidatePath('/', 'layout');

  return { autorizado: true, usuario: data.usuario };
}

export async function logout(): Promise<void> {
  const store = await cookies();
  const token = parseSessionCookie(store.get(COOKIE_SESSAO)?.value)?.token;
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
 * O cliente vai para `usuario.customer` do próprio cookie: assim preço,
 * frete, carrinho e pedidos usam o parceiro dele exatamente como se a empresa
 * tivesse entrado — sem um segundo caminho em cada tela.
 */
export async function atenderCliente(
  codparc: number,
): Promise<{ ok: true } | { ok: false; motivo: string }> {
  const store = await cookies();
  const atual = parseSessionCookie(store.get(COOKIE_SESSAO)?.value);
  if (!atual || !ehVendedor(atual.usuario)) {
    return { ok: false, motivo: 'Só o vendedor escolhe cliente.' };
  }

  let cliente: ClienteSessao;
  try {
    cliente = await apiServer<ClienteSessao>(`/customers/${codparc}`);
  } catch (err) {
    if (err instanceof ApiRequestError) return { ok: false, motivo: err.message };
    throw err;
  }

  store.set(
    COOKIE_SESSAO,
    serializeSession({ ...atual, usuario: { ...atual.usuario, customer: cliente } }),
    cookieOptions(),
  );
  revalidatePath('/', 'layout');
  return { ok: true };
}

export async function pararAtendimento(): Promise<void> {
  const store = await cookies();
  const atual = parseSessionCookie(store.get(COOKIE_SESSAO)?.value);
  if (!atual || !ehVendedor(atual.usuario)) return;

  store.set(
    COOKIE_SESSAO,
    serializeSession({ ...atual, usuario: { ...atual.usuario, customer: null } }),
    cookieOptions(),
  );
  revalidatePath('/', 'layout');
}
