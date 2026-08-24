#!/usr/bin/env node
/** One-off: catálogo Fit + preço SNK_PRECO (mesma lógica da API B2B). */
const CODEMP = Number(process.env.CODEMP || 1);
const CODTAB = Number(process.env.CODTAB || 0);

const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 120_000);

async function fetchWithTimeout(url, options = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}
function codigosFabricante(notas) {
  if (!notas) return [];
  const tokens = String(notas)
    .split(/[\s/;,\r\n]+/)
    .map((t) => t.trim().toUpperCase())
    .filter(
      (t) =>
        /^[A-Z0-9.-]{5,20}$/.test(t) &&
        /[0-9]/.test(t) &&
        (/[A-Z]/.test(t) || t.replace(/\D/g, '').length >= 7),
    );
  return [...new Set(tokens)];
}

async function sankhyaLogin() {
  const url = process.env.API_SANKHYA_URL;
  const body = {
    serviceName: 'MobileLoginSP.login',
    requestBody: {
      NOMUSU: { $: process.env.SANKHYA_USERNAME },
      INTERNO: { $: process.env.SANKHYA_PASSWORD },
      KEEPCONNECTED: { $: 'S' },
    },
  };
  const r = await fetchWithTimeout(`${url}?serviceName=MobileLoginSP.login&outputType=json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  const session = data?.responseBody?.jsessionid?.$;
  if (!session) {
    throw new Error(`Sankhya login failed: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return session;
}

async function sankhyaQuery(sql, session) {
  const url = process.env.API_SANKHYA_URL;
  const body = {
    serviceName: 'DbExplorerSP.executeQuery',
    requestBody: { sql },
  };
  const r = await fetchWithTimeout(
    `${url}?serviceName=DbExplorerSP.executeQuery&outputType=json&sessionId=${session}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=UTF-8',
        Cookie: `JSESSIONID=${session}`,
        JSESSIONID: session,
      },
      body: JSON.stringify(body),
    },
  );
  const data = await r.json();
  if (data?.status !== '1') {
    const msg = data?.statusMessage || JSON.stringify(data).slice(0, 300);
    throw new Error(msg || 'query failed');
  }
  const rows = data?.responseBody?.rows ?? [];
  const fields = (data.responseBody.fieldsMetadata ?? []).map((f) =>
    String(f?.name ?? '').toLowerCase(),
  );
  return rows.map((row) => {
    const o = {};
    (row ?? []).forEach((val, i) => {
      o[fields[i]] = val ?? null;
    });
    return o;
  });
}

function sqlString(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}
function sqlInt(n) {
  return String(Math.trunc(Number(n)));
}

async function findProdutosPorGrupos(grupos, codemp, session) {
  const comCodigos = grupos.filter((g) => g.codigos.length > 0);
  if (!comCodigos.length) return [];

  const chunkSize = 15;
  const out = [];
  for (let i = 0; i < comCodigos.length; i += chunkSize) {
    const slice = comCodigos.slice(i, i + chunkSize);
    const rows = await findProdutosPorGruposChunk(slice, codemp, session);
    out.push(...rows);
  }
  return out;
}

async function findProdutosPorGruposChunk(comCodigos, codemp, session) {
  const condicaoDe = (codigos) =>
    codigos
      .map((codigo) => {
        const limpo = codigo.toUpperCase().replace(/[^A-Z0-9.-]/g, '');
        const n = limpo.length;
        const ref = 'trim(p.REFERENCIA)';
        const prefixo = `substr(${ref}, 1, length(${ref}) - ${n})`;
        return `(${ref} = ${sqlString(limpo)}
                 or (length(${ref}) between ${n + 2} and ${n + 8}
                     and substr(${ref}, -${n}) = ${sqlString(limpo)}
                     and translate(${prefixo}, '#ABCDEFGHIJKLMNOPQRSTUVWXYZ', '#') is null))`;
      })
      .join(' or ');

  const chaves = comCodigos
    .map((g) => `when ${condicaoDe(g.codigos)} then ${sqlString(g.chave)}`)
    .join(' ');
  const qualquer = comCodigos.map((g) => `(${condicaoDe(g.codigos)})`).join(' or ');

  const sql = `select p.CODPROD as codprod, p.DESCRPROD as descrprod,
              p.REFERENCIA as referencia, p.CODVOL as codvol,
              (case ${chaves} end) as chave,
              nvl((select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
                     from TGFEST e
                    where e.CODPROD = p.CODPROD
                      and e.CODEMP = ${sqlInt(codemp)}), 0) as disponivel
         from TGFPRO p
        where p.ATIVO = 'S' and p.USOPROD = 'R' and (${qualquer})`;

  return sankhyaQuery(sql, session);
}

// ponytail: batches de 15 evitam SQL gigante que o DbExplorer rejeita com JsonObject

async function getPreco(codprod, codtab, session) {
  const sql = `select SNK_PRECO(${sqlInt(codtab)}, ${sqlInt(codprod)}) as preco from dual`;
  const rows = await sankhyaQuery(sql, session);
  return rows[0]?.preco ? Number(rows[0].preco) : null;
}

async function fetchCatalog() {
  const base = process.env.CATALOG_API_URL;
  const key = process.env.CATALOG_API_KEY;
  const limit = 100;
  const maxPages = 8;
  const items = [];
  for (let page = 0; page < maxPages; page++) {
    const qs = new URLSearchParams({
      marca: 'Honda',
      modelo: 'Fit',
      limit: String(limit),
      offset: String(page * limit),
    });
    const r = await fetchWithTimeout(`${base}/v1/pecas/por-veiculo?${qs}`, {
      headers: { 'X-Catalog-Api-Key': key },
    });
    if (!r.ok) {
      throw new Error(`catalog ${r.status} ${(await r.text()).slice(0, 200)}`);
    }
    const data = await r.json();
    const batch = data.items || [];
    items.push(...batch);
    if (!data?.meta?.hasMore || batch.length < limit) break;
  }
  return items;
}

async function searchProdutos(termo, codemp, codtab, session, limit = 8) {
  const t = String(termo || '').trim();
  if (t.length < 2) return [];
  const alvo = t.toUpperCase();
  const baseSql = (condicao) => `select b.CODPROD as codprod, b.DESCRPROD as descrprod,
              b.REFERENCIA as referencia, b.MARCA as marca, b.CODVOL as codvol,
              b.DISPONIVEL as disponivel,
              SNK_PRECO(${sqlInt(codtab)}, b.CODPROD) as preco
         from (select p.CODPROD, p.DESCRPROD, p.REFERENCIA, p.MARCA, p.CODVOL,
                      nvl((select sum(e.ESTOQUE - nvl(e.RESERVADO, 0))
                             from TGFEST e
                            where e.CODPROD = p.CODPROD
                              and e.CODEMP = ${sqlInt(codemp)}), 0) as DISPONIVEL
                 from TGFPRO p
                where p.ATIVO = 'S' and p.USOPROD = 'R'
                  and ${condicao}
                order by p.CODPROD
                fetch first ${sqlInt(limit)} rows only) b
        order by b.DISPONIVEL desc, b.CODPROD`;

  if (/^\d+$/.test(t)) {
    const porCodigo = await sankhyaQuery(baseSql(`p.CODPROD = ${sqlInt(t)}`), session);
    if (porCodigo.length) return porCodigo;
  }

  const exata = await sankhyaQuery(
    baseSql(`trim(p.REFERENCIA) = ${sqlString(alvo)}`),
    session,
  );
  if (exata.length) return exata;

  return sankhyaQuery(
    baseSql(`(upper(p.DESCRPROD) like ${sqlString(`%${alvo}%`)}
        or upper(trim(p.REFERENCIA)) like ${sqlString(`${alvo}%`)}
        or upper(p.MARCA) like ${sqlString(`${alvo}%`)})`),
    session,
  );
}

const pickBest = (produtos, keys = [], excludes = []) =>
  [...produtos]
    .map((p) => ({ p, score: scoreProduto(p, keys, excludes) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || Number(b.p.disponivel || 0) - Number(a.p.disponivel || 0))[0]
    ?.p ?? null;

const CHECKLIST = [
  ['Motor', 'Filtro de óleo', 1, ['filtro oleo'], ['ar cond', 'combustivel']],
  ['Motor', 'Óleo motor 5W30', 4, ['oleo 5w30', 'oleo motor 5w', 'lubrificante 5w30'], ['mangueira', 'resfriador']],
  ['Motor', 'Filtro de ar', 1, ['filtro ar'], ['ar cond', 'cabine', 'condicionado']],
  ['Motor', 'Velas de ignição', 4, ['vela ign', 'vela iridium'], ['cabo']],
  ['Motor', 'Bobina / cabo vela', 1, ['bobina ignicao', 'bobina ign'], ['partida', 'motor partida']],
  ['Motor', 'Correia auxiliar', 1, ['correia alt', 'correia poly', 'correia aux'], []],
  ['Arrefecimento', 'Bomba dágua', 1, ['bomba dagua', 'bomba agua'], []],
  ['Arrefecimento', 'Tampa radiador', 1, ['tampa radiador'], []],
  ['Arrefecimento', 'Mangueira arrefecimento', 1, ['mangueira radiador', 'mangueira arref'], []],
  ['Arrefecimento', 'Fluido arrefecimento', 1, ['aditivo radiador', 'anticongelante', 'fluido arref'], []],
  ['Câmbio/Embreagem', 'Kit embreagem', 1, ['kit embreagem', 'disco embreagem'], ['cilindro', 'atuador']],
  ['Câmbio/Embreagem', 'Atuador embreagem', 1, ['atuador embreagem', 'cilindro embreagem'], []],
  ['Câmbio/Embreagem', 'Óleo câmbio', 2, ['oleo cambio', 'fluido cambio manual'], ['valvula', 'resfriador']],
  ['Câmbio/Embreagem', 'Coxim motor/câmbio', 3, ['coxim motor', 'coxim cambio', 'calco motor'], []],
  ['Elétrica', 'Alternador', 1, ['alternador'], ['escova', 'regulador']],
  ['Elétrica', 'Bateria', 1, ['bateria automotiva', 'bateria 60', 'bateria 50'], ['ponteira', 'cabo bateria']],
  ['Suspensão', 'Rolamento direção', 1, ['rolamento direcao', 'rolamento coluna'], ['coluna direcao']],
  ['Suspensão', 'Amortecedor dianteiro', 2, ['amortecedor diant'], ['batente porta']],
  ['Suspensão', 'Batente amortecedor', 2, ['batente amort', 'coxim amort', 'coifa amort'], ['porta']],
  ['Suspensão', 'Pivô / terminal / bieleta', 6, ['pivo', 'terminal direcao', 'bieleta', 'barra axial'], []],
  ['Suspensão', 'Bandeja', 2, ['bandeja', 'braco oscilante'], []],
  ['Freios', 'Pastilha freio dianteira', 1, ['pastilha freio diant', 'pastilha dianteira'], []],
  ['Freios', 'Pastilha freio traseira', 1, ['pastilha freio tras', 'pastilha traseira'], []],
  ['Freios', 'Disco freio dianteiro', 2, ['disco freio diant'], []],
  ['Freios', 'Disco freio traseiro', 2, ['disco freio tras'], []],
  ['Freios', 'Fluido freio', 1, ['fluido freio', 'dot 4', 'dot4'], []],
  ['Pneus', 'Pneu 175/65 R14', 4, ['pneu 175/65', '175/65 r14'], ['buzina', 'eletropneu']],
  ['AC', 'Gás A/C', 1, ['gas r134', 'fluido r134', 'gás ar cond'], ['oring', 'anel']],
];

const norm = (s) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const matchItem = (nome, keys, excludes = []) => {
  const n = norm(nome);
  if (excludes.some((k) => n.includes(k))) return false;
  return keys.some((k) => n.includes(k));
};

const aplicaFit = (descr) => {
  const d = norm(descr);
  return d.includes('fit') || d.includes('city') || d.includes('hr-v') || d.includes('hrv');
};

const scoreProduto = (prod, keys, excludes = []) => {
  const d = norm(prod.descrprod);
  const ref = norm(prod.referencia);
  let score = 0;
  if (aplicaFit(d)) score += 5;
  if (d.includes('honda')) score += 2;
  for (const k of keys) if (d.includes(k) || ref.includes(k)) score += 3;
  for (const k of excludes) if (d.includes(k)) score -= 8;
  const preco = Number(prod.preco ?? 0);
  if (preco > 0.01) score += 2;
  if (Number(prod.disponivel || 0) > 0) score += 1;
  return score;
};

const main = async () => {
  const catalog = await fetchCatalog();
  const grupos = catalog.map((item, i) => ({
    chave: String(i),
    codigos: codigosFabricante(item.notas),
  }));
  const session = await sankhyaLogin();
  const encontrados = await findProdutosPorGrupos(grupos, CODEMP, session);

  const porChave = new Map();
  for (const p of encontrados) {
    const lista = porChave.get(p.chave) || [];
    lista.push(p);
    porChave.set(p.chave, lista);
  }

  const parts = [];
  for (let i = 0; i < catalog.length; i++) {
    const item = catalog[i];
    const produtos = (porChave.get(String(i)) || []).sort(
      (a, b) => Number(b.disponivel || 0) - Number(a.disponivel || 0),
    );
    parts.push({
      catalogo: {
        codigo: item.codigo,
        nome: item.nome,
        categoria: item.categoria ?? null,
        preco_referencia: item.preco ?? null,
      },
      codigos_fabricante: grupos[i].codigos,
      produtos: produtos.map((p) => ({
        codprod: Number(p.codprod),
        descrprod: p.descrprod,
        referencia: p.referencia?.trim() || null,
        unidade: p.codvol?.trim() || null,
        disponivel: Number(p.disponivel || 0),
      })),
    });
  }

  const priceCache = new Map();
  const rows = [];
  const usedCatalog = new Set();
  const usedCodprod = new Set();

  const addRow = async (grupo, item, qtd, source, prod, catalogo = null) => {
    if (!prod || usedCodprod.has(Number(prod.codprod))) return false;
    let preco =
      prod.preco != null && prod.preco !== ''
        ? Number(prod.preco)
        : priceCache.get(Number(prod.codprod));
    if (preco === undefined) {
      preco = await getPreco(Number(prod.codprod), CODTAB, session);
    }
    if (preco == null || Number.isNaN(preco)) return false;
    priceCache.set(Number(prod.codprod), preco);
    rows.push({
      grupo,
      item,
      qtd,
      fonte: source,
      catalogo_codigo: catalogo?.codigo ?? null,
      catalogo_nome: catalogo?.nome ?? null,
      codprod: Number(prod.codprod),
      descrprod: prod.descrprod,
      referencia: prod.referencia?.trim?.() || prod.referencia || null,
      disponivel: Number(prod.disponivel || 0),
      preco_unit: preco,
      total: Math.round(preco * qtd * 100) / 100,
    });
    usedCodprod.add(Number(prod.codprod));
    return true;
  };

  for (const [grupo, item, qtd, keys, excludes = []] of CHECKLIST) {
    let matched = false;
    for (const p of parts) {
      const nome = p.catalogo.nome || '';
      const cod = p.catalogo.codigo;
      if (usedCatalog.has(cod) || !matchItem(nome, keys, excludes)) continue;
      const prod = pickBest(p.produtos, keys, excludes);
      if (!prod) continue;
      matched = await addRow(grupo, item, qtd, 'catalog/parts', prod, p.catalogo);
      if (matched) {
        usedCatalog.add(cod);
        break;
      }
    }
    if (matched) continue;

    for (const termo of keys) {
      const hits = await searchProdutos(`${termo} fit`, CODEMP, CODTAB, session);
      const prod = pickBest(hits, keys, excludes);
      if (!prod || Number(prod.preco ?? 0) <= 0.01) continue;
      matched = await addRow(grupo, item, qtd, 'products/search', prod);
      if (matched) break;
    }
  }

  const sem = CHECKLIST.map((c) => c[1]).filter((item) => !rows.some((r) => r.item === item));
  const total = Math.round(rows.reduce((s, r) => s + r.total, 0) * 100) / 100;
  const confiaveis = rows.filter((r) => r.fonte === 'catalog/parts');
  const totalConfiavel = Math.round(
    confiaveis.reduce((s, r) => s + r.total, 0) * 100,
  ) / 100;

  console.log(
    JSON.stringify(
      {
        veiculo: 'Honda Fit EX 2007 MQZ3J19',
        fonte:
          'Lógica API B2B: GET /catalog/parts + GET /products?search= + SNK_PRECO(0,codprod) — Sankhya prod',
        observacao:
          'Checklist sem códigos; cruzamento catálogo×REFERENCIA Social. HTTP prod (api-b2b) indisponível (Sankhya no container).',
        codemp: CODEMP,
        codtab: CODTAB,
        catalogo_total: parts.length,
        catalogo_com_estoque_social: parts.filter((p) => p.produtos.length).length,
        itens_cotados: rows,
        total_pecas: total,
        total_catalogo_confiavel: totalConfiavel,
        checklist_sem_cotacao: sem,
      },
      null,
      2,
    ),
  );
};

main().catch((e) => {
  console.error('ERR', e.message);
  process.exit(1);
});
