// O aplicar não pode parar o Monitor por causa de um problema num arquivo: JSON estragado, aviso no celular que não sai, ou uma
// execução interrompida no meio. Aqui o aplicar.ts roda de verdade, numa pasta temporária, contra um banco de mentira na memória.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registrarTentativas, separarPorTentativa, type Tentativas } from './fila';

// O aplicar carrega o web-push com require, e as funções do pacote não se deixam espiar: o require dele recebe um envio de mentira.
const webpush = vi.hoisted(() => ({ setVapidDetails: vi.fn(), sendNotification: vi.fn() }));
vi.mock('node:module', async (original) => {
  const real = await original<typeof import('node:module')>();
  const createRequire = (url: string | URL) => {
    const carregar = real.createRequire(url);
    return (nome: string) => (nome === 'web-push' ? webpush : carregar(nome));
  };
  return { ...real, createRequire, default: { ...real, createRequire } };
});

// ── O banco de mentira ──

interface Questao {
  status: string;
  comentario_monitor: Record<string, unknown> | null;
  lida_em: string | null;
}
interface Banco {
  questoes: Map<string, Questao>;
  aprendizados: { id: string; user_id: string; texto: string; questoes: string[] }[];
  inscricoes: { endpoint: string; user_id: string; p256dh: string; auth: string }[];
  consultas: string[];
  /** Devolve true para a consulta cair, como a rede parada. */
  cair: (consulta: string) => boolean;
  /** Olha cada consulta antes de ela rodar. */
  espiar: (consulta: string) => void;
}
const estado = vi.hoisted(() => ({ banco: null as unknown }));

const semAspas = (t: string) => t.replace(/''/g, "'");
const canonico = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
const LIT = "'((?:[^']|'')*)'";

