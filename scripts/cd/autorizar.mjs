// Decide se o main pode ser publicado. Uso: node scripts/cd/autorizar.mjs <commit no ar> <commit novo>
// O plano do GitHub não bloqueia merge em repositório privado, então a trava fica aqui.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const COMMIT = /^[0-9a-f]{40}$/;

/** Último parecer do QA para a versão exata: primeira linha de um comentário do dono do repositório. */
export function parecer(comentarios, sha, dono) {
  const achados = comentarios
    .filter((c) => c.user?.login === dono && c.created_at === c.updated_at)
    .map((c) => /^QA: (APROVADO|REPROVADO) ([0-9a-f]{40})[ \r]*(?:\n|$)/.exec(c.body ?? ''))
    .filter((m) => m?.[2] === sha);
  return achados.at(-1)?.[1] ?? null;
}

/** Motivos para não publicar um commit do main. Vazio = liberado. */
export function pendencias({ sha, pr, ciVerde, comentarios, dono }) {
  if (!pr) return [`${sha.slice(0, 7)} entrou no main sem PR`];
  const faltas = [];
  if (!ciVerde) faltas.push(`PR ${pr.number}: sem CI verde em ${pr.head.sha.slice(0, 7)}`);
  const qa = parecer(comentarios, pr.head.sha, dono);
  if (qa !== 'APROVADO')
    faltas.push(
      `PR ${pr.number}: QA ${qa === 'REPROVADO' ? 'reprovou' : 'não aprovou'} ${pr.head.sha.slice(0, 7)}`,
    );
  return faltas;
}

async function github(caminho) {
  const r = await fetch(`https://api.github.com/repos/${process.env.REPO}/${caminho}`, {
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
    },
  });
  if (!r.ok) throw new Error(`GitHub respondeu ${r.status} em ${caminho}`);
  return r.json();
}

async function comentariosDe(numero) {
  const todos = [];
  for (let pagina = 1; ; pagina++) {
    const lote = await github(`issues/${numero}/comments?per_page=100&page=${pagina}`);
    todos.push(...lote);
    if (lote.length < 100) return todos;
  }
}

async function conferir(sha, dono) {
  const prs = await github(`commits/${sha}/pulls`);
  const pr = prs.find((p) => p.merged_at && p.merge_commit_sha === sha && p.base.ref === 'main');
  if (!pr) return pendencias({ sha });
  const runs = await github(
    `actions/workflows/ci.yml/runs?head_sha=${pr.head.sha}&event=pull_request&status=success`,
  );
  const comentarios = await comentariosDe(pr.number);
  return pendencias({ sha, pr, ciVerde: runs.total_count > 0, comentarios, dono });
}

async function principal(noAr, novo) {
  if (!COMMIT.test(noAr) || !COMMIT.test(novo)) throw new Error('Commit inválido.');
  const seguir = (v) => appendFileSync(process.env.GITHUB_OUTPUT, `seguir=${v}\n`);
  const ponta = (await github('commits/main')).sha;
  if (ponta !== novo) {
    console.log('O main já andou; o CI da versão mais nova é que publica.');
    return seguir('nao');
  }
  if (noAr === novo) {
    console.log('Esta versão já está no ar.');
    return seguir('nao');
  }
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
  git('merge-base', '--is-ancestor', noAr, novo);
  const commits = git('rev-list', '--first-parent', '--reverse', `${noAr}..${novo}`).split('\n');
  const dono = process.env.REPO.split('/')[0];
  const faltas = (await Promise.all(commits.map((c) => conferir(c, dono)))).flat();
  if (faltas.length) throw new Error(`Não publico:\n${faltas.map((f) => `  ${f}`).join('\n')}`);
  console.log(`Liberado: ${commits.length} mudança(s) com CI e QA.`);
  seguir('sim');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await principal(process.argv[2], process.argv[3]).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
