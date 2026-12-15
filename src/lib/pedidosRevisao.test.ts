import { describe, expect, it } from 'vitest';
import { mensagemDoPedido, perguntaLiberada, questaoNegada, situacaoDaQuestao, type AlvoRevisao, type PedidoRevisao } from './pedidosRevisao';

const negada = { id: 'q1', status: 'nao_comentada' as const, lida_em: null, comentario_monitor: null };
const pendente = { id: 'q1', status: 'pendente' as const, lida_em: null, comentario_monitor: null };
const comentario = (extra: Record<string, unknown> = {}) => ({ versao: 1, resposta_oficial: { letra: 'C', confere: true }, fontes: [{ referencia: 'CP, art. 15' }], ...extra });
const perguntaNegada = { id: 'q1', status: 'comentada' as const, lida_em: null, comentario_monitor: comentario({ pergunta_fora_do_estudo: true }) };

let n = 0;
const rev = (situacao: PedidoRevisao['situacao'], extra: Partial<PedidoRevisao> = {}): PedidoRevisao => ({
  id: `r${++n}`,
  questao_id: 'q1',
  alvo: 'questao' as AlvoRevisao,
  situacao,
  pedida_em: '2026-12-15T10:00:00Z',
  recado: null,
  atendida_em: null,
  ...extra,
});
const pergunta = (situacao: PedidoRevisao['situacao'], extra: Partial<PedidoRevisao> = {}) => rev(situacao, { alvo: 'pergunta', ...extra });

describe('situação da questão: questão negada', () => {
  it('nenhuma revisão: Negada, com o botão Pedir revisão', () => {
    expect(situacaoDaQuestao(negada, [], false)).toEqual({ selo: 'Negada', classe: 'negada', pedir: 'questao', textoDoBotao: 'Pedir revisão', recado: null, editavel: false });
  });
  it('revisão pedida: aguardando, sem botão', () => {
    const s = situacaoDaQuestao(negada, [rev('pedida')], true);
    expect(s.selo).toBe('Revisão pedida · aguardando');
    expect(s.pedir).toBeNull();
    expect(s.textoDoBotao).toBeNull();
    expect(s.editavel).toBe(false);
  });
  it('revisão liberada e a questão ainda negada (o Monitor não atendeu): aguardando, sem botão', () => {
    const s = situacaoDaQuestao(negada, [rev('liberada')], true);
    expect(s.selo).toBe('Revisão pedida · aguardando');
    expect(s.pedir).toBeNull();
    expect(s.textoDoBotao).toBeNull();
    expect(s.editavel).toBe(false);
  });
  it('revisão mantida: revisão concluída, com o recado, sem botão quando não pode repetir', () => {
    const s = situacaoDaQuestao(negada, [rev('mantida', { recado: 'Viagem não é assunto de concurso.' })], false);
    expect(s).toEqual({ selo: 'Negada · revisão concluída', classe: 'negada', pedir: null, textoDoBotao: null, recado: 'Viagem não é assunto de concurso.', editavel: false });
  });
  it('revisão mantida e pode repetir: o botão Pedir revisão volta', () => {
    const s = situacaoDaQuestao(negada, [rev('mantida', { recado: null })], true);
    expect(s.selo).toBe('Negada · revisão concluída');
    expect(s.pedir).toBe('questao');
    expect(s.textoDoBotao).toBe('Pedir revisão');
    expect(s.recado).toBeNull();
  });
});

describe('situação da questão: pendente', () => {
  it('sem revisão: Aguardando o Monitor e dá para editar', () => {
    expect(situacaoDaQuestao(pendente, [], false)).toEqual({ selo: 'Aguardando o Monitor', classe: 'aguardando', pedir: null, textoDoBotao: null, recado: null, editavel: true });
  });
  it('com qualquer revisão (liberada, de qualquer alvo): Aguardando o Monitor e não dá para editar', () => {
    for (const r of [rev('liberada'), rev('pedida'), rev('mantida'), pergunta('liberada', { atendida_em: '2026-12-15T11:00:00Z' })]) {
      const s = situacaoDaQuestao(pendente, [r], true);
      expect(s.selo).toBe('Aguardando o Monitor');
      expect(s.pedir).toBeNull();
      expect(s.editavel).toBe(false);
    }
  });
});

