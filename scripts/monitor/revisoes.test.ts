import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Pendente } from './esquema';
import { registrarTentativas, separarPorTentativa, type Tentativas } from './fila';
import {
  COLUNAS_DO_LOTE,
  esperandoOMonitor,
  faltaA0012,
  fraseDaLiberacao,
  lerLiberadas,
  prepararItem,
  situacaoDoBanco,
  SQL_LIBERADAS_QUESTAO,
  SQL_PERGUNTAS_LIBERADAS,
  SQL_REVISOES_PEDIDAS,
  sqlAtender,
  sqlDaGravacao,
  sqlResponderPergunta,
  type PerguntaLiberada,
  type QuestaoDoLote,
} from './revisoes';

const update = `update public.questoes set comentario_monitor = '{}'::jsonb, status = 'comentada', comentada_em = now(), atualizada_em = now()
       where id = 'q1' and user_id = 'u1' and status = 'pendente' returning id`;
const marca = {
  user_id: 'fdc2cc39-17e3-4939-8138-c6b0689db46c',
  questao_id: 'q1',
  texto: 'qual seu nome?',
  fora: { alvo: 'pergunta' as const, tipo: 'sobre_o_monitor' as const, motivo: "perguntou o nome d'ele" },
};

const questao = (id: string, extra: Partial<QuestaoDoLote> = {}): QuestaoDoLote => ({
  id,
  user_id: 'u1',
  materia: 'Direito Civil',
  assunto_id: null,
  banca: null,
  prova: null,
  formato: 'multipla',
  enunciado: 'Enunciado',
  texto_livre: null,
  alternativas: [{ letra: 'A', texto: 'x' }],
  marcada: null,
  gabarito: 'A',
  comentario: '',
  pergunta: 'isso é injúria?',
  criada_em: '2026-12-01T10:00:00Z',
  atualizada_em: '2026-12-01T10:00:00Z',
  ...extra,
});
const pergunta = (id: string): PerguntaLiberada => ({ ...questao(id), comentario_monitor: { versao: 1, pergunta_fora_do_estudo: true } });

