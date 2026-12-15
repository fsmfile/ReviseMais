// "Ignored Build Step" da Vercel (ignoreCommand do vercel.json): roda antes de cada publicação.
// Sai com 0 para NÃO publicar e com 1 para publicar.
//
// Não publica quando tudo o que mudou desde a última publicação deste ramo é documentação (a pasta docs/ ou arquivos .md
// fora de src/, public/ e api/: CLAUDE.md, README.md, .claude/...) ou código que roda só no PC ou na Vercel, nunca no app:
// a pasta scripts/monitor/ e este próprio arquivo. Motivo: todo build grava commit e data na versão
// (vite.config.ts), o app instalado acha "versão nova" e recarrega a página sozinho de quem está estudando.
// Na dúvida (primeira publicação do ramo, commit anterior fora do clone raso, erro do git), publica.
//
// VERCEL_GIT_PREVIOUS_SHA: commit da última publicação bem-sucedida do projeto neste ramo (só existe quando há ignoreCommand).
// Testar aqui: VERCEL_GIT_PREVIOUS_SHA=<commit> node scripts/vercel-pular-build.mjs ; echo $?
import { execFileSync } from 'node:child_process';

const publicar = (motivo) => {
  console.log(`Publicar: ${motivo}.`);
  process.exit(1);
};

const anterior = (process.env.VERCEL_GIT_PREVIOUS_SHA ?? '').trim();
if (!anterior) publicar('sem commit da publicação anterior (primeira publicação deste ramo)');

let arquivos;
try {
  arquivos = execFileSync('git', ['diff', '--name-only', anterior, 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n')
    .map((a) => a.trim())
    .filter(Boolean);
} catch {
  publicar(`não deu para comparar com ${anterior.slice(0, 7)} (fora do clone raso ou erro do git)`);
}

if (!arquivos.length) publicar('nada mudou desde a publicação anterior (publicação refeita de propósito)');

const ehDocumentacao = (a) => a.startsWith('docs/') || (a.toLowerCase().endsWith('.md') && !/^(src|public|api)\//.test(a));
const foraDoApp = (a) => a.startsWith('scripts/monitor/') || a === 'scripts/vercel-pular-build.mjs';
const outros = arquivos.filter((a) => !ehDocumentacao(a) && !foraDoApp(a));
if (outros.length) publicar(`${outros.length} arquivo(s) além de documentação desde ${anterior.slice(0, 7)}, ex.: ${outros.slice(0, 5).join(', ')}`);

console.log(`Não publicar: desde ${anterior.slice(0, 7)} só mudou documentação ou o que roda fora do app (${arquivos.join(', ')}).`);
process.exit(0);
