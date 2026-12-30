// Chama o Claude Code como o agente monitor (.claude/agents/monitor.md), direto, um por lote e até três ao mesmo tempo.
//   node scripts/monitor/comentar.mjs --programa <claude.exe> <lote.json> [outro.json...]
//   node scripts/monitor/comentar.mjs --programa <claude.exe> --pedido <arquivo>      uma chamada só, com o pedido de correção
// Quem limita o tempo é o com-limite.mjs, em volta deste. A conta do Claude é a de quem chamou (variável CLAUDE_CONFIG_DIR).
//
// Segurança: o texto das questões vem das pessoas, e um texto malicioso pode tentar mandar o agente ler o .env (chaves de acesso total)
// ou mandar dados para fora. Por isso ele roda preso: sem terminal, sem as permissões pessoais do usuário (--setting-sources project),
// sem servidores MCP, escrevendo só em monitor/comentarios/ e com a internet liberada só para sites oficiais.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';

const MODELO = 'claude-opus-5-6'; // o melhor das 30 questões de teste (30/12/2026)
const AO_MESMO_TEMPO = 3;

// Grep e Glob ficam fora da lista de propósito: soltos nela, leem qualquer pasta do PC. Fora dela, continuam lendo aqui dentro.
export const FERRAMENTAS = [
  'Read(./monitor/**)', 'Edit(./monitor/comentarios/**)', 'WebSearch',
  'WebFetch(domain:*.gov.br)', 'WebFetch(domain:*.jus.br)', 'WebFetch(domain:*.leg.br)', 'WebFetch(domain:*.oab.org.br)', 'WebFetch(domain:oab.org.br)',
];
export const NEGADAS = [
  'Bash', 'PowerShell', 'Agent', 'Task', 'Skill', 'NotebookEdit', 'RemoteTrigger', 'CronCreate', 'CronDelete', 'EnterWorktree',
  'Read(./.env*)', 'Read(./scripts/**)', 'Read(./src/**)', 'Read(./package.json)',
  'Edit(./scripts/**)', 'Edit(./src/**)', 'Edit(./package.json)', 'Edit(./.claude/**)', 'Edit(./monitor/lotes/**)', 'Edit(./monitor/leis/**)',
];

export function argumentosDoClaude(pedido) {
  // --tools: só estas ferramentas existem para ele (a versão nova traz outras, como publicar e mandar mensagem a outras sessões).
  return ['-p', pedido, '--agent', 'monitor', '--model', MODELO, '--effort', 'medium', '--setting-sources', 'project', '--strict-mcp-config',
    '--tools', 'Read', 'Write', 'Grep', 'Glob', 'WebFetch', 'WebSearch', '--allowedTools', ...FERRAMENTAS, '--disallowedTools', ...NEGADAS];
}

export const codigoDaRodada = (codigos) => codigos.find((c) => c !== 0) ?? 0;

const pedidoDoLote = (lote) => `Comente o lote \`monitor/lotes/${lote}\`; grave \`monitor/comentarios/${lote}\`.`;

function chamar(programa, nome, pedido) {
  return new Promise((pronto) => {
    // Para os testes, o programa pode vir como "node|falso.mjs".
    const [exe, ...antes] = programa.split('|');
    const filho = spawn(exe, [...antes, ...argumentosDoClaude(pedido)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let saida = '';
    for (const s of [filho.stdout, filho.stderr]) { s.setEncoding('utf8'); s.on('data', (d) => (saida += d)); }
    filho.on('error', (e) => { console.log(`--- ${nome}: não deu para abrir o Claude (${e.code ?? e.message})`); pronto(1); });
    filho.on('close', (codigo) => { console.log(`--- ${nome} (código ${codigo})\n${saida.trim()}`); pronto(codigo ?? 1); });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const opcao = (nome) => { const i = args.indexOf(nome); return i < 0 ? null : args.splice(i, 2)[1]; };
  const programa = opcao('--programa');
  const pedido = opcao('--pedido');
  const fila = pedido ? [['correção', readFileSync(pedido, 'utf8').trim()]] : args.map((l) => basename(l)).map((l) => [l, pedidoDoLote(l)]);
  if (!programa || !fila.length) {
    console.error('Uso: node scripts/monitor/comentar.mjs --programa <claude.exe> <lote.json>... | --pedido <arquivo>');
    process.exit(2);
  }
  const codigos = [];
  await Promise.all(Array.from({ length: AO_MESMO_TEMPO }, async () => {
    for (let t = fila.shift(); t; t = fila.shift()) codigos.push(await chamar(programa, ...t));
  }));
  process.exitCode = codigoDaRodada(codigos);
}
