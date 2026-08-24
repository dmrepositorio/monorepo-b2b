import axios, { type AxiosError } from 'axios';

export type ApiSuccess<T> = { status: 'success'; data: T };
export type ApiError = {
  status: string;
  error?: string | Record<string, string[]>;
  trace_id?: string;
};

const apiKey = import.meta.env.VITE_API_KEY || 'dev-local-key';
const apiBaseUrl = (import.meta.env.VITE_API_URL || '/api').replace(/\/$/, '');

export const http = axios.create({
  baseURL: apiBaseUrl,
  headers: {
    'X-API-KEY': apiKey,
    'Content-Type': 'application/json',
  },
});

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

http.interceptors.request.use((config) => {
  if (authToken) {
    config.headers.Authorization = `Bearer ${authToken}`;
  }
  return config;
});

export function unwrap<T>(response: { data: ApiSuccess<T> }): T {
  return response.data.data;
}

export function apiErrorMessage(err: unknown, fallback = 'Erro inesperado'): string {
  const ax = err as AxiosError<ApiError>;
  if (!ax.response) {
    if (ax.code === 'ERR_NETWORK' || ax.message?.includes('Network Error')) {
      return 'API indisponível. Inicie o backend com: pnpm dev:api (porta 8001).';
    }
    return ax.message || fallback;
  }
  const body = ax.response?.data;
  if (!body?.error) return fallback;
  if (typeof body.error === 'string') return body.error;
  return Object.values(body.error).flat().join('\n') || fallback;
}

export type AdminUser = {
  id: number;
  nome: string;
  email: string;
  perfil: string;
  codvend: number | null;
  permissoes: string[];
};

export type LoginResponse = {
  token: string;
  usuario: AdminUser;
};

export async function adminLogin(email: string, password: string) {
  const res = await http.post<ApiSuccess<LoginResponse>>('/admin/auth/login', {
    email,
    password,
  });
  return unwrap(res);
}

export type GatewayLoginResult =
  | { autorizado: false; motivo: string }
  | { autorizado: true; token: string; usuario: Record<string, unknown> };

export async function gatewayLogin(
  type: 'seller' | 'b2b',
  body: { username?: string; cgc_cpf?: string; password: string },
) {
  const res = await http.post<ApiSuccess<GatewayLoginResult>>(
    `/gateway/login?type=${type}`,
    body,
  );
  return unwrap(res);
}

export async function adminMe() {
  const res = await http.get<ApiSuccess<AdminUser>>('/admin/auth/me');
  return unwrap(res);
}

export type AdminUserRow = {
  id: number;
  nome: string;
  email: string;
  perfil: string;
  liberado: boolean;
  tem_senha_local: boolean;
  codvend: number | null;
  vinculos?: string[];
  permissoes: string[];
  created_at?: string | null;
};

export const PERFIS = ['admin', 'gestor', 'vendedor', 'empresa'] as const;
export type Perfil = (typeof PERFIS)[number];

export async function listUsers(params?: { role?: string; busca?: string; limit?: number }) {
  const res = await http.get<ApiSuccess<AdminUserRow[]>>('/admin/users', { params });
  return unwrap(res);
}

export async function getUser(id: number) {
  const res = await http.get<ApiSuccess<AdminUserRow>>(`/admin/users/${id}`);
  return unwrap(res);
}

export type CreateUserPayload = {
  name: string;
  email: string;
  role: string;
  password: string;
  seller_code?: number;
  permissoes?: string[];
};

export async function createUser(payload: CreateUserPayload) {
  const res = await http.post<ApiSuccess<AdminUserRow>>('/admin/users', payload);
  return unwrap(res);
}

export type UpdateUserPayload = {
  name?: string;
  email?: string;
  role?: string;
  released?: boolean;
  password?: string;
};

export async function updateUser(id: number, payload: UpdateUserPayload) {
  const res = await http.patch<ApiSuccess<AdminUserRow>>(`/admin/users/${id}`, payload);
  return unwrap(res);
}

export async function setUserPermissions(id: number, permissoes: string[]) {
  const res = await http.put<ApiSuccess<AdminUserRow>>(`/admin/users/${id}/permissions`, {
    permissoes,
  });
  return unwrap(res);
}

export type CheckinRow = {
  codchk: number;
  registrado_em: string;
  vendedor: { codvend: number; nome: string };
  cliente: { codparc: number; nome: string };
  distancia_metros?: number;
  validado?: boolean;
};

export async function listCheckins(params?: Record<string, string | number>) {
  const res = await http.get<ApiSuccess<CheckinRow[]>>('/admin/checkins', { params });
  return unwrap(res);
}

export type FichaRow = {
  id: number;
  seller_code: number;
  seller_name: string;
  cnpj: string;
  cidade: string;
  regiao: string;
  created_at: string;
};

export async function listFichas(params?: Record<string, string | number>) {
  const res = await http.get<ApiSuccess<FichaRow[]>>('/admin/visit-registrations', {
    params,
  });
  return unwrap(res);
}

export type PermissionsCatalog = {
  areas: { area: string; itens: { chave: string; descricao: string }[] }[];
  perfis: Record<string, string[]>;
};

export async function getPermissionsCatalog() {
  const res = await http.get<ApiSuccess<PermissionsCatalog>>('/admin/permissions');
  return unwrap(res);
}