async function consultar(consulta: string): Promise<unknown[]> {
  const b = estado.banco as Banco;
  b.espiar(consulta);
  b.consultas.push(consulta);
  if (b.cair(consulta)) throw new Error('O Supabase não respondeu em 30 s');
  let m: RegExpMatchArray | null;
  if (/^select[\s\S]*pedidos_revisao/.test(consulta)) return [];
  if ((m = consulta.match(/^select id, texto from public\.aprendizados where user_id = '([^']+)'/))) return b.aprendizados.filter((a) => a.user_id === m![1]);
  if ((m = consulta.match(new RegExp(`^select lida_em from public\\.questoes where id = '([^']+)'[\\s\\S]*comentario_monitor(->'resposta_pergunta')? = ${LIT}::jsonb`)))) {
    const q = b.questoes.get(m[1]);
    const gravado = m[2] ? q?.comentario_monitor?.resposta_pergunta : q?.comentario_monitor;
    return q?.status === 'comentada' && gravado != null && canonico(gravado) === canonico(JSON.parse(semAspas(m[3]))) ? [{ lida_em: q.lida_em }] : [];
  }
  if ((m = consulta.match(new RegExp(`update public\\.questoes set[\\s\\S]*jsonb_build_object\\('resposta_pergunta', ${LIT}::jsonb\\)[\\s\\S]*where id = '([^']+)'`)))) {
    const q = b.questoes.get(m[2]);
    if (!q?.comentario_monitor?.pergunta_fora_do_estudo) return [];
    delete q.comentario_monitor.pergunta_fora_do_estudo;
    q.comentario_monitor.resposta_pergunta = JSON.parse(semAspas(m[1]));
    return [{ id: m[2] }];
  }
  if ((m = consulta.match(new RegExp(`update public\\.questoes set[\\s\\S]*comentario_monitor = ${LIT}::jsonb, status = 'comentada'[\\s\\S]*where id = '([^']+)'`)))) {
    const q = b.questoes.get(m[2]);
    if (q?.status !== 'pendente') return [];
    q.status = 'comentada';
    q.comentario_monitor = JSON.parse(semAspas(m[1]));
    return [{ id: m[2] }];
  }
  if ((m = consulta.match(new RegExp(`insert into public\\.aprendizados[\\s\\S]*values \\('([^']+)', ${LIT}, (?:null|'[^']*'), ${LIT}, ${LIT}, array\\['([^']+)'\\]`)))) {
    const novo = { id: `00000000-0000-4000-8000-${String(b.aprendizados.length + 1).padStart(12, '0')}`, user_id: m[1], texto: semAspas(m[3]), questoes: [m[5]] };
    b.aprendizados.push(novo);
    return [{ id: novo.id }];
  }
  if ((m = consulta.match(/^update public\.aprendizados set questoes = array_append\(questoes, '([^']+)'::uuid\) where id = '([^']+)'/))) {
    const a = b.aprendizados.find((x) => x.id === m![2]);
    if (a && !a.questoes.includes(m[1])) a.questoes.push(m[1]);
    return [];
  }
  if ((m = consulta.match(/from public\.inscricoes_push where user_id = '([^']+)'/))) return b.inscricoes.filter((s) => s.user_id === m![1]);
  if ((m = consulta.match(/^delete from public\.inscricoes_push where endpoint = '([^']+)'/))) {
    b.inscricoes = b.inscricoes.filter((s) => s.endpoint !== m![1]);
    return [];
  }
  throw new Error(`consulta que o banco de mentira não conhece: ${consulta.slice(0, 120)}`);
}
vi.mock('./api.ts', async (original) => ({ ...(await original<typeof import('./api')>()), sql: consultar }));

// ── A pasta monitor/ de mentira ──

const ANA = '11111111-1111-4111-8111-111111111111';
const BIA = '22222222-2222-4222-8222-222222222222';
const Q1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const Q2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const LOTE1 = '2026-12-29-1306-lote-1.json';
const LOTE2 = '2026-12-29-1306-lote-2.json';
const APRENDIZADOS = [
  { texto: 'O prazo do mandado de segurança é de 120 dias.', fonte: 'Lei 12.016/09, art. 23' },
  { texto: 'O prazo é decadencial: não se suspende.', fonte: 'STF, Súmula 632' },
];
const comentario = {
  versao: 1,
  resposta_oficial: { letra: 'A', confere: true },
  alternativas: [
    { letra: 'A', correta: true, explicacao: "É o que diz o art. 23 ('cento e vinte dias')." },
    { letra: 'B', correta: false, explicacao: 'O prazo não é esse.' },
  ],
  sobre_o_que_voce_escreveu: { acertou: [], ajustar: [], faltou: [] },
  complemento: [],
  parecidas: [],
  fontes: [{ referencia: 'Lei 12.016/09, art. 23' }],
};
const item = (questao_id: string, user_id: string) => ({ questao_id, user_id, comentario, aprendizados_existentes: [], aprendizados_novos: APRENDIZADOS });
const questao = (id: string) => ({
  id,
  materia: 'Direito Constitucional',
  assunto_id: null,
  formato: 'multipla',
  enunciado: 'Qual o prazo?',
  alternativas: [
    { letra: 'A', texto: '120 dias' },
    { letra: 'B', texto: '30 dias' },
  ],
  texto_livre: null,
  gabarito: 'A',
  pergunta: '',
  liberada: null as string | null,
});

let banco: Banco;
let pasta: string;
const antes = { cwd: process.cwd(), argv: process.argv, publica: process.env.VAPID_PUBLIC_KEY, jwk: process.env.VAPID_PRIVATE_JWK };
const no = (...p: string[]) => join(pasta, 'monitor', ...p);
const gravar = (arq: string, conteudo: unknown) => writeFileSync(arq, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo));
/** Um lote exportado, a questão pendente no banco e (se houver) o que o agente escreveu. */
function lote(nome: string, user_id: string, id: string, saida?: unknown, q = questao(id)) {
  gravar(no('lotes', nome), { lote: nome.replace('.json', ''), user_id, questoes: [q] });
  if (!banco.questoes.has(id)) banco.questoes.set(id, { status: 'pendente', comentario_monitor: null, lida_em: null });
  if (saida !== undefined) gravar(no('comentarios', nome), saida);
}
const inscrever = (user_id: string, nome: string) => banco.inscricoes.push({ endpoint: `https://aviso.exemplo/${nome}`, user_id, p256dh: 'p', auth: 'a' });
const marca = (nome: string, dados: unknown, minutosAtras = 0) => {
  mkdirSync(no('aplicando'), { recursive: true });
  gravar(no('aplicando', nome), dados);
  const quando = new Date(Date.now() - minutosAtras * 60_000);
  utimesSync(no('aplicando', nome), quando, quando);
};
const destinos = () => webpush.sendNotification.mock.calls.map((c) => (c[0] as { endpoint: string }).endpoint.split('/').pop());

async function aplicar(...args: string[]) {
  const linhas: string[] = [];
  const guardar = (...a: unknown[]) => void linhas.push(a.join(' '));
  vi.spyOn(console, 'log').mockImplementation(guardar);
  vi.spyOn(console, 'error').mockImplementation(guardar);
  process.argv = ['node', 'aplicar.ts', ...args];
  process.exitCode = undefined;
  vi.resetModules();
  try {
    await import('./aplicar.ts');
    return { texto: linhas.join('\n'), codigo: Number(process.exitCode ?? 0) };
  } finally {
    process.exitCode = undefined;
  }
}

beforeEach(() => {
  banco = { questoes: new Map(), aprendizados: [], inscricoes: [], consultas: [], cair: () => false, espiar: () => {} };
  estado.banco = banco;
  pasta = mkdtempSync(join(tmpdir(), 'aplicar-'));
  for (const p of ['lotes', 'comentarios']) mkdirSync(no(p), { recursive: true });
  process.chdir(pasta);
  process.env.VAPID_PUBLIC_KEY = 'publica-de-teste';
  process.env.VAPID_PRIVATE_JWK = '{"d":"privada-de-teste"}';
  webpush.setVapidDetails.mockReset();
  webpush.sendNotification.mockReset().mockImplementation(async () => ({ statusCode: 201 }));
});
afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(antes.cwd);
  process.argv = antes.argv;
  if (antes.publica === undefined) delete process.env.VAPID_PUBLIC_KEY;
  else process.env.VAPID_PUBLIC_KEY = antes.publica;
  if (antes.jwk === undefined) delete process.env.VAPID_PRIVATE_JWK;
  else process.env.VAPID_PRIVATE_JWK = antes.jwk;
  rmSync(pasta, { recursive: true, force: true });
});

