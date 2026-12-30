// O store das questões com um Supabase de mentira: o banco velho (sem pedidos_revisao nem minhas_regras) não derruba a tela,
// e o botão "Pedir revisão" chama a RPC uma vez só. O navegar roda no modo local, que não passa por nada disso.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Erro = { message: string; code?: string };
type Resposta = { data: unknown; error: Erro | null };
type Gerador = () => Resposta | Promise<Resposta>;

const falso = vi.hoisted(() => ({ cliente: null as unknown }));
vi.mock('./backend', () => ({
  get supabase() {
    return falso.cliente;
  },
  modoLocal: false,
}));

import { carregar, estadoAtual, pedirRevisao, salvarQuestao } from './questoesStore';
import type { Questao } from './questoes';
import { montarQuestao, rascunhoVazio } from './rascunhoQuestao';
import type { PedidoRevisao } from './pedidosRevisao';

/** Cliente falso: cada tabela e cada RPC devolve o que o teste mandar; guarda as chamadas. */
function criarCliente(tabelas: Record<string, Gerador>, rpcs: Record<string, (args: unknown) => Resposta | Promise<Resposta>>) {
  const consultas: { tabela: string; metodos: string[] }[] = [];
  const chamadas: [string, unknown][] = [];
  const cliente = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }) },
    from(tabela: string) {
      const c = { tabela, metodos: [] as string[] };
      consultas.push(c);
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'order', 'eq', 'update', 'insert', 'delete', 'maybeSingle', 'single'])
        q[m] = () => {
          c.metodos.push(m);
          return q;
        };
      q.then = (ok: (r: Resposta) => unknown, falhou: (e: unknown) => unknown) =>
        Promise.resolve()
          .then(() => (tabelas[tabela] ?? (() => ({ data: [], error: null })))())
          .then(ok, falhou);
      return q;
    },
    async rpc(nome: string, args?: unknown) {
      chamadas.push([nome, args]);
      const f = rpcs[nome];
      if (!f) return { data: null, error: { message: `Could not find the function public.${nome}`, code: 'PGRST202' } };
      return f(args);
    },
  };
  falso.cliente = cliente;
  return { consultas, chamadas, leiturasDe: (t: string) => consultas.filter((c) => c.tabela === t).length };
}

const questao = (id: string, status: Questao['status']): Questao => ({
  ...montarQuestao({ ...rascunhoVazio(), materia: 'Direito Penal', texto: 'Qual é o prazo?\na) Dez dias\nb) Vinte dias', gabarito: 'A' })!,
  id,
  protocolo: `EM-${id.toUpperCase()}AAA`,
  status,
  comentario_monitor: null,
  comentada_em: null,
  lida_em: null,
  criada_em: '2026-12-14T10:00:00Z',
  atualizada_em: '2026-12-14T10:00:00Z',
});
const revisao = (questao_id: string, situacao: PedidoRevisao['situacao'] = 'pedida'): PedidoRevisao => ({
  id: `r-${questao_id}`,
  questao_id,
  alvo: 'questao',
  situacao,
  pedida_em: '2026-12-15T10:00:00Z',
  recado: null,
  atendida_em: null,
});
const ok = (data: unknown): Gerador => () => ({ data, error: null });

afterEach(() => {
  falso.cliente = null;
  vi.unstubAllGlobals();
});

