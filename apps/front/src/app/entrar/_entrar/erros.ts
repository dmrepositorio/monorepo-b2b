import { ApiRequestError } from '@/lib/api/unwrap';
import type { FieldErrors } from '@/lib/api/types';

export function campoErro(
  fields: FieldErrors | null,
  ...chaves: string[]
): string | undefined {
  if (!fields) return undefined;
  for (const chave of chaves) {
    const msgs = fields[chave];
    if (msgs?.[0]) return msgs[0];
  }
  return undefined;
}

export function deApi(err: unknown): {
  message: string;
  fields: FieldErrors | null;
  status: number;
} {
  if (err instanceof ApiRequestError) {
    return { message: err.message, fields: err.fields, status: err.status };
  }
  // `login()` é server action: o throw chega aqui sem `fields`/`status`.
  if (err instanceof Error && err.message) {
    return { message: err.message, fields: null, status: 0 };
  }
  return {
    message: 'Não foi possível concluir. Tente de novo.',
    fields: null,
    status: 0,
  };
}