describe('arquivo de comentários estragado', () => {
  const ESTRAGADO = '{ "lote": "x", "itens": [ { "questao_id": "';

  it('não derruba os outros: eles são gravados, e o estragado sai do caminho sem ser apagado', async () => {
    lote(LOTE1, ANA, Q1, ESTRAGADO);
    lote(LOTE2, BIA, Q2, { itens: [item(Q2, BIA)] });
    inscrever(BIA, 'bia');
    const r = await aplicar('--todos');
    expect(banco.questoes.get(Q2)?.status).toBe('comentada');
    expect(destinos()).toEqual(['bia']);
    expect(existsSync(no('aplicados', LOTE2))).toBe(true);
    expect(existsSync(no('comentarios', LOTE1))).toBe(false);
    expect(readFileSync(no('comentarios', `${LOTE1}.invalido`), 'utf8')).toBe(ESTRAGADO);
    expect(r.texto).toMatch(new RegExp(`^AVISO aplicar: ${LOTE1}.*\\.invalido`, 'm'));
  });

  it('JSON que abre mas não tem a lista de itens é estragado do mesmo jeito', async () => {
    lote(LOTE1, ANA, Q1, 'null');
    lote(LOTE2, BIA, Q2, []);
    await aplicar('--todos');
    expect(existsSync(no('comentarios', `${LOTE1}.invalido`))).toBe(true);
    expect(existsSync(no('comentarios', `${LOTE2}.invalido`))).toBe(true);
  });

  it('não grava por cima de um .invalido que já existe', async () => {
    lote(LOTE1, ANA, Q1, ESTRAGADO);
    gravar(no('comentarios', `${LOTE1}.invalido`), 'o de antes');
    await aplicar('--todos');
    expect(readFileSync(no('comentarios', `${LOTE1}.invalido`), 'utf8')).toBe('o de antes');
    expect(existsSync(no('comentarios', LOTE1))).toBe(false);
  });

  it('na conferência (--simular) fica no lugar e vira recusado, para o Claude gravar de novo', async () => {
    lote(LOTE1, ANA, Q1, ESTRAGADO);
    lote(LOTE2, BIA, Q2, { itens: [item(Q2, BIA)] });
    const r = await aplicar('--todos', '--simular');
    expect(r.texto).toMatch(new RegExp(`^recusado: ${LOTE1}.*arquivo inteiro`, 'm'));
    expect(r.texto).toContain('1 comentário(s) válido(s)');
    expect(r.texto).not.toContain('"'); // a linha volta para o Claude pela linha de comando
    expect(existsSync(no('comentarios', LOTE1))).toBe(true);
    expect(banco.consultas).toEqual([]);
  });

  it('as questões dele voltam para a fila pela regra de tentativas de sempre, contadas uma vez só', async () => {
    const exportada = new Date('2026-12-29T13:00:00Z');
    const depois = (min: number) => new Date(exportada.getTime() + min * 60_000);
    const contagem: Tentativas = registrarTentativas({}, [Q1], [Q1], exportada); // o que o exportar faz ao mandar o lote
    gravar(no('automatico.json'), contagem);
    lote(LOTE1, ANA, Q1, ESTRAGADO);
    await aplicar('--todos');
    expect(banco.questoes.get(Q1)?.status).toBe('pendente');
    const lida = JSON.parse(readFileSync(no('automatico.json'), 'utf8')) as Tentativas;
    expect(lida).toEqual(contagem); // o aplicar não soma tentativa
    expect(separarPorTentativa([Q1], lida, depois(10)).espera).toEqual([Q1]);
    expect(separarPorTentativa([Q1], lida, depois(61)).vai).toEqual([Q1]);
  });
});

