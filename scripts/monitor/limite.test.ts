// A rodada do Monitor não pode ficar presa: em 28/12/2026 uma checagem ficou 34 minutos parada e o Agendador pulou 6 rodadas.
// Aqui: a consulta ao Supabase tem limite, o com-limite.mjs encerra o que travar e o agendado.ps1 passa tudo por ele.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITE_MS, sql } from './api.ts';

describe('sql: a consulta que não volta', () => {
  const antes = process.env.TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO;
  beforeEach(() => void (process.env.TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO = 'token-de-teste'));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    if (antes === undefined) delete process.env.TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO;
    else process.env.TOKEN_SUPABASE_FULLACCESS_ESTUDEMAIS_ADVOGANDO = antes;
  });

  /** Como a rede parada: o que depende deste sinal só termina quando o limite estoura. */
  const soAoEstourar = <T>(sinal: AbortSignal | null | undefined) =>
    new Promise<T>((_ok, falhou) => sinal?.addEventListener('abort', () => falhou(sinal.reason)));
  const erroDe = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as Error);

  it('desiste no limite, com um recado claro', async () => {
    vi.stubGlobal('fetch', (_url: string, op: RequestInit = {}) => soAoEstourar(op.signal));
    const erro = await erroDe(sql('select 1', 50));
    expect(erro).toBeInstanceOf(Error);
    expect(erro?.message).toMatch(/^O Supabase não respondeu em 0,05 s/);
  }, 3000);

  it('vale também quando a resposta começa e o corpo não chega', async () => {
    vi.stubGlobal('fetch', async (_url: string, op: RequestInit = {}) => ({ ok: true, status: 201, text: () => soAoEstourar<string>(op.signal) }));
    expect((await erroDe(sql('select 1', 50)))?.message).toMatch(/^O Supabase não respondeu/);
  }, 3000);

  it('sem pedir outro, o limite é de 30 s', async () => {
    expect(LIMITE_MS).toBe(30_000);
    const limite = vi.spyOn(AbortSignal, 'timeout');
    vi.stubGlobal('fetch', async () => new Response('[]', { status: 201 }));
    await sql('select 1');
    expect(limite).toHaveBeenCalledWith(30_000);
  });

  it('quem já chama continua igual: a resposta, o erro do banco e o erro de rede', async () => {
    vi.stubGlobal('fetch', async () => new Response('[{"n":1}]', { status: 201 }));
    expect(await sql('select 1')).toEqual([{ n: 1 }]);
    vi.stubGlobal('fetch', async () => new Response('{"message":"ERROR: 42P01"}', { status: 400 }));
    expect((await erroDe(sql('select 1')))?.message).toBe('Supabase 400: {"message":"ERROR: 42P01"}');
    const semRede = new TypeError('fetch failed');
    vi.stubGlobal('fetch', async () => {
      throw semRede;
    });
    expect(await erroDe(sql('select 1'))).toBe(semRede);
  });
});

describe('com-limite.mjs', () => {
  const rodar = (...args: string[]) => {
    const t0 = Date.now();
    const r = spawnSync(process.execPath, ['scripts/monitor/com-limite.mjs', ...args], { encoding: 'utf8', timeout: 20_000 });
    return { codigo: r.status, saida: r.stdout, erro: r.stderr, ms: Date.now() - t0 };
  };

  it('devolve a saída e o código do programa', () => {
    const r = rodar('10', process.execPath, '-e', 'console.log("Questão ok"); process.exit(3)');
    expect(r.codigo).toBe(3);
    expect(r.saida.trim()).toBe('Questão ok');
  });

  it('os argumentos chegam inteiros ao programa (espaços, parênteses e asteriscos)', () => {
    const args = ['-p', 'Rodada automatica: leia monitor/lotes/a.json, b.json (passo 2).', 'WebFetch(domain:*.gov.br)', '--tools', 'Read'];
    const r = rodar('10', process.execPath, '-e', 'console.log(JSON.stringify(process.argv.slice(1)))', '--', ...args);
    expect(JSON.parse(r.saida)).toEqual(args);
  });

  it('encerra o que passou do limite, com o que ele abriu, e sai com 124', () => {
    // O neto segura a mesma saída: se só o filho fosse encerrado, quem lê a saída (o PowerShell) continuaria preso.
    const neto = 'require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "inherit" }); setTimeout(() => {}, 60000)';
    const r = rodar('1', process.execPath, '-e', neto);
    expect(r.codigo).toBe(124);
    expect(r.erro).toMatch(/passou de 1 s e foi encerrado/);
    expect(r.ms).toBeLessThan(15_000);
  }, 25_000);

  it('programa que não existe sai com 1; limite inválido sai com 2', () => {
    expect(rodar('5', 'programa-que-nao-existe-xyz').codigo).toBe(1);
    expect(rodar('abc', process.execPath, '-v').codigo).toBe(2);
  });
});

