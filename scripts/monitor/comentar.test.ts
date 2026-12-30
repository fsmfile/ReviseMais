// O Claude é chamado direto como o agente monitor, um por lote, até três ao mesmo tempo, sempre preso (sem terminal nem .env).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { argumentosDoClaude, codigoDaRodada, FERRAMENTAS, NEGADAS } from './comentar.mjs';

describe('argumentosDoClaude', () => {
  const args = argumentosDoClaude('Comente o lote `monitor/lotes/a.json`; grave `monitor/comentarios/a.json`.');
  const depoisDe = (nome: string) => args.slice(args.indexOf(nome) + 1, args.findIndex((a, i) => i > args.indexOf(nome) && a.startsWith('--')) >>> 0);

  it('chama o agente monitor direto, com o Opus, sem as permissões pessoais do usuário e sem servidores MCP', () => {
    expect(args.slice(0, 2)).toEqual(['-p', 'Comente o lote `monitor/lotes/a.json`; grave `monitor/comentarios/a.json`.']);
    expect(depoisDe('--agent')).toEqual(['monitor']);
    expect(depoisDe('--model')).toEqual(['claude-opus-5-6']);
    expect(depoisDe('--setting-sources')).toEqual(['project']);
    expect(args).toContain('--strict-mcp-config');
  });

  it('só existem ferramentas de ler, pesquisar e escrever: nada de terminal nem de outros agentes', () => {
    expect(depoisDe('--tools').sort()).toEqual(['Glob', 'Grep', 'Read', 'WebFetch', 'WebSearch', 'Write']);
  });

  it('lê e escreve só na pasta do Monitor, e a internet é só dos sites oficiais', () => {
    expect(FERRAMENTAS.filter((f) => /^(Edit|Write)/.test(f))).toEqual(['Edit(./monitor/comentarios/**)']);
    expect(FERRAMENTAS.filter((f) => /^Read/.test(f))).toEqual(['Read(./monitor/**)']);
    for (const f of FERRAMENTAS.filter((x) => x.startsWith('WebFetch'))) expect(f).toMatch(/domain:(\*\.)?(gov\.br|jus\.br|leg\.br|oab\.org\.br)\)$/);
    expect(FERRAMENTAS).not.toContain('WebFetch');
    // Soltos, Grep e Glob leem qualquer pasta do PC (provado em 30/12/2026 com um .env falso fora do projeto). Sem liberar, só leem aqui dentro.
    expect(FERRAMENTAS.filter((f) => /^(Grep|Glob|Read)$/.test(f))).toEqual([]);
    expect(NEGADAS).toEqual(expect.arrayContaining(['Bash', 'PowerShell', 'Read(./.env*)', 'Edit(./monitor/leis/**)', 'Edit(./monitor/lotes/**)']));
  });
});

it('codigoDaRodada: tudo certo é 0; falha de um lote aparece', () => {
  expect(codigoDaRodada([0, 0])).toBe(0);
  expect(codigoDaRodada([0, 1, 0])).toBe(1);
});

describe('comentar.mjs, com um Claude de mentira', () => {
  let pasta: string;
  beforeEach(() => void (pasta = mkdtempSync(join(tmpdir(), 'comentar-'))));
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));
  const rodar = (...args: string[]) => {
    // O falso Claude anota quando começou e terminou, e falha no lote "ruim".
    const falso = join(pasta, 'falso.mjs');
    writeFileSync(falso, `import { writeFileSync } from 'node:fs'; const p = process.argv[process.argv.indexOf('-p') + 1]; const t = Date.now();
      setTimeout(() => { const n = /lotes\\/([\\w-]+)/.exec(p)?.[1] ?? 'correcao'; writeFileSync(process.env.PASTA + '/' + n + '.txt', JSON.stringify([t, Date.now(), p])); console.log('fiz ' + n); process.exit(n === 'ruim' ? 1 : 0); }, 700);`);
    return spawnSync(process.execPath, ['scripts/monitor/comentar.mjs', '--programa', `${process.execPath}|${falso}`, ...args], { encoding: 'utf8', timeout: 20_000, env: { ...process.env, PASTA: pasta } });
  };
  const feitos = () => readdirSync(pasta).filter((a) => a.endsWith('.txt')).map((a) => JSON.parse(readFileSync(join(pasta, a), 'utf8')) as [number, number, string]);

  it('um Claude por lote, no máximo três ao mesmo tempo, e a saída de cada um aparece', () => {
    const r = rodar('l1.json', 'l2.json', 'l3.json', 'l4.json');
    expect(r.status).toBe(0);
    for (const n of ['l1', 'l2', 'l3', 'l4']) expect(r.stdout).toContain(`fiz ${n}`);
    const f = feitos();
    expect(f).toHaveLength(4);
    expect(f.map(([, , p]) => p)).toContain('Comente o lote `monitor/lotes/l1.json`; grave `monitor/comentarios/l1.json`.');
    const juntos = f.map(([ini]) => f.filter(([a, b]) => a <= ini && b > ini).length);
    expect(Math.max(...juntos)).toBeGreaterThan(1);
    expect(Math.max(...juntos)).toBeLessThanOrEqual(3);
  }, 25_000);

  it('um lote que falha não impede os outros, e a rodada sai com erro', () => {
    const r = rodar('ruim.json', 'bom.json');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('fiz bom');
  }, 25_000);

  it('--pedido: uma chamada só, com o pedido de correção', () => {
    const pedido = join(pasta, 'pedido.md');
    writeFileSync(pedido, 'Refaça só estes itens: "x".');
    expect(rodar('--pedido', pedido).status).toBe(0);
    expect(feitos().map(([, , p]) => p)).toEqual(['Refaça só estes itens: "x".']);
  }, 25_000);
});