describe('situação da questão: comentada com a pergunta negada', () => {
  it('nenhuma revisão da pergunta: botão Pedir revisão da pergunta', () => {
    expect(situacaoDaQuestao(perguntaNegada, [], false)).toEqual({
      selo: 'Comentada · pergunta negada',
      classe: 'negada',
      pedir: 'pergunta',
      textoDoBotao: 'Pedir revisão da pergunta',
      recado: null,
      editavel: false,
    });
  });
  it('revisão da pergunta pedida', () => {
    const s = situacaoDaQuestao(perguntaNegada, [pergunta('pedida')], true);
    expect(s.selo).toBe('Comentada · revisão da pergunta pedida');
    expect(s.pedir).toBeNull();
    expect(s.textoDoBotao).toBeNull();
    expect(s.editavel).toBe(false);
  });
  it('revisão da pergunta liberada: aguardando o Monitor', () => {
    const s = situacaoDaQuestao(perguntaNegada, [pergunta('liberada')], true);
    expect(s.selo).toBe('Comentada · pergunta aguardando o Monitor');
    expect(s.pedir).toBeNull();
    expect(s.textoDoBotao).toBeNull();
    expect(s.editavel).toBe(false);
  });
  it('revisão da pergunta mantida: revisão concluída com o recado; o botão só se pode repetir', () => {
    const r = pergunta('mantida', { recado: 'A pergunta é sobre o Monitor, não sobre a matéria.' });
    const sem = situacaoDaQuestao(perguntaNegada, [r], false);
    expect(sem).toEqual({
      selo: 'Comentada · pergunta negada · revisão concluída',
      classe: 'negada',
      pedir: null,
      textoDoBotao: null,
      recado: 'A pergunta é sobre o Monitor, não sobre a matéria.',
      editavel: false,
    });
    const com = situacaoDaQuestao(perguntaNegada, [r], true);
    expect(com.pedir).toBe('pergunta');
    expect(com.textoDoBotao).toBe('Pedir revisão da pergunta');
    expect(com.recado).toBe('A pergunta é sobre o Monitor, não sobre a matéria.');
  });
});

describe('situação da questão: comentada sem pergunta negada', () => {
  it('o selo de hoje: Comentada · nova ou Comentada, sem botão', () => {
    const nova = { id: 'q1', status: 'comentada' as const, lida_em: null, comentario_monitor: comentario() };
    expect(situacaoDaQuestao(nova, [], true)).toEqual({ selo: 'Comentada · nova', classe: 'nova', pedir: null, textoDoBotao: null, recado: null, editavel: false });
    expect(situacaoDaQuestao({ ...nova, lida_em: '2026-12-15T12:00:00Z' }, [], true)).toEqual({ selo: 'Comentada', classe: 'lida', pedir: null, textoDoBotao: null, recado: null, editavel: false });
  });
  it('a revisão da questão já atendida não muda o selo da comentada', () => {
    const nova = { id: 'q1', status: 'comentada' as const, lida_em: null, comentario_monitor: comentario() };
    const s = situacaoDaQuestao(nova, [rev('liberada', { atendida_em: '2026-12-15T11:00:00Z' })], true);
    expect(s.selo).toBe('Comentada · nova');
    expect(s.pedir).toBeNull();
  });
});

describe('qual revisão vale', () => {
  it('vale a revisão mais recente do alvo', () => {
    const antiga = rev('mantida', { pedida_em: '2026-12-10T10:00:00Z', recado: 'antigo' });
    const nova = rev('pedida', { pedida_em: '2026-12-15T10:00:00Z' });
    expect(situacaoDaQuestao(negada, [antiga, nova], true).selo).toBe('Revisão pedida · aguardando');
    expect(situacaoDaQuestao(negada, [nova, antiga], true).selo).toBe('Revisão pedida · aguardando');
    // A mais nova mantida, depois de uma pedida antiga: concluída.
    const mantidaNova = rev('mantida', { pedida_em: '2026-12-16T10:00:00Z', recado: 'novo' });
    const s = situacaoDaQuestao(negada, [nova, mantidaNova, antiga], false);
    expect(s.selo).toBe('Negada · revisão concluída');
    expect(s.recado).toBe('novo');
  });
  it('a revisão de um alvo não vale para o outro', () => {
    expect(situacaoDaQuestao(negada, [pergunta('pedida')], false).selo).toBe('Negada');
    expect(situacaoDaQuestao(perguntaNegada, [rev('pedida')], false).selo).toBe('Comentada · pergunta negada');
  });
  it('revisão de outra questão não conta', () => {
    const outra = (r: PedidoRevisao) => ({ ...r, questao_id: 'q2' });
    expect(situacaoDaQuestao(negada, [outra(rev('pedida'))], false)).toMatchObject({ selo: 'Negada', pedir: 'questao' });
    expect(situacaoDaQuestao(pendente, [outra(rev('liberada'))], false).editavel).toBe(true);
    expect(situacaoDaQuestao(perguntaNegada, [outra(pergunta('mantida', { recado: 'x' }))], false)).toMatchObject({ selo: 'Comentada · pergunta negada', recado: null });
  });
  it('comentario_monitor ilegível não quebra', () => {
    for (const c of ['texto', 42, null, undefined, [], { pergunta_fora_do_estudo: 'true' }, { pergunta_fora_do_estudo: 1 }]) {
      const q = { id: 'q1', status: 'comentada' as const, lida_em: null, comentario_monitor: c };
      expect(() => situacaoDaQuestao(q, [pergunta('pedida')], true)).not.toThrow();
      expect(situacaoDaQuestao(q, [], true)).toMatchObject({ selo: 'Comentada · nova', pedir: null });
    }
  });
});

