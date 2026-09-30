'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { apiServer } from '@/lib/api/server';
import { ApiRequestError } from '@/lib/api/unwrap';
import {
  COOKIE_SESSAO,
  cookieOptions,
  serializeSession,
} from '@/lib/api/session-cookie';
import type { LoginApiResponse, LoginResult } from '@/lib/api/types';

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
  store.delete(COOKIE_SESSAO);
  revalidatePath('/', 'layout');
}