describe('carregar com o banco de antes da 0012', () => {
  it('erro em pedidos_revisao e em minhas_regras: as questões carregam, sem os estados da revisão e sem erro na tela', async () => {
    criarCliente(
      {
        questoes: ok([questao('q1', 'nao_comentada')]),
        aprendizados: ok([]),
        pedidos_revisao: () => ({ data: null, error: { message: 'relation "public.pedidos_revisao" does not exist', code: '42P01' } }),
      },
      {},
    );
    await carregar();
    const e = estadoAtual();
    expect(e.questoes.map((q) => q.id)).toEqual(['q1']);
    expect(e.revisoes).toEqual([]);
    expect(e.podeRepetir).toBe(false);
    expect(e.erro).toBeNull();
    expect(e.semTabelas).toBe(false);
    expect(e.carregando).toBe(false);
  });
  it('as duas leituras estourando (rede) também não viram erro da tela', async () => {
    criarCliente(
      { questoes: ok([questao('q1', 'nao_comentada')]), aprendizados: ok([]), pedidos_revisao: () => Promise.reject(new Error('Failed to fetch')) },
      { minhas_regras: () => Promise.reject(new Error('Failed to fetch')) },
    );
    await carregar();
    const e = estadoAtual();
    expect(e.questoes).toHaveLength(1);
    expect(e.revisoes).toEqual([]);
    expect(e.podeRepetir).toBe(false);
    expect(e.erro).toBeNull();
  });
  it('com a 0012: lê as revisões e a regra de pedir de novo (só true vale)', async () => {
    const { chamadas } = criarCliente(
      { questoes: ok([questao('q1', 'nao_comentada')]), aprendizados: ok([]), pedidos_revisao: ok([revisao('q1', 'mantida')]) },
      { minhas_regras: () => ({ data: { 'revisao.repetir_depois_de_mantida': true }, error: null }) },
    );
    await carregar();
    expect(estadoAtual().revisoes).toEqual([revisao('q1', 'mantida')]);
    expect(estadoAtual().podeRepetir).toBe(true);
    expect(chamadas).toEqual([
      ['minhas_regras', undefined],
      ['minha_cota_do_monitor', undefined],
    ]);
    for (const valor of [false, 'true', null]) {
      criarCliente({ questoes: ok([]), aprendizados: ok([]) }, { minhas_regras: () => ({ data: { 'revisao.repetir_depois_de_mantida': valor }, error: null }) });
      await carregar();
      expect(estadoAtual().podeRepetir).toBe(false);
    }
  });
});

describe('a cota do Monitor no mês', () => {
  const cota = { garantidas: 3, bonus: 3, usadas: 2, restam: 4, volta_em: '2027-01-01' };
  const tabelas = { questoes: ok([questao('q1', 'pendente')]), aprendizados: ok([]) };
  it('lê a da pessoa; null do banco (cobrança desligada) é sem limite', async () => {
    criarCliente(tabelas, { minha_cota_do_monitor: () => ({ data: cota, error: null }) });
    await carregar();
    expect(estadoAtual().cota).toEqual(cota);
    criarCliente(tabelas, { minha_cota_do_monitor: () => ({ data: null, error: null }) });
    await carregar();
    expect(estadoAtual().cota).toBeNull();
  });
  it('banco sem a 020 ou rede caindo: as questões carregam sem falar em cota', async () => {
    const semRede: Record<string, () => Promise<Resposta>> = { minha_cota_do_monitor: () => Promise.reject(new Error('Failed to fetch')) };
    for (const rpcs of [{}, semRede]) {
      criarCliente(tabelas, rpcs);
      await carregar();
      expect(estadoAtual().questoes).toHaveLength(1);
      expect(estadoAtual().cota).toBeNull();
      expect(estadoAtual().erro).toBeNull();
    }
  });
});

describe('pedir revisão', () => {
  let tabelas: Record<string, Gerador>;
  let cliente: ReturnType<typeof criarCliente>;
  let resposta: Resposta;
  beforeEach(async () => {
    tabelas = { questoes: ok([questao('q1', 'nao_comentada')]), aprendizados: ok([]), pedidos_revisao: ok([]) };
    resposta = { data: { situacao: 'pedida' }, error: null };
    cliente = criarCliente(tabelas, { minhas_regras: ok({}), pedir_revisao: () => resposta });
    await carregar();
  });
  const pedidos = () => cliente.chamadas.filter(([nome]) => nome === 'pedir_revisao');

  it('chama pedir_revisao uma vez, com a questão e o alvo, e em "pedida" relê as revisões', async () => {
    const antes = cliente.leiturasDe('pedidos_revisao');
    tabelas.pedidos_revisao = ok([revisao('q1')]);
    expect(await pedirRevisao('q1', 'questao')).toBeNull();
    expect(pedidos()).toEqual([['pedir_revisao', { p_questao: 'q1', p_alvo: 'questao' }]]);
    expect(cliente.leiturasDe('pedidos_revisao')).toBe(antes + 1);
    expect(estadoAtual().revisoes).toEqual([revisao('q1')]);
  });
  it('dois toques seguidos: um pedido só', async () => {
    const [a, b] = await Promise.all([pedirRevisao('q1', 'questao'), pedirRevisao('q1', 'questao')]);
    expect([a, b]).toEqual([null, null]);
    expect(pedidos()).toHaveLength(1);
  });
  it('a pergunta vai com o alvo pergunta', async () => {
    await pedirRevisao('q1', 'pergunta');
    expect(pedidos()).toEqual([['pedir_revisao', { p_questao: 'q1', p_alvo: 'pergunta' }]]);
  });
  it('limite: devolve a mensagem e não relê', async () => {
    resposta = { data: { situacao: 'limite', limite: 3 }, error: null };
    const antes = cliente.leiturasDe('pedidos_revisao');
    expect(await pedirRevisao('q1', 'questao')).toBe('Você já pediu 3 revisões hoje.');
    expect(cliente.leiturasDe('pedidos_revisao')).toBe(antes);
  });
  it('erro na chamada ou resposta sem forma: tente de novo', async () => {
    resposta = { data: null, error: { message: 'JWT expired' } };
    expect(await pedirRevisao('q1', 'questao')).toBe('Não consegui pedir a revisão. Tente de novo.');
    resposta = { data: 'pedida', error: null };
    expect(await pedirRevisao('q1', 'questao')).toBe('Não consegui pedir a revisão. Tente de novo.');
  });
  it('pedida e a releitura falha: a revisão aparece assim mesmo (o botão some)', async () => {
    tabelas.pedidos_revisao = () => ({ data: null, error: { message: 'timeout' } });
    expect(await pedirRevisao('q1', 'questao')).toBeNull();
    expect(estadoAtual().revisoes).toMatchObject([{ questao_id: 'q1', alvo: 'questao', situacao: 'pedida' }]);
  });
});

