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

let aoExpirarSessao: () => void = () => {};

/** Quem limpa o login quando a API recusa o token (o store). */
export function onSessaoExpirada(fn: () => void) {
  aoExpirarSessao = fn;
}

// 401 numa chamada que levou token = sessão vencida ou encerrada no servidor.
// Sem token é o login recusando a senha, que a própria tela mostra.
http.interceptors.response.use(undefined, (err: AxiosError) => {
  if (err.response?.status === 401 && err.config?.headers?.Authorization) {
    aoExpirarSessao();
  }
  return Promise.reject(err);
});

export function unwrap<T>(response: { data: ApiSuccess<T> }): T {
  return response.data.data;
}

export function apiErrorMessage(err: unknown, fallback = 'Erro inesperado'): string {
  const ax = err as AxiosError<ApiError>;
  if (!ax.response) {
    if (ax.code === 'ERR_NETWORK' || ax.message?.includes('Network Error')) {
      return 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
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

/**
 * Encerra a sessão no servidor; o token deixa de valer na hora.
 *
 * O token vai explícito: o interceptor roda depois, quando o logout local já
 * limpou o `authToken`.
 */
export async function adminLogout(token: string) {
  await http.post('/gateway/logout', null, {
    headers: { Authorization: `Bearer ${token}` },
  });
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

export const PERFIS = ['admin', 'supervisor', 'vendedor', 'empresa'] as const;
export type Perfil = (typeof PERFIS)[number];

export const NOME_PERFIL: Record<Perfil, string> = {
  admin: 'Administrador (fornecedor)',
  supervisor: 'Supervisor',
  vendedor: 'Vendedor',
  empresa: 'Cliente',
};

/** O perfil admin é do fornecedor: só outro admin pode dar. */
export function perfisQuePodeDar(meuPerfil?: string) {
  return PERFIS.filter((p) => p !== 'admin' || meuPerfil === 'admin');
}

export type RecursoLicenca = { chave: string; nome: string; descricao: string; ligado: boolean };
export type Licenca = {
  /** Contas liberadas que perdem o acesso se o recurso for desligado. */
  contas?: Record<string, number>;
  recursos: RecursoLicenca[];
};

export async function getLicenca() {
  return unwrap(await http.get<ApiSuccess<Licenca>>('/admin/licenca'));
}

export async function saveLicenca(desligados: string[]) {
  return unwrap(await http.put<ApiSuccess<Licenca>>('/admin/licenca', { desligados }));
}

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
  /** CODVEND; null tira o vínculo. */
  seller_code?: number | null;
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

export type PaginatedResponse<T> = {
  items: T[];
  total: number;
  page: number;
  limit: number;
  total_pages: number;
};

export type CheckinRow = {
  codchk: number;
  registrado_em: string;
  vendedor: { codvend: number; nome: string | null };
  cliente: { codparc: number; nome: string | null };
  distancia_metros?: number | null;
  validado?: boolean;
  justificativa?: string | null;
  gps?: { latitude: string | number | null; longitude: string | number | null };
  foto?: { url: string; capturado_em: string | null } | null;
};

export type CheckoutRow = {
  id: number;
  registrado_em: string;
  vendedor: { codvend: number; nome: string | null };
  cliente: {
    codparc: number;
    nome: string | null;
    cnpj?: string | null;
    cidade?: string | null;
  };
  observacao: string;
};

export type GoogleGeocodingConfig = {
  configurada: boolean;
  origem: 'painel' | 'env' | null;
  /** Últimos 4 caracteres da chave; ela inteira nunca volta. */
  final: string | null;
};

export async function getGoogleGeocodingConfig() {
  const res = await http.get<ApiSuccess<GoogleGeocodingConfig>>('/settings/google-geocoding');
  return unwrap(res);
}

/** Valida no Google antes de gravar; vazio apaga a do painel. */
export async function saveGoogleGeocodingConfig(chave: string) {
  const res = await http.patch<ApiSuccess<GoogleGeocodingConfig>>(
    '/settings/google-geocoding',
    { chave },
  );
  return unwrap(res);
}

export type UsoGeocoding = {
  configurado: boolean;
  mes: string;
  usadas: number;
  cota: number;
  percentual: number;
};

export async function getUsoGeocoding() {
  const res = await http.get<ApiSuccess<UsoGeocoding>>('/admin/geocoding/uso');
  return unwrap(res);
}

export async function listCheckins(params?: Record<string, string | number>) {
  const res = await http.get<ApiSuccess<PaginatedResponse<CheckinRow>>>('/admin/checkins', {
    params,
  });
  return unwrap(res);
}

/** Baixa a planilha Excel (.xlsx) com todos os check-ins e seus dados completos. */
export async function exportCheckinsExcel(
  params?: Record<string, string | number>,
): Promise<{ blob: Blob; filename: string | null }> {
  const res = await http.get<Blob>('/admin/checkins/export', {
    params,
    responseType: 'blob',
  });
  const disposition = String(res.headers['content-disposition'] ?? '');
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return { blob: res.data, filename: match?.[1] ?? null };
}

export async function listCheckouts(params?: Record<string, string | number>) {
  const res = await http.get<ApiSuccess<PaginatedResponse<CheckoutRow>>>('/admin/checkouts', {
    params,
  });
  return unwrap(res);
}

/** Baixa a planilha Excel (.xlsx) com todos os check-outs filtrados. */
export async function exportCheckoutsExcel(
  params?: Record<string, string | number>,
): Promise<{ blob: Blob; filename: string | null }> {
  const res = await http.get<Blob>('/admin/checkouts/export', {
    params,
    responseType: 'blob',
  });
  const disposition = String(res.headers['content-disposition'] ?? '');
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  return { blob: res.data, filename: match?.[1] ?? null };
}

/** A foto vem da API (com o token), não de link do storage. */
export async function checkinFotoUrl(codchk: number): Promise<string> {
  const res = await http.get<Blob>(`/admin/checkins/${codchk}/foto`, {
    responseType: 'blob',
  });
  return URL.createObjectURL(res.data);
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

/* ── Banners da vitrine ──────────────────────────────────────────────── */

export type BannerSlot = {
  id: string;
  nome: string;
  descricao: string;
  /** Espaço que alterna entre várias artes (o carrossel com os pontinhos). */
  rotativo: boolean;
  proporcao: string;
  /** Tamanho da arte, em pixels. */
  largura: number;
  altura: number;
  /** Tamanho do recorte de celular, onde a loja aceita um. */
  celular: { largura: number; altura: number } | null;
};

/** Tempo de cada arte na vitrine rotativa, em segundos. */
export type Rotacao = { segundos: number; minimo: number; maximo: number; padrao: number };

export type Banner = {
  id: number;
  slot: string;
  url: string;
  /** Recorte próprio para o celular; nulo = a arte do computador. */
  url_celular: string | null;
  mime: string;
  bytes: number;
  titulo: string | null;
  link: string | null;
  ordem: number;
  ativo: boolean;
  /** Agenda (ISO); nulo = sem limite daquele lado. */
  inicia_em: string | null;
  termina_em: string | null;
  created_at: string;
};

export async function listBannerSlots() {
  const res = await http.get<ApiSuccess<{ slots: BannerSlot[]; rotacao: Rotacao }>>(
    '/banners/slots',
  );
  return unwrap(res);
}

export async function saveRotacao(segundos: number) {
  const res = await http.put<ApiSuccess<Rotacao>>('/banners/rotacao', { segundos });
  return unwrap(res);
}

/** Lista do painel: traz também o que está desligado. */
export async function listBanners(slot?: string) {
  const res = await http.get<ApiSuccess<{ banners: Banner[] }>>('/banners/admin', {
    params: slot ? { slot } : undefined,
  });
  return unwrap(res).banners;
}

/**
 * Para envio de arquivo. O `http` tem `Content-Type: application/json` fixo, e
 * com ele o axios converte o FormData em JSON: o arquivo vira `{}` e a API
 * responde "Envie o arquivo.". Com multipart, o axios monta o boundary.
 */
const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };

export async function createBanner(payload: {
  slot: string;
  imagem: File;
  imagem_celular?: File;
  titulo?: string;
  link?: string;
  inicia_em?: string;
  termina_em?: string;
}) {
  const form = new FormData();
  form.append('slot', payload.slot);
  form.append('imagem', payload.imagem);
  if (payload.imagem_celular) form.append('imagem_celular', payload.imagem_celular);
  if (payload.titulo) form.append('titulo', payload.titulo);
  if (payload.link) form.append('link', payload.link);
  if (payload.inicia_em) form.append('inicia_em', payload.inicia_em);
  if (payload.termina_em) form.append('termina_em', payload.termina_em);

  const res = await http.post<ApiSuccess<Banner>>('/banners', form, MULTIPART);
  return unwrap(res);
}

export async function updateBanner(
  id: number,
  payload: {
    titulo?: string;
    link?: string;
    ordem?: number;
    ativo?: boolean;
    /** ISO, ou nulo para tirar o limite. */
    inicia_em?: string | null;
    termina_em?: string | null;
  },
) {
  const res = await http.patch<ApiSuccess<Banner>>(`/banners/${id}`, payload);
  return unwrap(res);
}

/**
 * Manda a sequência inteira do espaço, não uma posição por vez: mover um card
 * muda a posição de todos, e item a item deixaria a rotação embaralhada no
 * meio do caminho.
 */
export async function reorderBanners(slot: string, ids: number[]) {
  const res = await http.put<ApiSuccess<{ banners: Banner[] }>>('/banners/ordem', {
    slot,
    ids,
  });
  return unwrap(res).banners;
}

export async function deleteBanner(id: number) {
  const res = await http.delete<ApiSuccess<{ id: number; removido: boolean }>>(
    `/banners/${id}`,
  );
  return unwrap(res);
}

/* ── Configurações da vitrine ────────────────────────────────────────── */

export type ArquivoConfig = {
  /** Endereço estável na própria API; a URL do bucket expira em 1h. */
  url: string;
  mime: string | null;
  /** Muda a cada upload — serve de cache-buster no browser. */
  versao: number;
} | null;

export type Settings = {
  /** Marca do cabeçalho (fundo claro). */
  logo: ArquivoConfig;
  /** Marca do rodapé (fundo escuro). Vazia = herda a do cabeçalho. */
  logo_rodape: ArquivoConfig;
  /** O que o rodapé usa de fato, com o fallback já resolvido pela API. */
  logo_rodape_efetivo: ArquivoConfig;
  /** Faixa no topo do Excel do agente de orçamento. */
  cabecalho_orcamento: ArquivoConfig;
  /** Ícone da aba do navegador. */
  favicon: ArquivoConfig;
  /** Recursos liberados na licença da instância; nulo = todos ligados. */
  recursos?: Record<string, boolean> | null;
  /** Nome e cores da instância; nulo = padrão do código (Social). */
  marca?: {
    nome: string | null;
    slogan: string | null;
    descricao: string | null;
    cor_primaria: string | null;
    cor_escura: string | null;
    telefone: string | null;
  };
};

/** Slug de cada arquivo configurável — bate com `settings.catalog.ts` na API. */
export type SettingSlug = 'logo' | 'logo-rodape' | 'cabecalho-orcamento' | 'favicon';

export async function getSettings() {
  const res = await http.get<ApiSuccess<Settings>>('/settings');
  return unwrap(res);
}

export async function uploadSettingFile(slug: SettingSlug, arquivo: File) {
  const form = new FormData();
  form.append('arquivo', arquivo);
  const res = await http.put<ApiSuccess<Settings>>(`/settings/${slug}`, form, MULTIPART);
  return unwrap(res);
}

export async function removeSettingFile(slug: SettingSlug) {
  const res = await http.delete<ApiSuccess<Settings>>(`/settings/${slug}`);
  return unwrap(res);
}

/** Um campo de texto configurável, com o valor atual. */
export type SettingTexto = {
  chave: string;
  nome: string;
  valor: string;
  /** Só nos campos de contato: define o `<input type>` e o limite. */
  tipo?: string;
  max?: number;
  ajuda?: string;
  /** Só nas redes: o identificador usado no rodapé do front. */
  id?: string;
};

export type SettingsTextos = {
  contato: SettingTexto[];
  sociais: SettingTexto[];
  /** Ausente em API antiga. */
  marca?: SettingTexto[];
};

export async function getSettingsTexts() {
  const res = await http.get<ApiSuccess<SettingsTextos>>('/settings/textos');
  return unwrap(res);
}

/**
 * Grava o formulário inteiro de uma vez — a API aceita um mapa
 * `chave -> valor`. Valor vazio apaga o ajuste em vez de gravar string vazia,
 * que é o que faz o campo sumir do rodapé.
 */
export async function saveSettingsTexts(valores: Record<string, string>) {
  const res = await http.patch<ApiSuccess<Settings>>('/settings', { valores });
  return unwrap(res);
}

/** Agente de orçamento. A chave nunca volta inteira: só o final. */
export type AgenteConfig = {
  modelo: string | null;
  chave_configurada: boolean;
  chave_final: string | null;
};

export async function getAgenteConfig() {
  const res = await http.get<ApiSuccess<AgenteConfig>>('/settings/agente');
  return unwrap(res);
}

/** `chave` vazia mantém a gravada. */
export async function saveAgenteConfig(dados: { chave?: string; modelo: string }) {
  const res = await http.patch<ApiSuccess<AgenteConfig>>('/settings/agente', dados);
  return unwrap(res);
}

/** Servidor de e-mail. A senha nunca volta: só se está gravada. */
export type SmtpConfig = {
  host: string | null;
  porta: number;
  usuario: string | null;
  remetente_email: string | null;
  remetente_nome: string;
  senha_configurada: boolean;
  /** `env` = valendo o .env do servidor; `painel` = gravado aqui. */
  origem: 'painel' | 'env' | null;
};

export type SalvarSmtp = {
  host?: string;
  porta?: number;
  usuario?: string;
  /** Vazia mantém a gravada. */
  senha?: string;
  remetente_email?: string;
  remetente_nome?: string;
};

/** `principal` = Resend; `reserva` = SendPulse, usado quando o principal falha. */
export type ServidorSmtp = 'principal' | 'reserva';

const rotaSmtp = (servidor: ServidorSmtp) =>
  servidor === 'reserva' ? '/settings/smtp-reserva' : '/settings/smtp';

export async function getSmtpConfig(servidor: ServidorSmtp = 'principal') {
  const res = await http.get<ApiSuccess<SmtpConfig>>(rotaSmtp(servidor));
  return unwrap(res);
}

export async function saveSmtpConfig(dados: SalvarSmtp, servidor: ServidorSmtp = 'principal') {
  const res = await http.patch<ApiSuccess<SmtpConfig>>(rotaSmtp(servidor), dados);
  return unwrap(res);
}

/** Qual servidor envia primeiro; o outro só se ele falhar. */
export async function getSmtpOrdem() {
  const res = await http.get<ApiSuccess<{ primeiro: ServidorSmtp }>>('/settings/smtp-ordem');
  return unwrap(res);
}

export async function saveSmtpOrdem(primeiro: ServidorSmtp) {
  const res = await http.patch<ApiSuccess<{ primeiro: ServidorSmtp }>>('/settings/smtp-ordem', {
    primeiro,
  });
  return unwrap(res);
}

/** Bloqueio de códigos seguidos para o mesmo e-mail. */
export type BloqueioEmail = { ativo: boolean; minutos: number };

export async function getBloqueioEmail() {
  const res = await http.get<ApiSuccess<BloqueioEmail>>('/settings/email-bloqueio');
  return unwrap(res);
}

export async function saveBloqueioEmail(dados: BloqueioEmail) {
  const res = await http.patch<ApiSuccess<BloqueioEmail>>('/settings/email-bloqueio', dados);
  return unwrap(res);
}

export async function testSmtp(email: string, servidor: ServidorSmtp = 'principal') {
  const res = await http.post<ApiSuccess<{ enviado: boolean }>>('/settings/smtp/teste', {
    email,
    servidor,
  });
  return unwrap(res);
}

/**
 * Empresa padrão do ERP. A conexão é a da API Gateway (`/settings/erp/gateway`);
 * a conexão antiga (URL, usuário e senha) saiu.
 */
export type ErpConfig = {
  codemp: number | null;
};

export type SalvarErp = {
  codemp: number | null;
};

/** Resultado do teste de conexão (API Gateway). */
export type TesteErp = {
  ok: boolean;
  empresa: { codemp: number; nome: string | null } | null;
  erro: string | null;
};

export async function getErpConfig() {
  const res = await http.get<ApiSuccess<ErpConfig>>('/settings/erp');
  return unwrap(res);
}

export async function saveErpConfig(dados: SalvarErp) {
  const res = await http.patch<ApiSuccess<ErpConfig>>('/settings/erp', dados);
  return unwrap(res);
}

/** Credenciais da API Gateway (REST) do Sankhya e nota modelo do pedido. */
export type GatewayConfig = {
  configurado: boolean;
  ambiente: 'sandbox' | 'producao' | null;
  client_id: string | null;
  client_secret_configurado: boolean;
  x_token_configurado: boolean;
  /** Nro. único do Modelo de Notas e Pedidos usado ao incluir pedido. */
  nota_modelo: number | null;
};

export type SalvarGateway = {
  clientId?: string;
  clientSecret?: string;
  xToken?: string;
  ambiente?: 'sandbox' | 'producao';
  confirmar?: string;
  notaModelo?: number | null;
};

export async function getGatewayConfig() {
  const res = await http.get<ApiSuccess<GatewayConfig>>('/settings/erp/gateway');
  return unwrap(res);
}

/** Credencial nova: a API faz um login de teste no Gateway antes de gravar. */
export async function saveGatewayConfig(dados: SalvarGateway) {
  const res = await http.patch<ApiSuccess<GatewayConfig>>('/settings/erp/gateway', dados);
  return unwrap(res);
}

export async function testGateway() {
  const res = await http.post<ApiSuccess<TesteErp>>('/settings/erp/gateway/teste');
  return unwrap(res);
}

/** Integração de armazenamento S3 (Silo, MinIO, AWS, R2…). */
export type ArmazenamentoConfig = {
  /** `painel` = gravado aqui; `env` = valendo o .env do servidor. */
  origem: 'painel' | 'env' | null;
  endpoint: string | null;
  regiao: string;
  path_style: boolean;
  access_key: string | null;
  secret_configurada: boolean;
  bucket_produtos: string;
  prefixo_produtos: string;
  url_publica_produtos: string | null;
  exemplo_foto: string | null;
};

export type SalvarArmazenamento = {
  endpoint: string;
  regiao: string;
  path_style: boolean;
  access_key: string;
  /** Vazio mantém a gravada. */
  secret_key?: string;
  bucket_produtos: string;
  prefixo_produtos: string;
  url_publica_produtos: string;
};

export type TesteArmazenamento = {
  ok: boolean;
  url: string | null;
  etapas: { etapa: string; ok: boolean; detalhe?: string }[];
};

export async function getArmazenamentoConfig() {
  const res = await http.get<ApiSuccess<ArmazenamentoConfig>>('/settings/armazenamento');
  return unwrap(res);
}

export async function saveArmazenamentoConfig(dados: SalvarArmazenamento) {
  const res = await http.patch<ApiSuccess<ArmazenamentoConfig>>('/settings/armazenamento', dados);
  return unwrap(res);
}

/** Envia uma foto de teste, abre o link sem login e apaga. */
export async function testArmazenamento() {
  const res = await http.post<ApiSuccess<TesteArmazenamento>>('/settings/armazenamento/teste');
  return unwrap(res);
}

export type StatusCopiaFotos = {
  rodando: boolean;
  iniciado_em: string | null;
  terminado_em: string | null;
  completa: boolean;
  analisadas: number;
  pendentes: number;
  copiadas: number;
  invalidas: number;
  erro: string | null;
};

export type FotosErp = {
  ativo: boolean;
  /** Endereço do ERP em vigor; as fotos copiadas contam só as dele. */
  erp: string | null;
  total_copiadas: number;
  ultima: StatusCopiaFotos;
};

export async function getFotosErp() {
  const res = await http.get<ApiSuccess<FotosErp>>('/product-images/erp');
  return unwrap(res);
}

export async function saveFotosErp(ativo: boolean) {
  const res = await http.patch<ApiSuccess<FotosErp>>('/product-images/erp', { ativo });
  return unwrap(res);
}

export async function copiarFotosErp() {
  const res = await http.post<ApiSuccess<FotosErp>>('/product-images/erp/sync');
  return unwrap(res);
}

/** Atualização obrigatória do app de vendas. */
export type AppVersaoConfig = {
  versao_minima: string | null;
  versao_atual: string | null;
  loja_url: string | null;
  mensagem: string | null;
  forcar: boolean;
};

export async function getAppVersaoConfig() {
  const res = await http.get<ApiSuccess<AppVersaoConfig>>('/settings/app-versao');
  return unwrap(res);
}

export async function saveAppVersaoConfig(dados: {
  versao_minima: string;
  versao_atual: string;
  loja_url: string;
  mensagem: string;
  forcar: boolean;
}) {
  const res = await http.patch<ApiSuccess<AppVersaoConfig>>('/settings/app-versao', dados);
  return unwrap(res);
}

/** De onde veio cada credencial do Mercado Pago: painel (Postgres), `.env` ou ausente. */
export type OrigemConfigMercadoPago = 'painel' | 'env' | null;

/** Modo operacional do Mercado Pago no painel (nesta versão só `'teste'` funciona). */
export type ModoMercadoPago = 'teste' | 'producao';

/** Configuração do Mercado Pago (PR #93). Segredos nunca voltam em claro. */
export type MercadoPagoConfig = {
  ativo: boolean;
  modo: ModoMercadoPago;
  cnpj_teste: string | null;
  teste_access_token_configurado: boolean;
  teste_access_token_final: string | null;
  teste_public_key: string | null;
  teste_webhook_secret_configurado: boolean;
  teste_webhook_secret_final: string | null;
  access_token_configurado: boolean;
  access_token_final: string | null;
  access_token_origem: OrigemConfigMercadoPago;
  public_key: string | null;
  public_key_origem: OrigemConfigMercadoPago;
  webhook_secret_configurado: boolean;
  webhook_secret_final: string | null;
  webhook_secret_origem: OrigemConfigMercadoPago;
  codtipvenda_cartao: number | null;
  codtipvenda_pix: number | null;
  codtipvenda_boleto: number | null;
  meios_disponiveis: {
    cartao: boolean;
    pix: boolean;
    boleto: boolean;
  };
};

/** Payload aceito por `PATCH /api/settings/mercadopago` (`SalvarMercadoPagoDto`, PR #93). */
export type SalvarMercadoPago = {
  ativo?: boolean;
  /** Nesta versão só `'teste'` é aceito (API recusa `'producao'` com 409). */
  modo?: 'teste';
  /** 14 dígitos ou null (`vazio = ninguém vê`). */
  cnpj_teste?: string | null;
  /** Vazio/ausente mantém o valor salvo. */
  teste_access_token?: string;
  limpar_teste_access_token?: boolean;
  teste_public_key?: string | null;
  /** Vazio/ausente mantém o valor salvo. */
  teste_webhook_secret?: string;
  limpar_teste_webhook_secret?: boolean;
  /** Vazio/ausente mantém o valor salvo. */
  access_token?: string;
  limpar_access_token?: boolean;
  public_key?: string | null;
  /** Vazio/ausente mantém o valor salvo. */
  webhook_secret?: string;
  limpar_webhook_secret?: boolean;
  /** Null desliga o meio. */
  codtipvenda_cartao?: number | null;
  codtipvenda_pix?: number | null;
  codtipvenda_boleto?: number | null;
};

export async function getMercadoPagoConfig() {
  const res = await http.get<ApiSuccess<MercadoPagoConfig>>('/settings/mercadopago');
  return unwrap(res);
}

export async function saveMercadoPagoConfig(dados: SalvarMercadoPago) {
  const res = await http.patch<ApiSuccess<MercadoPagoConfig>>('/settings/mercadopago', dados);
  return unwrap(res);
}

/**
 * Monta dinamicamente a URL pública do webhook do Mercado Pago
 * (`POST /api/webhooks/mercadopago`, PR #93) usando a base já configurada
 * no cliente HTTP do admin — sem inventar host.
 */
export function mercadoPagoWebhookUrl(
  baseUrl: string = http.defaults.baseURL ?? '/api',
  origin?: string,
): string {
  const limpa = baseUrl.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(limpa)) {
    return limpa.endsWith('/api')
      ? `${limpa}/webhooks/mercadopago`
      : `${limpa}/api/webhooks/mercadopago`;
  }
  const caminho = limpa
    ? limpa.startsWith('/')
      ? limpa
      : `/${limpa}`
    : '/api';
  const sufixo = caminho.endsWith('/api')
    ? `${caminho}/webhooks/mercadopago`
    : `${caminho}/api/webhooks/mercadopago`;
  const origemResolvida =
    origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
  const origemLimpa = origemResolvida.replace(/\/+$/, '');
  return origemLimpa ? `${origemLimpa}${sufixo}` : sufixo;
}

export async function getAgenteModelos() {
  const res = await http.get<ApiSuccess<{ modelos: { id: string; nome: string }[] }>>(
    '/orcamento-agente/modelos',
  );
  return unwrap(res).modelos;
}

/* ── Newsletter (mailing) ────────────────────────────────────────────── */

export type Inscrito = {
  id: number;
  nome: string | null;
  email: string;
  origem: string;
  /** Falso quando a pessoa pediu para sair. A linha não é apagada. */
  ativo: boolean;
  created_at: string;
};

export type Mailing = {
  total: number;
  ativos: number;
  inscritos: Inscrito[];
};

export async function listMailing(params?: { busca?: string; limit?: number }) {
  const res = await http.get<ApiSuccess<Mailing>>('/newsletter', { params });
  return unwrap(res);
}

export type PedidoExclusao = {
  id: number;
  cnpj: string;
  email: string;
  responsavel: string;
  concluido_em: string | null;
  created_at: string;
};

export async function listExclusoes() {
  const res = await http.get<ApiSuccess<PedidoExclusao[]>>('/exclusao-dados');
  return unwrap(res);
}

export async function concluirExclusao(id: number) {
  const res = await http.patch<ApiSuccess<PedidoExclusao>>(`/exclusao-dados/${id}/concluir`);
  return unwrap(res);
}

export type PaginaResumo = {
  id: number;
  slug: string;
  titulo: string;
  publicada: boolean;
  created_at: string;
  updated_at: string;
};

export type Pagina = PaginaResumo & { conteudo: string };

export type SalvarPagina = { slug: string; titulo: string; conteudo: string; publicada: boolean };

export async function listPaginas() {
  const res = await http.get<ApiSuccess<PaginaResumo[]>>('/paginas');
  return unwrap(res);
}

export async function getPagina(id: number) {
  const res = await http.get<ApiSuccess<Pagina>>(`/paginas/${id}`);
  return unwrap(res);
}

export async function criarPagina(dados: SalvarPagina) {
  const res = await http.post<ApiSuccess<Pagina>>('/paginas', dados);
  return unwrap(res);
}

export async function atualizarPagina(id: number, dados: SalvarPagina) {
  const res = await http.patch<ApiSuccess<Pagina>>(`/paginas/${id}`, dados);
  return unwrap(res);
}

export async function removerPagina(id: number) {
  await http.delete(`/paginas/${id}`);
}

/** Vendedor do ERP espelhado pela API Gateway do Sankhya. */
export type VendedorErp = {
  codvend: number;
  nome: string;
  ativo: boolean;
  tipo: number | null;
  email: string | null;
  codemp: number | null;
  nome_empresa: string | null;
  codparc: number | null;
  nome_parceiro: string | null;
  nome_gerente: string | null;
  nome_cencus: string | null;
  nome_regiao: string | null;
  codusu: number | null;
  nome_usuario: string | null;
  email_usuario: string | null;
  /** O Gateway não devolveu este vendedor; dados vieram do usuário do Sankhya. */
  erro_leitura: string | null;
  removido_no_erp: boolean;
  sincronizado_em: string;
};

export type SituacaoVendedor = 'ativos' | 'inativos' | 'aviso' | 'removidos' | 'todos';

export type SincronizacaoVendedores = {
  configurado: boolean;
  total: number;
  ativos: number;
  avisos: number;
  removidos: number;
  ultima_completa: string | null;
  ultima: {
    rodando: boolean;
    tipo: 'completa' | 'alteracoes' | null;
    caminho: 'lista' | 'usuarios' | null;
    iniciado_em: string | null;
    terminado_em: string | null;
    lidos: number;
    ilegiveis: number;
    removidos: number;
    erro: string | null;
  };
};

export async function listVendedoresErp(params: { busca?: string; situacao?: SituacaoVendedor }) {
  const res = await http.get<ApiSuccess<VendedorErp[]>>('/erp/vendedores', { params });
  return unwrap(res);
}

export async function getSincronizacaoVendedores() {
  const res = await http.get<ApiSuccess<SincronizacaoVendedores>>('/erp/vendedores/sincronizacao');
  return unwrap(res);
}

/** Começa em segundo plano; `completa` força a carga completa. */
export async function sincronizarVendedores(completa = false) {
  const res = await http.post<ApiSuccess<SincronizacaoVendedores>>(
    '/erp/vendedores/sincronizacao',
    { completa },
  );
  return unwrap(res);
}

/**
 * Carteira dos vendedores: quem tem "vê todos" marcado no painel. A carteira
 * em si é a do ERP (vendedor ou assessor do cliente; promotor vê todos).
 */
export type CarteiraVendedores = {
  /** true com a API Gateway configurada: clientes lidos por ela. */
  em_uso: boolean;
  todos_clientes: number[];
};

export async function getCarteiraVendedores() {
  const res = await http.get<ApiSuccess<CarteiraVendedores>>('/erp/carteira');
  return unwrap(res);
}

export async function definirCarteiraVendedor(codvend: number, todosClientes: boolean) {
  const res = await http.put<ApiSuccess<{ codvend: number; todos_clientes: boolean }>>(
    `/erp/carteira/${codvend}`,
    { todos_clientes: todosClientes },
  );
  return unwrap(res);
}

/** Acesso do vendedor ao B2B (conta própria, por convite). */
export type AcessoVendedor = {
  codvend: number;
  situacao: 'sem_acesso' | 'convidado' | 'ativo' | 'desativado';
  email: string | null;
  convite_expira_em: string | null;
};

export async function listAcessosVendedores() {
  const res = await http.get<ApiSuccess<AcessoVendedor[]>>('/vendedores/acessos');
  return unwrap(res);
}

/** Envia ou reenvia o convite; um link novo invalida o anterior. */
export async function convidarVendedor(codvend: number, email: string) {
  const res = await http.post<ApiSuccess<AcessoVendedor>>(`/vendedores/${codvend}/convite`, { email });
  return unwrap(res);
}

export async function desativarVendedor(codvend: number) {
  const res = await http.post<ApiSuccess<AcessoVendedor>>(`/vendedores/${codvend}/desativar`);
  return unwrap(res);
}

export async function reativarVendedor(codvend: number) {
  const res = await http.post<ApiSuccess<AcessoVendedor>>(`/vendedores/${codvend}/reativar`);
  return unwrap(res);
}

/* ── Frete (Sankhya) ───────────────────────────────────────────────── */

/** Rota de uma tabela de cálculo de frete do Sankhya (TGFRCF), só leitura. */
export type RotaFreteErp = {
  codevento: number;
  evento: string | null;
  codcidorig: number | null;
  cidade_origem: string | null;
  uforig: number | null;
  codciddest: number | null;
  cidade_destino: string | null;
  ufdest: number | null;
  codregdest: number | null;
  codparcdest: number | null;
  obrigatorio: boolean;
  valor: number | null;
  percentual: number;
  vlrmin: number;
  formula: string | null;
  prazo: string | null;
  via: string | null;
};

/** Tabela para cálculo de frete do Sankhya (TGFCFR), com transportadoras e rotas. */
export type TabelaFreteErp = {
  nucfr: number;
  descricao: string;
  observacao: string | null;
  transportadoras: { codparc: number; nome: string | null; ativo: boolean }[];
  regioes: { codreg: number; nome: string | null; cidades: number[] }[];
  rotas: RotaFreteErp[];
};

export async function listTabelasFreteErp() {
  const res = await http.get<ApiSuccess<{ tabelas: TabelaFreteErp[] }>>('/carriers/tabelas-erp');
  return unwrap(res);
}

/* ── Frete: configuração, frete próprio e simulador ─────────────────── */

export type ConectorFreteId = 'melhor_envio' | 'superfrete';

/** Conector de cotação de pacotes (Melhor Envio, SuperFrete). */
export type ConfigConectorFrete = {
  id: ConectorFreteId;
  ativo: boolean;
  servicos: string;
  ajustePct: number;
  prazoExtra: number;
  pesoMax: number;
  caixa: { altura: number; largura: number; comprimento: number };
  mapa: { empresa: string; codparctransp: number }[];
  codparcPadrao: number | null;
};

/** Como o B2B decide o frete (ver FreteConfigService na API). */
export type ConfigFrete = {
  sankhya: boolean;
  rotaSemFormula: 'percentual' | 'valor';
  simulacaoErp: boolean;
  proprio: 'reserva' | 'sempre' | 'desligado';
  conectores: ConfigConectorFrete[];
  retirada: { ativo: boolean; descricao: string };
  aCombinar: { ativo: boolean; quando: 'sem_opcao' | 'sempre'; descricao: string };
  /** Produto sem peso bruto: líquido, senão o do grupo, senão o padrão (kg por unidade). */
  peso: {
    porGrupo: { codgrupoprod: number; peso: number }[];
    padrao: number | null;
    acrescimoEstimadoPct: number;
  };
};

/** Produto do espelho sem peso bruto (ou com medidas incompletas) no cadastro do ERP. */
export type ProdutoSemPeso = {
  codprod: number;
  descrprod: string | null;
  referencia: string | null;
  marca: string | null;
  codgrupoprod: number | null;
  grupo: string | null;
  pesobruto: number | null;
  pesoliq: number | null;
  altura: number | null;
  largura: number | null;
  espessura: number | null;
};

export type ResumoSemPeso = {
  lidos: number;
  pendentes: number;
  sem_peso: number;
  sem_medidas: number;
  total: number;
  pagina: number;
  por_pagina: number;
  itens: ProdutoSemPeso[];
};

export type FiltroSemPeso = {
  filtro?: 'sem_peso' | 'sem_medidas';
  grupo?: number;
  busca?: string;
  pagina?: number;
  por_pagina?: number;
};

export async function listProdutosSemPeso(f: FiltroSemPeso = {}) {
  const res = await http.get<ApiSuccess<ResumoSemPeso>>('/carriers/frete/produtos-sem-peso', { params: f });
  return unwrap(res);
}

export type CampoMedida = 'pesobruto' | 'pesoliq' | 'altura' | 'largura' | 'espessura';
export type ValoresMedida = Partial<Record<CampoMedida, number | null>>;

/**
 * Grava peso (kg) e medidas (mm) no cadastro do produto do Sankhya.
 * `anteriores` são os valores que a tela mostrava: se o ERP mudou, a API
 * recusa (409) sem gravar por cima.
 */
export async function gravarMedidasProduto(
  codprod: number,
  valores: ValoresMedida,
  anteriores: ValoresMedida,
) {
  const res = await http.put<ApiSuccess<{ alterado: boolean; produto: ProdutoSemPeso | null }>>(
    `/carriers/frete/produtos/${codprod}/medidas`,
    { valores, anteriores },
  );
  return unwrap(res);
}

/** Token do conector no servidor (o valor nunca vem). */
export type StatusConectorFrete = { id: ConectorFreteId; configurado: boolean; ambiente: 'sandbox' | 'producao' };

/** Empresa vendedora do B2B e o CEP do cadastro dela no ERP (origem dos conectores). */
export type OrigemFrete = { codemp: number; nome: string | null; cep: string | null; encontrada: boolean };

export async function getOrigemFrete() {
  const res = await http.get<ApiSuccess<OrigemFrete>>('/carriers/frete/origem');
  return unwrap(res);
}

export async function getConectoresFrete() {
  const res = await http.get<ApiSuccess<StatusConectorFrete[]>>('/carriers/frete/conectores');
  return unwrap(res);
}

/** Regra do frete próprio do B2B (frete_regras). */
export type RegraFreteB2b = {
  id: number;
  codparctransp: number;
  transportadora: string | null;
  descricao: string | null;
  modalidade: string | null;
  coduf: number | null;
  codcid: number | null;
  cep_ini: string | null;
  cep_fim: string | null;
  valor_min: number;
  valor_max: number | null;
  peso_min: number;
  peso_max: number | null;
  valor_fixo: number;
  percentual: number;
  valor_kg: number;
  pedagio_100kg: number;
  minimo: number;
  gratis_acima: number | null;
  prazo_dias: number | null;
  prioridade: number;
  padrao: boolean;
  ativo: boolean;
};

export type SalvarRegraFreteB2b = Omit<RegraFreteB2b, 'id' | 'transportadora'>;

/** Opção de entrega de `/carriers/opcoes` e do simulador. */
export type OpcaoFrete = {
  codparc: number;
  nome: string;
  descricao: string | null;
  tipo: string | null;
  vlrfrete: number;
  cif_fob: string;
  minimo_cif: number;
  padrao: boolean;
  nucfr: number | null;
  prazo: string | null;
  calculo: string;
  origem: 'sankhya' | 'sankhya_erp' | 'proprio' | 'conector' | 'retirada' | 'a_combinar';
  regra_id?: number;
  conector?: ConectorFreteId;
  servico?: string;
};

export type CotacaoConectorFrete = {
  servico_id: number;
  servico: string;
  empresa: string;
  valor: number | null;
  prazo_dias: number | null;
  erro: string | null;
};

export type SimulacaoFrete = {
  config: ConfigFrete;
  destino: { codparc: number; codcid: number; coduf: number; cep: string | null } | null;
  sankhya_erp: { usado: boolean; ok: boolean; erro: string | null; opcoes: OpcaoFrete[] } | null;
  sankhya: { usado: boolean; opcoes: OpcaoFrete[]; avisos: string[] } | null;
  proprio: { usado: boolean; opcoes: OpcaoFrete[] } | null;
  volumes: {
    peso: number;
    sem_peso: number[];
    produtos: number;
    /** Produtos sem peso bruto, com o peso estimado e de onde veio. */
    estimados?: { codprod: number; fonte: 'liquido' | 'grupo' | 'padrao'; peso: number }[];
  } | null;
  conectores: {
    id: ConectorFreteId;
    /** CEP da empresa vendedora, de onde sai o pacote. */
    cep_origem?: string | null;
    usado: boolean;
    erro: string | null;
    cotacoes: CotacaoConectorFrete[];
    opcoes: OpcaoFrete[];
  }[];
  opcoes: OpcaoFrete[];
};

export type SimularFrete = {
  codparc: number;
  total: number;
  peso?: number;
  /** `codprod:qtd[:codvol]` separados por vírgula. */
  itens?: string;
  codcid?: number;
  nunota?: number;
};

export async function getConfigFrete() {
  const res = await http.get<ApiSuccess<ConfigFrete>>('/carriers/frete/config');
  return unwrap(res);
}

export async function salvarConfigFrete(c: Partial<ConfigFrete>) {
  const res = await http.put<ApiSuccess<ConfigFrete>>('/carriers/frete/config', c);
  return unwrap(res);
}

export async function listRegrasFreteB2b() {
  const res = await http.get<ApiSuccess<RegraFreteB2b[]>>('/carriers/frete/regras');
  return unwrap(res);
}

export async function criarRegraFreteB2b(r: SalvarRegraFreteB2b) {
  const res = await http.post<ApiSuccess<RegraFreteB2b>>('/carriers/frete/regras', r);
  return unwrap(res);
}

export async function alterarRegraFreteB2b(id: number, r: SalvarRegraFreteB2b) {
  const res = await http.put<ApiSuccess<RegraFreteB2b>>(`/carriers/frete/regras/${id}`, r);
  return unwrap(res);
}

export async function removerRegraFreteB2b(id: number) {
  const res = await http.delete<ApiSuccess<{ removida: boolean; id: number }>>(`/carriers/frete/regras/${id}`);
  return unwrap(res);
}

export async function simularFrete(p: SimularFrete) {
  const res = await http.post<ApiSuccess<SimulacaoFrete>>('/carriers/frete/simular', p);
  return unwrap(res);
}

export type Transportadora = {
  codparc: number;
  nomeparc: string;
  razaosocial: string | null;
  cgc_cpf: string | null;
};

/** Endereço do CEP com as chaves do ERP (codcid null quando o ERP não conhece o CEP). */
export type EnderecoCep = {
  cep: string;
  codend: number | null;
  codbai: number | null;
  codcid: number | null;
  logradouro: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
};

export async function buscarTransportadoras(search: string, limit = 20) {
  const res = await http.get<ApiSuccess<Transportadora[]>>('/carriers', {
    params: { search, limit },
  });
  return unwrap(res);
}

export async function buscarCep(cep: string) {
  const res = await http.get<ApiSuccess<EnderecoCep>>(
    `/customers/cep/${encodeURIComponent(cep.replace(/\D/g, ''))}`,
  );
  return unwrap(res);
}

/* ── Metas dos vendedores (Metas Simplificadas do Sankhya) ─────────── */

export type MetaMes = {
  /** 0 = sem meta. */
  valor: number;
  /** Fatia do vendedor na meta do mês (0 a 100), como está no Sankhya. */
  percentual: number;
  /** Falso = dividida em várias linhas no Sankhya; só se altera por lá. */
  editavel: boolean;
};

export type MetasAno = {
  ano: number;
  /** Primeiro mês que aceita alteração (1 a 12); 13 = só consulta. */
  primeiro_mes_editavel: number;
  /** `meses[0]` é janeiro. Só quem tem alguma linha no ano. */
  vendedores: { codvend: number; meses: MetaMes[] }[];
};

/** `anterior` é o valor que a tela mostrava; valor zero tira a meta. */
export type AlteracaoMeta = { codvend: number; mes: number; valor: number; anterior: number };

export async function listMetas(ano: number) {
  return unwrap(await http.get<ApiSuccess<MetasAno>>(`/dashboard/metas/${ano}`));
}

/** Grava no Sankhya e devolve o ano relido de lá. */
export async function salvarMetas(p: { ano: number; metas: AlteracaoMeta[] }) {
  return unwrap(await http.put<ApiSuccess<MetasAno>>(`/dashboard/metas/${p.ano}`, { metas: p.metas }));
}

/* ── Início: indicadores da empresa ───────────────────────────────── */

export type Periodo = { de: string; ate: string };
export type AvisoInicio = {
  tipo: 'acesso_indevido' | 'sincronizacao' | 'sem_peso' | 'gateway';
  quantidade: number;
  detalhe: string | null;
};
export type InicioGeral = {
  usuarios: { total: number; ativos: number; empresas: number };
  vendedores: { ativos: number; total: number; com_acesso: number };
  avisos: AvisoInicio[];
};
export type TotalPedidos = { quantidade: number; valor: number; a_confirmar: number };
export type TotaisInicio = {
  vendas: { valor: number; notas: number; devolucoes: number; ticket: number };
  pedidos: { b2b: TotalPedidos; todos: TotalPedidos };
};
export type ItemRanking = { codigo: number; nome: string; valor: number; quantidade: number };
export type InicioVendas = {
  periodo: Periodo;
  anterior: Periodo;
  atual: TotaisInicio;
  antes: TotaisInicio;
  ranking_vendedores: ItemRanking[];
  lido_em: string;
};
export type InicioProdutos = {
  periodo: Periodo;
  produtos: ItemRanking[];
  servicos: ItemRanking[];
  lido_em: string;
};

export async function getInicioGeral() {
  return unwrap(await http.get<ApiSuccess<InicioGeral>>('/dashboard/inicio/geral'));
}

export async function getInicioVendas(params: Periodo) {
  return unwrap(await http.get<ApiSuccess<InicioVendas>>('/dashboard/inicio/vendas', { params }));
}

export async function getInicioProdutos(params: Periodo) {
  return unwrap(await http.get<ApiSuccess<InicioProdutos>>('/dashboard/inicio/produtos', { params }));
}

/* ── Catálogo do ERP: espelho de produtos e locais de venda ────────── */

export type StatusEspelho = {
  rodando: boolean;
  tipo: 'completa' | 'alteracoes' | 'escopo' | null;
  iniciado_em: string | null;
  terminado_em: string | null;
  lidos: number;
  gravados: number;
  removidos: number;
  erro: string | null;
};

export type EspelhoProdutos = {
  configurado: boolean;
  produtos: number;
  estoque: number;
  ultima_completa: string | null;
  ultimo_estoque: string | null;
  ultima: StatusEspelho | null;
  ultima_estoque: StatusEspelho | null;
};

export type LocaisVenda = { todos: boolean; locais: number[] };

export async function getEspelhoProdutos() {
  const res = await http.get<ApiSuccess<EspelhoProdutos>>('/erp/catalogo/espelho');
  return unwrap(res);
}

export async function sincronizarEspelho(opcoes: { completa?: boolean; estoque?: boolean; codprod?: number; codgrupoprod?: number; marca?: string } = {}) {
  const res = await http.post<ApiSuccess<EspelhoProdutos>>('/erp/catalogo/espelho', opcoes);
  return unwrap(res);
}

export async function getLocaisVenda() {
  const res = await http.get<ApiSuccess<LocaisVenda>>('/erp/catalogo/locais-venda');
  return unwrap(res);
}

export async function salvarLocaisVenda(locais: number[]) {
  const res = await http.put<ApiSuccess<LocaisVenda>>('/erp/catalogo/locais-venda', { locais });
  return unwrap(res);
}
