import { describe, expect, it } from 'vitest';
import {
  acertou,
  agruparPorMateria,
  estadoDe,
  lerComentarioMonitor,
  ROTULO_ESTADO,
  type Aprendizado,
} from './questoes';

describe('acertou', () => {
  it('sem dizer o que marcou, não dá para dizer que acertou', () => {
    expect(acertou({ marcada: null, gabarito: 'C' })).toBeNull();
    expect(acertou({ marcada: 'C', gabarito: 'C' })).toBe(true);
    expect(acertou({ marcada: 'B', gabarito: 'C' })).toBe(false);
  });
  it('sem a resposta certa, também não dá para dizer que errou', () => {
    expect(acertou({ marcada: 'A', gabarito: '' })).toBeNull();
    expect(acertou({ marcada: null, gabarito: '' })).toBeNull();
  });
});

describe('resposta certa encontrada pelo Monitor', () => {
  const comentario = (extra: object) => lerComentarioMonitor({ versao: 1, resposta_oficial: { letra: 'B', confere: true }, fontes: [{ referencia: 'CP, art. 1º' }], ...extra });
  it('só vale quando é true de verdade', () => {
    expect(comentario({ gabarito_do_monitor: true })!.gabarito_do_monitor).toBe(true);
    expect(comentario({ gabarito_do_monitor: 'sim' })).not.toHaveProperty('gabarito_do_monitor');
    expect(comentario({})).not.toHaveProperty('gabarito_do_monitor');
  });
});

describe('estado da questão', () => {
  it('pendente, nova e lida', () => {
    expect(estadoDe({ status: 'pendente', lida_em: null })).toBe('aguardando');
    expect(estadoDe({ status: 'comentada', lida_em: null })).toBe('nova');
    expect(estadoDe({ status: 'comentada', lida_em: '2026-11-17T10:00:00Z' })).toBe('lida');
  });
  it('não comentada (não é estudo) tem estado próprio: não conta como nova, e a pessoa lê "Negada"', () => {
    expect(estadoDe({ status: 'nao_comentada', lida_em: null })).toBe('nao_comentada');
    expect(ROTULO_ESTADO.nao_comentada).toBe('Negada');
  });
});

describe('leitura do comentário do Monitor', () => {
  const ok = {
    versao: 1,
    resposta_oficial: { letra: 'C', confere: true },
    alternativas: [
      { letra: 'C', correta: true, explicacao: 'Art. 23 da Lei 12.016/09.' },
      { letra: '', correta: false, explicacao: 'sem letra' },
    ],
    sobre_o_que_voce_escreveu: { acertou: ['120 dias'], ajustar: ['decadencial'], faltou: [] },
    complemento: ['Súmula 632 do STF.', ''],
    parecidas: [{ questao_id: 'abc', motivo: 'mesmo prazo' }, { motivo: 'sem id' }],
    fontes: [{ referencia: 'Lei 12.016/09, art. 23', url: 'https://www.planalto.gov.br' }, { referencia: '' }],
  };
  it('lê e limpa o que vem sem forma', () => {
    const c = lerComentarioMonitor(ok)!;
    expect(c.alternativas).toHaveLength(1);
    expect(c.complemento).toEqual(['Súmula 632 do STF.']);
    expect(c.parecidas).toEqual([{ questao_id: 'abc', motivo: 'mesmo prazo' }]);
    expect(c.fontes).toEqual([{ referencia: 'Lei 12.016/09, art. 23', url: 'https://www.planalto.gov.br' }]);
    expect(c.resposta_oficial.confere).toBe(true);
  });
  it('sem fonte não há comentário, e lixo vira null', () => {
    expect(lerComentarioMonitor({ ...ok, fontes: [] })).toBeNull();
    expect(lerComentarioMonitor(null)).toBeNull();
    expect(lerComentarioMonitor('texto')).toBeNull();
  });
  it('confere ausente ou estranho vira dúvida, nunca "certo"', () => {
    expect(lerComentarioMonitor({ ...ok, resposta_oficial: { letra: 'C' } })!.resposta_oficial.confere).toBe('duvida');
    expect(lerComentarioMonitor({ ...ok, resposta_oficial: { letra: 'C', confere: 'sim' } })!.resposta_oficial.confere).toBe('duvida');
  });
});

describe('caderno', () => {
  it('agrupa por matéria, mais novos primeiro', () => {
    const a = (id: string, materia: string, criado_em: string): Aprendizado => ({ id, materia, assunto_id: null, texto: id, fonte: null, questoes: [], origem: 'voce', criado_em });
    const g = agruparPorMateria([a('1', 'Penal', '2026-01-01'), a('2', 'Civil', '2026-01-02'), a('3', 'Penal', '2026-02-01'), a('4', '', '2026-01-01')]);
    expect(g.map(([m]) => m)).toEqual(['Civil', 'Penal', 'Sem matéria']);
    expect(g[1][1].map((x) => x.id)).toEqual(['3', '1']);
  });
});

describe('resposta à pergunta no comentário do Monitor', () => {
  const comentario = (rp: unknown) => ({
    versao: 1,
    resposta_oficial: { letra: 'C', confere: true },
    fontes: [{ referencia: 'CP, art. 15' }],
    resposta_pergunta: rp,
  });
  it('lê a resposta de uma pergunta fora do assunto, com o porquê e as fontes', () => {
    const c = lerComentarioMonitor(
      comentario({ relacionada: false, por_que: 'A questão cobrava desistência voluntária.', resposta: 'Injúria é ofensa ao decoro (art. 140).', fontes: [{ referencia: 'CP, art. 140', url: 'https://www.planalto.gov.br' }, { referencia: '' }] }),
    )!;
    expect(c.resposta_pergunta).toEqual({
      relacionada: false,
      por_que: 'A questão cobrava desistência voluntária.',
      resposta: 'Injúria é ofensa ao decoro (art. 140).',
      fontes: [{ referencia: 'CP, art. 140', url: 'https://www.planalto.gov.br' }],
    });
  });
  it('sem texto de resposta, ou fora do assunto sem o porquê, a resposta é descartada', () => {
    expect(lerComentarioMonitor(comentario({ relacionada: true, resposta: '  ' }))!.resposta_pergunta).toBeUndefined();
    expect(lerComentarioMonitor(comentario({ relacionada: false, resposta: 'algo' }))!.resposta_pergunta).toBeUndefined();
    expect(lerComentarioMonitor(comentario('texto'))!.resposta_pergunta).toBeUndefined();
    expect(lerComentarioMonitor(comentario(undefined))!.resposta_pergunta).toBeUndefined();
  });
  it('pergunta que não é estudo: só true conta', () => {
    expect(lerComentarioMonitor({ ...comentario(undefined), pergunta_fora_do_estudo: true })!.pergunta_fora_do_estudo).toBe(true);
    expect(lerComentarioMonitor({ ...comentario(undefined), pergunta_fora_do_estudo: 'sim' })!.pergunta_fora_do_estudo).toBeUndefined();
    expect(lerComentarioMonitor(comentario(undefined))!.pergunta_fora_do_estudo).toBeUndefined();
  });
  it('relacionada ausente não vira "fora do assunto"', () => {
    expect(lerComentarioMonitor(comentario({ resposta: 'ok' }))!.resposta_pergunta?.relacionada).toBe(true);
  });
});