describe('editar questão travada', () => {
  const dados = montarQuestao({ ...rascunhoVazio(), materia: 'Direito Penal', texto: 'Outro texto\na) Um\nb) Dois', gabarito: 'B' })!;
  const MENSAGEM = 'Esta questão já foi comentada ou está em revisão e não pode mais ser editada.';
  it('o banco recusa com questao_congelada: a mensagem de questão travada', async () => {
    criarCliente({ questoes: () => ({ data: null, error: { message: 'questao_congelada', code: 'P0001' } }) }, {});
    await expect(salvarQuestao('q1', dados)).rejects.toThrow(MENSAGEM);
  });
  it('nenhuma linha (já saiu de pendente): a mesma mensagem', async () => {
    criarCliente({ questoes: ok(null) }, {});
    await expect(salvarQuestao('q1', dados)).rejects.toThrow(MENSAGEM);
  });
});

describe('modo local (telas de exemplo)', () => {
  let guardado: Record<string, string>;
  beforeEach(async () => {
    falso.cliente = null;
    guardado = { 'revisemais:questoes': JSON.stringify({ questoes: [questao('q1', 'nao_comentada'), questao('q2', 'pendente')], aprendizados: [] }) };
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado[k] ?? null,
      setItem: (k: string, v: string) => void (guardado[k] = v),
      removeItem: (k: string) => void delete guardado[k],
    });
    await carregar();
  });
  const noAparelho = () => (JSON.parse(guardado['revisemais:questoes']).revisoes ?? []) as PedidoRevisao[];

  it('um toque grava uma revisão no aparelho; dois toques seguidos, uma só', async () => {
    await Promise.all([pedirRevisao('q1', 'questao'), pedirRevisao('q1', 'questao')]);
    expect(noAparelho()).toMatchObject([{ questao_id: 'q1', alvo: 'questao', situacao: 'pedida' }]);
    expect(estadoAtual().revisoes).toHaveLength(1);
    expect(await pedirRevisao('q1', 'questao')).toBe('A revisão já foi pedida.');
    expect(noAparelho()).toHaveLength(1);
  });
  it('questão que não está negada não ganha revisão', async () => {
    expect(await pedirRevisao('q2', 'questao')).toBe('Esta questão não pode ter revisão agora. Atualize a página.');
    expect(await pedirRevisao('q1', 'pergunta')).toBe('Esta questão não pode ter revisão agora. Atualize a página.');
    expect(noAparelho()).toEqual([]);
  });
  it('pendente com revisão não pode ser editada', async () => {
    guardado['revisemais:questoes'] = JSON.stringify({ questoes: [questao('q2', 'pendente')], aprendizados: [], revisoes: [revisao('q2', 'liberada')] });
    await carregar();
    await expect(salvarQuestao('q2', montarQuestao({ ...rascunhoVazio(), materia: 'X', texto: 'Y\na) a\nb) b', gabarito: 'A' })!)).rejects.toThrow(
      'Esta questão já foi comentada ou está em revisão e não pode mais ser editada.',
    );
  });
});
