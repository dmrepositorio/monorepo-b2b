// Confere as regras de código. Uso: node scripts/ci/regras.mjs [--atualizar]
// O teto é por regra e arquivo (e por função, quando a regra é de função): arquivo grande antigo não trava o PR, mas também não cresce.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TETO = join(RAIZ, 'scripts/ci/regras-teto.json');

/** Tamanho do achado: linhas ou complexidade informadas na mensagem; nome genérico vale 1. */
export function tamanho({ ruleId, message }) {
  const padrao = ruleId === 'complexity' ? /complexity of (\d+)/ : /\((\d+)\)/;
  return ruleId === 'id-denylist' ? 1 : Number(padrao.exec(message)?.[1] ?? 1);
}

/**
 * Funções têm teto próprio: melhorar uma antiga não abre espaço para outra nova acima do limite.
 * A função sem nome é reconhecida pelo texto da linha em que começa.
 */
export function chaveDe({ ruleId, message, line }, arquivo, codigo = '') {
  if (ruleId !== 'complexity' && ruleId !== 'max-lines-per-function') return `${ruleId} ${arquivo}`;
  return `${ruleId} ${arquivo}#${/'([^']+)'/.exec(message)?.[1] ?? codigo.split('\n')[line - 1]?.trim() ?? 'anônima'}`;
}

export function medir(resultados) {
  const erros = [];
  const medidas = {};
  for (const { arquivo, messages, codigo } of resultados) {
    for (const m of messages) {
      if (m.severity === 2) erros.push(`${arquivo}:${m.line} ${m.message}`);
      else {
        const chave = chaveDe(m, arquivo, codigo);
        medidas[chave] = (medidas[chave] ?? 0) + tamanho(m);
      }
    }
  }
  return { erros, medidas };
}

export function acimaDoTeto(medidas, teto) {
  return Object.entries(medidas)
    .filter(([chave, valor]) => valor > (teto[chave] ?? 0))
    .map(([chave, valor]) => `${chave}: ${valor} (teto ${teto[chave] ?? 0})`);
}

/** Só baixa. O que subiu ou é novo fica de fora, para não esconder piora. */
export function baixarTeto(medidas, teto) {
  return Object.fromEntries(
    Object.keys(teto)
      .filter((c) => medidas[c])
      .sort()
      .map((c) => [c, Math.min(teto[c], medidas[c])]),
  );
}

async function principal() {
  const { ESLint } = await import('eslint');
  const lidos = await new ESLint({ cwd: RAIZ }).lintFiles(['apps/*/src/**/*.{ts,tsx}']);
  const { erros, medidas } = medir(
    lidos.map((r) => ({
      arquivo: relative(RAIZ, r.filePath),
      messages: r.messages,
      codigo: r.source,
    })),
  );
  const teto = JSON.parse(readFileSync(TETO, 'utf8'));
  if (process.argv.includes('--atualizar'))
    return writeFileSync(TETO, JSON.stringify(baixarTeto(medidas, teto), null, 1) + '\n');
  const problemas = [...erros, ...acimaDoTeto(medidas, teto)];
  if (problemas.length) {
    console.error(`Regras de código: reprovado.\n${problemas.map((p) => `  ${p}`).join('\n')}`);
    process.exitCode = 1;
  } else console.log(`Regras de código: ok (${lidos.length} arquivos).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await principal();
