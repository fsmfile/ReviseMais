// npx vite-node scripts/monitor/rotina-cli.ts -- sql | preparar <entrada.json> [--pular id,id] | gravar <monitor/comentarios/lote.json> (scripts/monitor/rotina.ts)
import { principal } from './rotina.ts';

principal(process.argv.slice(2)).then((c) => { process.exitCode = c; }, (e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