describe('pergunta liberada (some a frase "o Monitor não respondeu")', () => {
  it('a última revisão da pergunta é liberada: sim', () => {
    expect(perguntaLiberada('q1', [pergunta('liberada')])).toBe(true);
    expect(perguntaLiberada('q1', [pergunta('liberada', { atendida_em: '2026-12-15T11:00:00Z' })])).toBe(true);
  });
  it('sem revisão da pergunta, pedida ou mantida: não', () => {
    expect(perguntaLiberada('q1', [])).toBe(false);
    expect(perguntaLiberada('q1', [pergunta('pedida')])).toBe(false);
    expect(perguntaLiberada('q1', [pergunta('mantida', { recado: 'x' })])).toBe(false);
  });
  it('vale a mais recente, só do alvo pergunta e só desta questão', () => {
    const antiga = (s: PedidoRevisao['situacao']) => pergunta(s, { pedida_em: '2026-12-10T10:00:00Z' });
    const nova = (s: PedidoRevisao['situacao']) => pergunta(s, { pedida_em: '2026-12-15T10:00:00Z' });
    expect(perguntaLiberada('q1', [antiga('mantida'), nova('liberada')])).toBe(true);
    expect(perguntaLiberada('q1', [nova('mantida'), antiga('liberada')])).toBe(false);
    expect(perguntaLiberada('q1', [rev('liberada')])).toBe(false);
    expect(perguntaLiberada('q1', [{ ...pergunta('liberada'), questao_id: 'q2' }])).toBe(false);
  });
});

describe('questão negada (filtro Negadas)', () => {
  it('a questão negada e a comentada com a pergunta negada; as outras não', () => {
    expect(questaoNegada(negada)).toBe(true);
    expect(questaoNegada(perguntaNegada)).toBe(true);
    expect(questaoNegada(pendente)).toBe(false);
    expect(questaoNegada({ status: 'comentada', comentario_monitor: comentario() })).toBe(false);
    expect(questaoNegada({ status: 'comentada', comentario_monitor: 'texto' })).toBe(false);
  });
});

describe('mensagem do pedido de revisão', () => {
  it('pedida: nenhuma mensagem', () => {
    expect(mensagemDoPedido({ situacao: 'pedida' })).toBeNull();
  });
  it('limite: quantas pediu hoje, no singular e no plural; zero fecha os pedidos', () => {
    expect(mensagemDoPedido({ situacao: 'limite', limite: 1 })).toBe('Você já pediu 1 revisão hoje.');
    expect(mensagemDoPedido({ situacao: 'limite', limite: 3 })).toBe('Você já pediu 3 revisões hoje.');
    expect(mensagemDoPedido({ situacao: 'limite', limite: 0 })).toBe('Os pedidos de revisão estão fechados no momento.');
  });
  it('já pedida, já decidida, não negada e inválida', () => {
    expect(mensagemDoPedido({ situacao: 'ja_pedida' })).toBe('A revisão já foi pedida.');
    expect(mensagemDoPedido({ situacao: 'ja_decidida' })).toBe('A revisão desta questão já foi concluída.');
    expect(mensagemDoPedido({ situacao: 'nao_negada' })).toBe('Esta questão não pode ter revisão agora. Atualize a página.');
    expect(mensagemDoPedido({ situacao: 'invalida' })).toBe('Esta questão não pode ter revisão agora. Atualize a página.');
  });
  it('outra resposta: tente de novo', () => {
    expect(mensagemDoPedido({ situacao: 'qualquer' })).toBe('Não consegui pedir a revisão. Tente de novo.');
    expect(mensagemDoPedido({ situacao: '' })).toBe('Não consegui pedir a revisão. Tente de novo.');
  });
});
