// Roda um script do Monitor com as chaves do .env do AdvogandoGame (nunca impressas) e o certificado da rede da empresa.
//   node scripts/monitor/rodar.mjs exportar|aplicar|desmarcar [argumentos]
// Outro arquivo de chaves: variável MONITOR_ENV. Sem .env e com as chaves no ambiente (a nuvem), roda sem arquivo.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const [qual, ...resto] = process.argv.slice(2);
if (!['exportar', 'aplicar', 'desmarcar'].includes(qual ?? '')) {
  console.error('Uso: node scripts/monitor/rodar.mjs exportar|aplicar|desmarcar [argumentos]');
  process.exit(2);
}
const env = resolve(process.env.MONITOR_ENV ?? '../../Advogando/AdvogandoGame/.env');
// Na nuvem (GitHub Actions, scripts/monitor/nuvem.sh) não há .env: as chaves já vêm no ambiente, e nenhum arquivo é gravado com elas.
const naNuvem = !process.env.MONITOR_ENV && !existsSync(env) && !!process.env.TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO;
if (!naNuvem && !existsSync(env)) {
  console.error('Não achei o arquivo de chaves. Aponte para o .env do AdvogandoGame na variável MONITOR_ENV.');
  process.exit(2);
}
const opcoes = naNuvem ? ['--use-system-ca'] : ['--use-system-ca', `--env-file=${env}`];
const r = spawnSync(process.execPath, [...opcoes, resolve('node_modules/vite-node/vite-node.mjs'), `scripts/monitor/${qual}.ts`, '--', ...resto], { stdio: 'inherit' });
process.exit(r.status ?? 1);
