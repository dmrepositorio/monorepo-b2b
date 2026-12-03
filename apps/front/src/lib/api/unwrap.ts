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
  /** Campos extras devolvidos pela API no corpo do erro (ex.: nunota ou pagamento pendente em 409). */
  readonly details: Record<string, unknown> | null;

  constructor(opts: {
    message: string;
    status: number;
    traceId?: string;
    fields?: FieldErrors | null;
    show?: boolean;
    details?: Record<string, unknown> | null;
  }) {
    super(opts.message);
    this.name = 'ApiRequestError';
    this.status = opts.status;
    this.traceId = opts.traceId;
    this.fields = opts.fields ?? null;
    this.show = opts.show ?? true;
    this.details = opts.details ?? null;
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

const ENVELOPE_ERROR_KEYS = new Set(['status', 'trace_id', 'show', 'error']);

export const MENSAGEM_429_PADRAO =
  'Muitas tentativas. Aguarde um momento e tente novamente.';

function sanitizarMensagem429(status: number, message: string): string {
  if (status !== 429) return message;
  const trimmed = message.trim();
  const lower = trimmed.toLowerCase();
  if (
    !trimmed ||
    lower.includes('throttlerexception') ||
    lower === 'too many requests' ||
    lower === 'erro inesperado'
  ) {
    return MENSAGEM_429_PADRAO;
  }
  return trimmed;
}

function extractExtraDetails(
  body: Record<string, unknown> | null,
  rawObj?: Record<string, unknown> | null,
): Record<string, unknown> | null {
  const extras: Record<string, unknown> = {};
  if (body) {
    for (const [k, v] of Object.entries(body)) {
      if (!ENVELOPE_ERROR_KEYS.has(k) && v !== undefined) {
        extras[k] = v;
      }
    }
  }
  if (rawObj) {
    for (const [k, v] of Object.entries(rawObj)) {
      if (v !== undefined && !(k in extras)) {
        extras[k] = v;
      }
    }
  }
  return Object.keys(extras).length > 0 ? extras : null;
}

/**
 * 412 devolve `error` como string OU `{ campo: [msgs] }`. Os dois viram
 * o mesmo `ApiRequestError` para o form marcar o campo sem um if em cada tela.
 * Em 409 e outros erros estruturados, preserva eventuais metadados em `details`.
 */
export function normalizeError(status: number, body: unknown): ApiRequestError {
  const bodyRecord = isRecord(body) ? body : null;
  const raw: unknown = bodyRecord?.error;
  const traceId = typeof bodyRecord?.trace_id === 'string' ? bodyRecord.trace_id : undefined;
  const show = typeof bodyRecord?.show === 'boolean' ? bodyRecord.show : status < 500;

  if (typeof raw === 'string') {
    return new ApiRequestError({
      message: sanitizarMensagem429(status, raw),
      status,
      traceId,
      show,
      fields: null,
      details: extractExtraDetails(bodyRecord),
    });
  }

  if (isFieldMap(raw)) {
    const message =
      Object.values(raw).flat().join(' ') || 'Dados inválidos';
    return new ApiRequestError({
      message: sanitizarMensagem429(status, message),
      status,
      traceId,
      show,
      fields: raw,
      details: extractExtraDetails(bodyRecord),
    });
  }

  if (isRecord(raw)) {
    const msg =
      typeof raw.message === 'string' && raw.message.trim()
        ? raw.message.trim()
        : typeof raw.mensagem === 'string' && raw.mensagem.trim()
          ? raw.mensagem.trim()
          : 'Erro inesperado';
    return new ApiRequestError({
      message: sanitizarMensagem429(status, msg),
      status,
      traceId,
      show,
      fields: null,
      details: extractExtraDetails(bodyRecord, raw),
    });
  }

  const msgBody =
    bodyRecord && typeof bodyRecord.message === 'string' && bodyRecord.message.trim()
      ? bodyRecord.message.trim()
      : 'Erro inesperado';

  return new ApiRequestError({
    message: sanitizarMensagem429(status, msgBody),
    status,
    traceId,
    show,
    details: extractExtraDetails(bodyRecord),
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