describe('sqlAtender (a revisão só fecha se a questão foi gravada)', () => {
  it('uma instrução: o update da questão e o fechamento da revisão, que só lê de u', () => {
    const s = sqlAtender(update, 'q1', 'questao');
    expect(s).toMatch(/^with u as \(update public\.questoes .* returning id\)/s);
    expect(s).toMatch(/r as \(update public\.pedidos_revisao set atendida_em = now\(\)/);
    expect(s).toMatch(/questao_id in \(select id from u\)/);
    expect(s).toMatch(/alvo = 'questao' and situacao = 'liberada' and atendida_em is null/);
    expect(s).toMatch(/select id from u\s*$/);
    expect(s).not.toContain(';');
    expect(s).not.toContain('marcas_monitor');
  });
  it('alvo pergunta fecha só a revisão da pergunta', () => {
    expect(sqlAtender(update, 'q1', 'pergunta')).toMatch(/alvo = 'pergunta' and situacao = 'liberada'/);
  });
  it('com marca, um WITH só, três partes, nenhum "(with" dentro', () => {
    const s = sqlAtender(update, 'q1', 'questao', marca);
    expect(s.match(/\bwith\b/gi)).toHaveLength(1);
    expect(s).not.toMatch(/\(\s*with\b/i);
    expect(s).toMatch(/^with u as \(update public\.questoes .* returning id\),\s*m as \(insert into public\.marcas_monitor .* from u\),\s*r as \(update public\.pedidos_revisao /s);
    expect(s).toMatch(/select id from u\s*$/);
    expect(s).toContain("d''ele");
    expect(s).not.toContain(';');
  });
});

describe('sqlResponderPergunta (modo só a pergunta)', () => {
  const resposta = { relacionada: true, resposta: "Injúria ofende o decoro; d'água", fontes: [{ referencia: 'CP, art. 140' }] };
  it('tira pergunta_fora_do_estudo, põe resposta_pergunta e zera lida_em, só na comentada com a pergunta negada', () => {
    const s = sqlResponderPergunta('q1', 'u1', resposta);
    expect(s).toMatch(/^update public\.questoes/);
    expect(s).toContain(`comentario_monitor = (comentario_monitor - 'pergunta_fora_do_estudo') || jsonb_build_object('resposta_pergunta', `);
    expect(s).toMatch(/lida_em = null/);
    expect(s).toMatch(/atualizada_em = now\(\)/);
    expect(s).toMatch(/where id = 'q1' and user_id = 'u1' and status = 'comentada' and comentario_monitor \? 'pergunta_fora_do_estudo'/);
    expect(s).toMatch(/returning id\s*$/);
    expect(s).not.toMatch(/status = 'pendente'/);
  });
  it('escapa as aspas simples da resposta', () => {
    expect(sqlResponderPergunta('q1', 'u1', resposta)).toContain("d''água");
  });
  it('vai dentro do sqlAtender como qualquer update', () => {
    expect(sqlAtender(sqlResponderPergunta('q1', 'u1', resposta), 'q1', 'pergunta')).toMatch(/^with u as \(update public\.questoes .* returning id\)/s);
  });
});

describe('consultas das liberadas', () => {
  it('questões liberadas: pendentes com revisão da questão liberada e ainda não atendida', () => {
    expect(SQL_LIBERADAS_QUESTAO).toMatch(/status = 'pendente'/);
    expect(SQL_LIBERADAS_QUESTAO).toMatch(/alvo = 'questao' and r\.situacao = 'liberada' and r\.atendida_em is null/);
  });
  it('perguntas liberadas: comentadas com a pergunta negada, as colunas do lote, o comentário e a hora da liberação', () => {
    expect(SQL_PERGUNTAS_LIBERADAS).toMatch(/status = 'comentada'/);
    expect(SQL_PERGUNTAS_LIBERADAS).toMatch(/alvo = 'pergunta' and r\.situacao = 'liberada' and r\.atendida_em is null/);
    expect(SQL_PERGUNTAS_LIBERADAS).toMatch(/comentario_monitor \? 'pergunta_fora_do_estudo'/);
    expect(SQL_PERGUNTAS_LIBERADAS).toMatch(/r\.decidida_em as atualizada_em/);
    expect(SQL_PERGUNTAS_LIBERADAS).toMatch(/q\.comentario_monitor/);
    for (const c of COLUNAS_DO_LOTE) expect(SQL_PERGUNTAS_LIBERADAS).toContain(`q.${c}`);
  });
  it('revisões pedidas: protocolo, alvo, id da questão, começo do id da pessoa e data, mais antigas primeiro', () => {
    expect(SQL_REVISOES_PEDIDAS).toMatch(/q\.protocolo/);
    expect(SQL_REVISOES_PEDIDAS).toMatch(/r\.alvo/);
    expect(SQL_REVISOES_PEDIDAS).toMatch(/r\.questao_id/);
    expect(SQL_REVISOES_PEDIDAS).toMatch(/left\(r\.user_id::text, 8\)/);
    expect(SQL_REVISOES_PEDIDAS).toMatch(/r\.pedida_em/);
    expect(SQL_REVISOES_PEDIDAS).toMatch(/r\.situacao = 'pedida'/);
    expect(SQL_REVISOES_PEDIDAS).toMatch(/order by r\.pedida_em\s*$/);
  });
});

describe('lerLiberadas', () => {
  it('com dados: os ids das questões liberadas e as perguntas liberadas', async () => {
    const r = await lerLiberadas(async (q) => (q === SQL_LIBERADAS_QUESTAO ? [{ id: 'q1' }, { id: 'q2' }] : q === SQL_PERGUNTAS_LIBERADAS ? [pergunta('p1')] : []));
    expect([...r.questoes]).toEqual(['q1', 'q2']);
    expect(r.perguntas.map((p) => p.id)).toEqual(['p1']);
    expect(r.aviso).toBeNull();
  });
  it('sem a 0012 no banco (42P01): conjuntos vazios e aviso com o começo da mensagem', async () => {
    const r = await lerLiberadas(async () => {
      throw new Error('Supabase 400: {"message":"Failed to run sql query: ERROR: 42P01: relation \\"public.pedidos_revisao\\" does not exist"}');
    });
    expect(r.questoes.size).toBe(0);
    expect(r.perguntas).toEqual([]);
    expect(r.aviso).toMatch(/0012/);
    expect(r.aviso).toContain('Supabase 400');
  });
  it('outro erro lança: a rodada falha e nada liberado é negado por engano', async () => {
    await expect(
      lerLiberadas(async () => {
        throw new Error('Supabase 500: {"message":"upstream timeout"}');
      }),
    ).rejects.toThrow(/Supabase 500/);
  });
  it('só o 42P01 vira vazio: um 42883 (função da 0012 que falta) também lança', async () => {
    await expect(
      lerLiberadas(async () => {
        throw new Error('Supabase 400: {"message":"Failed to run sql query: ERROR: 42883: function public.rev_liberar(unknown, unknown, unknown) does not exist"}');
      }),
    ).rejects.toThrow(/42883/);
  });
});

describe('aplicar: a situação no banco vale mais que a do lote (arquivo antigo aplicado de novo)', () => {
  const U = 'aaaaaaaa-0000-4000-8000-000000000001';
  // Como o exportar de antes gravava: sem `liberada`.
  const doLote: Pendente = {
    id: 'q1',
    materia: 'Penal',
    formato: 'multipla',
    pergunta: '',
    alternativas: [
      { letra: 'A', texto: 'x' },
      { letra: 'B', texto: 'y' },
    ],
  };
  const comentario = {
    versao: 1,
    resposta_oficial: { letra: 'B', confere: true },
    alternativas: [
      { letra: 'A', correta: false, explicacao: 'Errada porque...' },
      { letra: 'B', correta: true, explicacao: 'Certa porque...' },
    ],
    sobre_o_que_voce_escreveu: { acertou: [], ajustar: [], faltou: [] },
    complemento: [],
    parecidas: [],
    fontes: [{ referencia: 'CP, art. 15' }],
  };
  const itemNormal = { questao_id: 'q1', user_id: U, comentario };
  const itemNegando = { questao_id: 'q1', user_id: U, fora_do_estudo: { alvo: 'questao', tipo: 'fora_do_estudo', motivo: 'viagem' } };
  const banco = { questoes: new Set(['q1']), perguntas: [] };
  const updateQ1 = `update public.questoes set comentario_monitor = '{}'::jsonb, status = 'comentada', comentada_em = now(), atualizada_em = now()
       where id = 'q1' and user_id = '${U}' and status = 'pendente' returning id`;

  it('lote antigo sem liberada: questão liberada no banco não é negada de novo (recusada)', () => {
    const r = prepararItem(itemNegando, doLote, banco, U);
    expect(r.q?.liberada).toBe('questao');
    expect(r.erros.join(' ')).toMatch(/questão liberada pelo dono: não aceita fora_do_estudo/);
    // Controle: só com o lote (a simulação, que não lê o banco), o mesmo item passaria.
    expect(prepararItem(itemNegando, doLote, null, U).erros).toEqual([]);
  });
  it('lote antigo com comentário normal numa questão liberada fecha a revisão (usa sqlAtender)', () => {
    const r = prepararItem(itemNormal, doLote, banco, U);
    expect(r.erros).toEqual([]);
    const s = sqlDaGravacao(updateQ1, r.q!, null);
    expect(s).toMatch(/^with u as \(update public\.questoes .* returning id\),\s*r as \(update public\.pedidos_revisao set atendida_em = now\(\)/s);
    expect(s).toMatch(/alvo = 'questao' and situacao = 'liberada'/);
    // Sem liberada (nem no lote nem no banco), a gravação é o update de sempre.
    expect(sqlDaGravacao(updateQ1, prepararItem(itemNormal, doLote, null, U).q!, null)).toBe(updateQ1);
  });
  it('questão liberada com a pergunta negada: a marca vai no mesmo WITH do sqlAtender', () => {
    const fora = { alvo: 'pergunta' as const, tipo: 'sobre_o_monitor' as const, motivo: 'perguntou o nome' };
    const m = { user_id: U, questao_id: 'q1', texto: 'qual seu nome?', fora };
    const s = sqlDaGravacao(updateQ1, situacaoDoBanco(doLote, banco), m);
    expect(s).toMatch(/^with u as \(update public\.questoes .* returning id\),\s*m as \(insert into public\.marcas_monitor .* from u\),\s*r as \(update public\.pedidos_revisao /s);
    // Sem liberada: o sqlComMarca de sempre (insert no nível de cima, sem fechar revisão).
    const sem = sqlDaGravacao(updateQ1, doLote, m);
    expect(sem).toMatch(/returning id\)\s*insert into public\.marcas_monitor/);
    expect(sem).not.toContain('pedidos_revisao');
  });
  it('pergunta liberada no banco: o item vira modo só a pergunta, e o comentário inteiro de um lote antigo é recusado', () => {
    const comPergunta: Pendente = { ...doLote, pergunta: 'qual seu nome?' };
    const bancoPergunta = { questoes: new Set<string>(), perguntas: [pergunta('q1')] };
    const r = prepararItem({ ...itemNormal, fora_do_estudo: { alvo: 'pergunta', tipo: 'sobre_o_monitor', motivo: 'nome' } }, comPergunta, bancoPergunta, U);
    expect(r.q?.liberada).toBe('pergunta');
    expect(r.erros.join(' ')).toMatch(/modo só a pergunta: mande apenas resposta_pergunta/);
  });
  it('o banco só acrescenta: o liberada do lote fica quando o banco não diz nada, e sem banco nada muda', () => {
    const vazio = { questoes: new Set<string>(), perguntas: [] };
    expect(situacaoDoBanco({ ...doLote, liberada: 'pergunta' }, vazio).liberada).toBe('pergunta');
    expect(situacaoDoBanco(doLote, vazio).liberada).toBeUndefined();
    expect(situacaoDoBanco(doLote, null)).toBe(doLote);
  });
  it('item de outra pessoa continua recusado', () => {
    expect(prepararItem({ ...itemNormal, user_id: 'outra' }, doLote, banco, U).erros.join(' ')).toMatch(/user_id diferente do lote/);
  });
  it('fiação do aplicar: lê as liberadas fora da simulação, prepara cada item com elas e só grava pela sqlDaGravacao', () => {
    const fonte = readFileSync(new URL('./aplicar.ts', import.meta.url), 'utf8');
    expect(fonte).toMatch(/SIMULAR \? null : await lerLiberadas\(\)/);
    expect(fonte).toMatch(/prepararItem\([^\n]*liberadasNoBanco/);
    // Ninguém valida nem grava por fora da situação do banco.
    expect(fonte).not.toMatch(/validarItem\(/);
    expect(fonte).not.toMatch(/sqlComMarca\(/);
    expect(fonte.match(/sqlDaGravacao\(/g)?.length).toBe(2);
  });
});

describe('esperando o Monitor (pendentes e perguntas liberadas, na mesma fila)', () => {
  it('a pendente leva liberada "questao" ou null; a pergunta liberada vira item "pergunta" com o comentário de contexto', () => {
    const fila = esperandoOMonitor([questao('q1'), questao('q2')], { questoes: new Set(['q2']), perguntas: [pergunta('p1')] });
    expect(fila.map((q) => [q.id, q.liberada])).toEqual([
      ['q1', null],
      ['q2', 'questao'],
      ['p1', 'pergunta'],
    ]);
    expect(fila[2].comentario_existente).toEqual({ versao: 1, pergunta_fora_do_estudo: true });
    expect('comentario_monitor' in fila[2]).toBe(false);
  });
  it('pergunta liberada que falha 3 vezes vira DESISTIU', () => {
    const inicio = Date.parse('2026-12-15T12:00:00Z');
    let t: Tentativas = {};
    for (let rodada = 0; rodada < 3; rodada++) {
      const agora = new Date(inicio + rodada * 61 * 60_000);
      const fila = esperandoOMonitor([], { questoes: new Set(), perguntas: [pergunta('p1')] });
      const r = separarPorTentativa(fila.map((q) => q.id), t, agora, 60, 3);
      expect(r.vai).toEqual(['p1']);
      // A rodada falhou: a pergunta continua esperando, e a tentativa fica guardada.
      t = registrarTentativas(t, r.vai, fila.map((q) => q.id), agora);
    }
    const fila = esperandoOMonitor([], { questoes: new Set(), perguntas: [pergunta('p1')] });
    expect(separarPorTentativa(fila.map((q) => q.id), t, new Date(inicio + 4 * 61 * 60_000), 60, 3).desistiu).toEqual(['p1']);
  });
});

describe('desmarcar (liberar pelo PC)', () => {
  it('nada_a_liberar: a frase combinada', () => {
    expect(fraseDaLiberacao({ erro: 'nada_a_liberar' })).toBe('Esta questão não está negada (ou a pergunta não foi negada). Nada mudou.');
  });
  it('questão liberada: protocolo, o que aconteceu e as marcas', () => {
    const f = fraseDaLiberacao({ ok: true, protocolo: 'EM-7K3QX', alvo: 'questao', com_pedido: true, marcas: 1 });
    expect(f).toMatch(/^EM-7K3QX: /);
    expect(f).toMatch(/fila do Monitor/);
    expect(f).toMatch(/pedido de revisão/i);
    expect(f).toMatch(/1 marca\(s\) apagada\(s\)/);
  });
  it('pergunta liberada sem pedido da pessoa', () => {
    const f = fraseDaLiberacao({ ok: true, protocolo: 'EM-7K3QX', alvo: 'pergunta', com_pedido: false, marcas: 0 });
    expect(f).toMatch(/só a pergunta/);
    expect(f).toMatch(/sem pedido/i);
  });
  it('questão que não existe', () => {
    expect(fraseDaLiberacao({ erro: 'nao_existe' })).toMatch(/Nada mudou\.$/);
  });
  it('falta a 0012: tabela ou função que não existe', () => {
    expect(faltaA0012(new Error('Supabase 400: ERROR: 42P01: relation "public.pedidos_revisao" does not exist'))).toBe(true);
    expect(faltaA0012(new Error('Supabase 400: ERROR: 42883: function public.rev_liberar(unknown, unknown, unknown) does not exist'))).toBe(true);
    expect(faltaA0012(new Error('Supabase 500: upstream timeout'))).toBe(false);
    expect(faltaA0012(new Error('Supabase 400: ERROR: 42883: operator does not exist: jsonb ? integer'))).toBe(false);
  });
});
