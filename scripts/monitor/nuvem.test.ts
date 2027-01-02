// O roteiro do Monitor na nuvem (scripts/monitor/nuvem.sh), com um rodar.mjs e um Claude de mentira no lugar do exportar, do aplicar
// e do Claude de verdade. O com-limite.mjs e o comentar.mjs são os de verdade.
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const RAIZ = resolve(__dirname, '../..');

type Claude = 'ok' | 'falha' | 'recusa-uma-vez';

function pasta(opcoes: { lotes: string[]; claude: Claude; aplicando?: boolean; tentativas?: string }) {
  const dir = mkdtempSync(join(tmpdir(), 'monitor-nuvem-'));
  mkdirSync(join(dir, 'scripts/monitor'), { recursive: true });
  for (const f of ['nuvem.sh', 'com-limite.mjs', 'comentar.mjs']) copyFileSync(join(RAIZ, 'scripts/monitor', f), join(dir, 'scripts/monitor', f));
  // leis.mjs de mentira: só registra que foi chamado.
  writeFileSync(join(dir, 'scripts/monitor/leis.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync('chamadas.txt', 'leis\\n');`);
  // rodar.mjs de mentira: registra cada chamada; o exportar grava os lotes e conta a tentativa; o --simular recusa se pedido.
  writeFileSync(
    join(dir, 'scripts/monitor/rodar.mjs'),
    `import { appendFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
const [qual, ...resto] = process.argv.slice(2);
appendFileSync('chamadas.txt', [qual, ...resto].join(' ') + '\\n');
if (qual === 'exportar') {
  mkdirSync('monitor/lotes', { recursive: true });
  for (const l of ${JSON.stringify(opcoes.lotes)}) writeFileSync('monitor/lotes/' + l, '{}');
  if (${JSON.stringify(opcoes.lotes.length)} > 0) writeFileSync('monitor/automatico.json', '{"q1":{"n":9}}');
}
if (qual === 'aplicar' && resto.includes('--simular') && ${JSON.stringify(opcoes.claude)} === 'recusa-uma-vez' && !existsSync('corrigido')) {
  console.log('recusado: q1 sem fonte');
}
`,
  );
  const claude = join(dir, 'claude-de-mentira.mjs');
  writeFileSync(
    claude,
    `#!/usr/bin/env node
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
appendFileSync('claude.txt', JSON.stringify({ pedido: args[1], supabase: process.env.TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO ?? null, vapid: process.env.VAPID_PRIVATE_JWK ?? null, gh: process.env.GITHUB_TOKEN ?? null, api: process.env.ANTHROPIC_API_KEY ?? null }) + '\\n');
if (${JSON.stringify(opcoes.claude)} === 'falha') process.exit(3);
mkdirSync('monitor/comentarios', { recursive: true });
const lote = /monitor\\/comentarios\\/([^\`]+)\`/.exec(args[1] ?? '');
if (lote) writeFileSync('monitor/comentarios/' + lote[1], '{"itens":[]}');
else writeFileSync('corrigido', '');
`,
  );
  chmodSync(claude, 0o755);
  if (opcoes.aplicando) {
    mkdirSync(join(dir, 'monitor/aplicando'), { recursive: true });
    writeFileSync(join(dir, 'monitor/aplicando/x.json'), '{}');
  }
  if (opcoes.tentativas) {
    mkdirSync(join(dir, 'monitor'), { recursive: true });
    writeFileSync(join(dir, 'monitor/automatico.json'), opcoes.tentativas);
  }
  return { dir, claude };
}

function rodar(p: { dir: string; claude: string }) {
  mkdirSync(join(p.dir, 'monitor'), { recursive: true });
  const r = spawnSync('bash', [join(p.dir, 'scripts/monitor/nuvem.sh')], {
    cwd: p.dir,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '',
      NODE_BIN: process.execPath,
      CLAUDE_BIN: p.claude,
      TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO: 'segredo-supabase',
      VAPID_PRIVATE_JWK: 'segredo-vapid',
      GITHUB_TOKEN: 'segredo-gh',
      ANTHROPIC_API_KEY: '',
    },
  });
  const ler = (f: string) => (existsSync(join(p.dir, f)) ? readFileSync(join(p.dir, f), 'utf8') : '');
  return { codigo: r.status, saida: r.stdout + r.stderr, chamadas: ler('chamadas.txt').trim().split('\n').filter(Boolean), claude: ler('claude.txt').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)), ler };
}

describe('Monitor na nuvem (nuvem.sh)', () => {
  it('sem lote novo, não chama o Claude nem põe as leis', () => {
    const r = rodar(pasta({ lotes: [], claude: 'ok' }));
    expect(r.codigo).toBe(0);
    expect(r.chamadas).toEqual(['exportar --automatico']);
    expect(r.claude).toHaveLength(0);
  });

  it('sem lote novo e com um aplicar parado no meio, só retoma o aplicar', () => {
    const r = rodar(pasta({ lotes: [], claude: 'ok', aplicando: true }));
    expect(r.codigo).toBe(0);
    expect(r.chamadas).toEqual(['exportar --automatico', 'aplicar --retomar']);
    expect(r.claude).toHaveLength(0);
  });

  it('com lote novo: leis, um Claude por lote, conferência e gravação', () => {
    const r = rodar(pasta({ lotes: ['a.json', 'b.json'], claude: 'ok' }));
    expect(r.codigo).toBe(0);
    expect(r.chamadas).toEqual(['exportar --automatico', 'leis', 'aplicar --todos --simular', 'aplicar --todos']);
    expect(r.claude.map((c) => c.pedido).sort()).toEqual([
      'Comente o lote `monitor/lotes/a.json`; grave `monitor/comentarios/a.json`.',
      'Comente o lote `monitor/lotes/b.json`; grave `monitor/comentarios/b.json`.',
    ]);
  });

  it('o Claude roda sem as chaves do Supabase, do aviso e do GitHub, e sem uma chave de API vazia', () => {
    const r = rodar(pasta({ lotes: ['a.json'], claude: 'ok' }));
    expect(r.claude[0]).toMatchObject({ supabase: null, vapid: null, gh: null, api: null });
  });

  it('com recusa, chama o Claude uma vez só com o pedido de correção e grava depois', () => {
    const r = rodar(pasta({ lotes: ['a.json'], claude: 'recusa-uma-vez' }));
    expect(r.codigo).toBe(0);
    expect(r.claude).toHaveLength(2);
    expect(r.claude[1].pedido).toContain('recusado: q1 sem fonte');
    expect(r.ler('monitor/logs/pedido-de-correcao.txt')).toContain('monitor/lotes/ (a.json)');
    expect(r.chamadas.at(-1)).toBe('aplicar --todos');
  });

  it('Claude que nem abre (login vencido): não grava nada, devolve a contagem de tentativas e a ação fica vermelha', () => {
    const r = rodar(pasta({ lotes: ['a.json'], claude: 'falha', tentativas: '{"q1":{"n":1}}' }));
    expect(r.codigo).toBe(1);
    expect(r.chamadas).toEqual(['exportar --automatico', 'leis']);
    expect(r.ler('monitor/automatico.json')).toBe('{"q1":{"n":1}}');
    expect(r.saida).toContain('a tentativa não conta');
  });
});