describe('agendado.ps1', () => {
  const ps1 = readFileSync('scripts/monitor/agendado.ps1', 'utf8');
  const semComentarios = ps1
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');
  /** O valor de uma constante `$NOME = 123` do script. */
  const numero = (nome: string) => Number(semComentarios.match(new RegExp(`^\\$${nome} = (\\d+)`, 'm'))?.[1] ?? NaN);

  it('todo programa chamado pela rodada tem limite de tempo', () => {
    const chamadas = semComentarios.split('\n').filter((l) => /&\s*\$(node|claude)\b/.test(l));
    expect(chamadas.length).toBeGreaterThanOrEqual(3); // exportar, Claude e aplicar
    for (const l of chamadas) expect(l).toMatch(/& \$node scripts\/monitor\/com-limite\.mjs \$\w+ /);
  });

  it('põe as leis no PC em dia antes do Claude, e segue sem elas se falhar', () => {
    const linhas = semComentarios.split('\n');
    const leis = linhas.findIndex((l) => l.includes('leis.mjs'));
    expect(leis).toBeGreaterThan(0);
    expect(leis).toBeLessThan(linhas.findIndex((l) => l.includes('Rodar-Claude @')));
    expect(linhas.slice(leis, leis + 6).join('\n')).not.toMatch(/\bexit\b/);
  });

  it('chama o Claude só pelo comentar.mjs, que o deixa preso, e o pedido de correção vai por arquivo', () => {
    expect(semComentarios).toMatch(/\$node scripts\/monitor\/comentar\.mjs --programa \$claude @pedido/);
    expect(semComentarios).not.toMatch(/ -p \$/);
    expect(semComentarios).toMatch(/Rodar-Claude @\('--pedido', \$arqPedido\) \$LIMITE_CORRECAO/);
  });

  it('o Claude encerrado pelo limite vai para o log e para os avisos, e a rodada segue para conferir e gravar', () => {
    const bloco = semComentarios.match(/function Rodar-Claude[\s\S]*?\n}/)?.[0] ?? '';
    const passou = bloco.match(/if \(\$c -eq 124\) \{[\s\S]*?\n  }/)?.[0] ?? '';
    expect(passou).toContain('$log');
    expect(passou).toContain('$avisosLog');
    expect(passou).not.toMatch(/\bexit\b/);
  });

  it('o aplicar encerrado pelo limite também vai para os avisos', () => {
    const bloco = semComentarios.match(/function Aplicar[\s\S]*?\n}/)?.[0] ?? '';
    expect(bloco).toMatch(/-eq 124[\s\S]*\$avisosLog/);
  });

  it('quem passou do limite não ganha a segunda chamada de correção', () => {
    expect(semComentarios).toMatch(/if \(\$recusas\.Count -and \$codigoClaude -ne 124\)/);
  });

  it('a soma dos piores casos cabe nas 2 h que o Agendador dá à tarefa', () => {
    const piorCaso =
      numero('LIMITE_CHECAGEM') + numero('LIMITE_LEIS') + numero('LIMITE_CLAUDE_MAXIMO') + numero('LIMITE_CORRECAO') + 2 * numero('LIMITE_APLICAR');
    expect(piorCaso).toBeLessThan(2 * 60 * 60);
    expect(numero('LIMITE_CHECAGEM')).toBeGreaterThan((5 * LIMITE_MS) / 1000); // a checagem faz até 5 consultas, uma depois da outra
    expect(numero('LIMITE_CLAUDE')).toBeLessThanOrEqual(numero('LIMITE_CLAUDE_MAXIMO'));
  });
});