describe('aviso no celular', () => {
  beforeEach(() => {
    lote(LOTE1, ANA, Q1, { itens: [item(Q1, ANA)] });
    lote(LOTE2, BIA, Q2, { itens: [item(Q2, BIA)] });
  });

  it('cada envio tem limite de 15 s', async () => {
    inscrever(ANA, 'ana');
    await aplicar('--todos');
    expect(webpush.sendNotification.mock.calls[0][2]).toEqual({ TTL: 86400, timeout: 15_000 });
  });

  it('um envio que falha não impede os outros', async () => {
    inscrever(ANA, 'ana-velho');
    inscrever(ANA, 'ana');
    inscrever(BIA, 'bia');
    webpush.sendNotification.mockImplementationOnce(async () => {
      throw new Error('Socket timeout');
    });
    const r = await aplicar('--todos');
    expect(destinos()).toEqual(['ana-velho', 'ana', 'bia']);
    expect(r.texto).toContain('2 aviso(s) enviado(s)');
    expect(existsSync(no('aplicados', LOTE1))).toBe(true);
  });

  it('nem a falha ao apagar uma inscrição vencida', async () => {
    inscrever(ANA, 'vencida');
    inscrever(BIA, 'bia');
    webpush.sendNotification.mockImplementationOnce(async () => {
      throw Object.assign(new Error('gone'), { statusCode: 410 });
    });
    banco.cair = (c) => c.startsWith('delete from public.inscricoes_push');
    await aplicar('--todos');
    expect(destinos()).toEqual(['vencida', 'bia']);
  });

  it('sem conseguir ler as inscrições de uma pessoa: as outras recebem, e a dela fica para rodar de novo', async () => {
    inscrever(ANA, 'ana');
    inscrever(BIA, 'bia');
    banco.cair = (c) => c.includes(`inscricoes_push where user_id = '${ANA}'`);
    const r = await aplicar('--todos');
    expect(destinos()).toEqual(['bia']);
    expect(r.texto).toMatch(/^AVISO aplicar: /m);
    expect(existsSync(no('comentarios', LOTE1))).toBe(true);
    expect(existsSync(no('aplicados', LOTE2))).toBe(true);

    banco.cair = () => false;
    await aplicar('--todos');
    expect(destinos()).toEqual(['bia', 'ana']);
    expect(existsSync(no('aplicados', LOTE1))).toBe(true);
    expect(existsSync(no('aplicando', LOTE1))).toBe(false);
  });

  it('chave de aviso com defeito não faz o aplicar parar no meio', async () => {
    inscrever(ANA, 'ana');
    webpush.setVapidDetails.mockImplementation(() => {
      throw new Error('chave ruim');
    });
    const r = await aplicar('--todos');
    expect(r.texto).toMatch(/^AVISO aplicar: /m);
    expect(existsSync(no('aplicados', LOTE1))).toBe(true);
    expect(existsSync(no('aplicados', LOTE2))).toBe(true);
  });

  it('o web-push instalado desiste mesmo de um servidor que não responde', async () => {
    // Aqui é o pacote de verdade, contra um servidor deste PC que aceita a conexão e fica mudo.
    const real = await import('web-push');
    const abertas: Socket[] = [];
    const mudo = createServer((s) => void abertas.push(s));
    await new Promise<void>((ok) => mudo.listen(0, '127.0.0.1', ok));
    const chaves = real.generateVAPIDKeys();
    const inicio = Date.now();
    const envio = real.sendNotification(
      { endpoint: `https://127.0.0.1:${(mudo.address() as { port: number }).port}/x`, keys: { p256dh: chaves.publicKey, auth: randomBytes(16).toString('base64url') } },
      'oi',
      { timeout: 300, vapidDetails: { subject: 'https://exemplo.test/', ...chaves } },
    );
    await expect(envio).rejects.toThrow('Socket timeout');
    expect(Date.now() - inicio).toBeLessThan(5_000);
    for (const s of abertas) s.destroy();
    mudo.close();
  }, 10_000);
});

