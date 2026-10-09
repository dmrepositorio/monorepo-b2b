import type { ApiErrorBody, ApiSuccess, FieldErrors } from './types';

/**
 * Erro já normalizado. `fields` alimenta o formulário (412 com mapa);
 * `message` é o que cabe num toast quando `error` veio string.
 */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly traceId: string | undefined;
  readonly fields: FieldErrors | null;
  readonly show: boolean;

  constructor(opts: {
    message: string;
    status: number;
    traceId?: string;
    fields?: FieldErrors | null;
    show?: boolean;
  }) {
    super(opts.message);
    this.name = 'ApiRequestError';
    this.status = opts.status;
    this.traceId = opts.traceId;
    this.fields = opts.fields ?? null;
    this.show = opts.show ?? true;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isFieldMap(value: unknown): value is FieldErrors {
  if (!isRecord(value)) return false;
  return Object.values(value).every(
    (v) => Array.isArray(v) && v.every((m) => typeof m === 'string'),
  );
}

/**
 * 412 devolve `error` como string OU `{ campo: [msgs] }`. Os dois viram
 * o mesmo `ApiRequestError` para o form marcar o campo sem um if em cada tela.
 */
export function normalizeError(status: number, body: unknown): ApiRequestError {
  const payload = isRecord(body) ? (body as unknown as ApiErrorBody) : null;
  const raw = payload?.error;
  const traceId = payload?.trace_id;
  const show = payload?.show ?? status < 500;

  if (typeof raw === 'string') {
    return new ApiRequestError({ message: raw, status, traceId, show, fields: null });
  }

  if (isFieldMap(raw)) {
    const message =
      Object.values(raw).flat().join(' ') || 'Dados inválidos';
    return new ApiRequestError({
      message,
      status,
      traceId,
      show,
      fields: raw,
    });
  }

  return new ApiRequestError({
    message: 'Erro inesperado',
    status,
    traceId,
    show,
  });
}

/** Tira o envelope `{ status, data }`. Qualquer outro formato é erro. */
export function unwrap<T>(body: unknown): T {
  if (
    isRecord(body) &&
    body.status === 'success' &&
    'data' in body
  ) {
    return (body as ApiSuccess<T>).data;
  }
  throw normalizeError(500, body);
}