describe('aplicar interrompido no meio', () => {
  const doCaderno = () => banco.aprendizados.map((a) => a.texto);
  beforeEach(() => inscrever(ANA, 'ana'));

  it('a marca de andamento existe antes da primeira gravação e some no fim', async () => {
    lote(LOTE1, ANA, Q1, { itens: [item(Q1, ANA)] });
    let marcada = false;
    banco.espiar = (c) => {
      if (c.startsWith('update public.questoes')) marcada = existsSync(no('aplicando', LOTE1));
    };
    await aplicar('--todos');
    expect(marcada).toBe(true);
    expect(existsSync(no('aplicando', LOTE1))).toBe(false);
  });

  it('caiu nos aprendizados: rodar de novo completa, sem repetir comentário, aprendizado nem aviso', async () => {
    lote(LOTE1, ANA, Q1, { itens: [item(Q1, ANA)] });
    let inserts = 0;
    banco.cair = (c) => c.startsWith('insert into public.aprendizados') && ++inserts === 2;
    const r1 = await aplicar('--todos');
    expect(r1.codigo).toBe(1);
    expect(r1.texto).toMatch(new RegExp(`^AVISO aplicar: ${LOTE1}`, 'm'));
    expect(existsSync(no('comentarios', LOTE1))).toBe(true);
    const gravado = structuredClone(banco.questoes.get(Q1));

    banco.cair = () => false;
    const r2 = await aplicar('--todos');
    expect(r2.codigo).toBe(0);
    expect(banco.questoes.get(Q1)).toEqual(gravado);
    expect(doCaderno()).toEqual(APRENDIZADOS.map((a) => a.texto));
    expect(destinos()).toEqual(['ana']);
    expect(existsSync(no('aplicados', LOTE1))).toBe(true);
    expect(existsSync(no('aplicando', LOTE1))).toBe(false);
  });

  it('um arquivo que falha não impede os seguintes', async () => {
    lote(LOTE1, ANA, Q1, { itens: [item(Q1, ANA)] });
    lote(LOTE2, BIA, Q2, { itens: [item(Q2, BIA)] });
    inscrever(BIA, 'bia');
    banco.cair = (c) => c.startsWith('update public.questoes') && c.includes(Q1);
    await aplicar('--todos');
    expect(banco.questoes.get(Q2)?.status).toBe('comentada');
    expect(destinos()).toEqual(['bia']);
    expect(existsSync(no('comentarios', LOTE1))).toBe(true);
  });

  /** O que fica quando o com-limite (ou o PC desligado) mata o aplicar logo depois de gravar a questão. */
  function mortoDepoisDoComentario(lida_em: string | null = null) {
    lote(LOTE1, ANA, Q1, { itens: [item(Q1, ANA)] });
    banco.questoes.set(Q1, { status: 'comentada', comentario_monitor: structuredClone(comentario), lida_em });
    marca(LOTE1, { vezes: 1, avisadas: [] });
  }

  it('morto antes dos aprendizados e do aviso: rodar de novo faz os dois uma vez', async () => {
    mortoDepoisDoComentario();
    await aplicar('--todos');
    await aplicar('--todos');
    expect(doCaderno()).toEqual(APRENDIZADOS.map((a) => a.texto));
    expect(banco.aprendizados.every((a) => a.questoes.length === 1)).toBe(true);
    expect(destinos()).toEqual(['ana']);
  });

  it('vale também quando foi o Monitor que encontrou a resposta certa', async () => {
    lote(LOTE1, ANA, Q1, { itens: [item(Q1, ANA)] }, { ...questao(Q1), gabarito: '' });
    let inserts = 0;
    banco.cair = (c) => c.startsWith('insert into public.aprendizados') && ++inserts === 1;
    await aplicar('--todos');
    banco.cair = () => false;
    const r = await aplicar('--todos');
    expect(r.texto).toContain('retomada');
    expect(doCaderno()).toHaveLength(2);
  });

  it('se a pessoa já abriu a questão, completa o caderno e não avisa', async () => {
    mortoDepoisDoComentario('2026-12-29T13:00:00Z');
    await aplicar('--todos');
    expect(doCaderno()).toHaveLength(2);
    expect(destinos()).toEqual([]);
  });

  it('a pergunta liberada que já foi respondida também é avisada ao rodar de novo', async () => {
    const resposta = { relacionada: true, resposta: 'Calúnia imputa um crime.', fontes: [{ referencia: 'CP, art. 138' }] };
    lote(LOTE1, ANA, Q1, { itens: [{ questao_id: Q1, user_id: ANA, resposta_pergunta: resposta }] }, { ...questao(Q1), liberada: 'pergunta', pergunta: 'E calúnia?' });
    banco.questoes.set(Q1, { status: 'comentada', comentario_monitor: { ...comentario, resposta_pergunta: resposta }, lida_em: null });
    marca(LOTE1, { vezes: 1, avisadas: [] });
    await aplicar('--todos');
    expect(destinos()).toEqual(['ana']);
  });

  it('sem marca de andamento (nunca foi começado), questão já comentada é só pulada, como antes', async () => {
    mortoDepoisDoComentario();
    rmSync(no('aplicando', LOTE1));
    const r = await aplicar('--todos');
    expect(r.texto).toContain('já não está pendente');
    expect(doCaderno()).toEqual([]);
    expect(destinos()).toEqual([]);
    expect(existsSync(no('aplicados', LOTE1))).toBe(true);
  });

  describe('--retomar (a rodada automática sem lote novo)', () => {
    it('sem nada pela metade, não diz nada nem toca no banco', async () => {
      lote(LOTE1, ANA, Q1, { itens: [item(Q1, ANA)] }); // arquivo que um /monitor à mão acabou de gravar: não é daqui
      const r = await aplicar('--retomar');
      expect(r.texto).toBe('');
      expect(banco.consultas).toEqual([]);
    });

    it('termina o que parou há mais de 10 minutos', async () => {
      mortoDepoisDoComentario();
      marca(LOTE1, { vezes: 1, avisadas: [] }, 11);
      await aplicar('--retomar');
      expect(doCaderno()).toHaveLength(2);
      expect(destinos()).toEqual(['ana']);
      expect(existsSync(no('aplicando', LOTE1))).toBe(false);
    });

    it('não mexe no que começou agora há pouco (outro aplicar pode estar rodando)', async () => {
      mortoDepoisDoComentario();
      await aplicar('--retomar');
      expect(banco.consultas).toEqual([]);
    });

    it('depois de 5 vezes, para de tentar sozinho e deixa o arquivo lá', async () => {
      mortoDepoisDoComentario();
      marca(LOTE1, { vezes: 5, avisadas: [] }, 60);
      await aplicar('--retomar');
      expect(banco.consultas).toEqual([]);
      expect(existsSync(no('comentarios', LOTE1))).toBe(true);
    });

    it('marca cujo arquivo já saiu é apagada', async () => {
      marca(LOTE1, { vezes: 1, avisadas: [] }, 11);
      await aplicar('--retomar');
      expect(existsSync(no('aplicando', LOTE1))).toBe(false);
    });
  });
});

describe('agendado.ps1 e o aplicar', () => {
  const ps1 = readFileSync(resolve('scripts/monitor/agendado.ps1'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

  it('as linhas AVISO aplicar vão para o arquivo de avisos', () => {
    const bloco = ps1.match(/function Aplicar[\s\S]*?\n}/)?.[0] ?? '';
    expect(bloco).toMatch(/-match '\^AVISO aplicar:'[\s\S]*\$avisosLog/);
  });

  it('sem lote novo, retoma o que ficou pela metade, com limite de tempo, só se a checagem deu certo', () => {
    const bloco = ps1.match(/if \(-not \$novos\.Count\) \{[\s\S]*?\n}/)?.[0] ?? '';
    expect(bloco).toMatch(/\$codigo -eq 0 -and \(Test-Path [^\n]*monitor\\aplicando/);
    expect(bloco).toMatch(/com-limite\.mjs \$LIMITE_APLICAR \$node scripts\/monitor\/rodar\.mjs aplicar --retomar/);
    expect(bloco).toContain('$avisosLog');
    expect(bloco).toContain('exit 0');
  });
});
