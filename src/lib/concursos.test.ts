import { describe, expect, it } from 'vitest';
import {
  assuntosEmUso,
  placarDaProva,
  placarDe,
  planosAtivos,
  planosEncerrados,
  provaPassou,
  resultadoVazio,
  resumoDoConcurso,
  revisoesParaReabrir,
  revisoesPorPlano,
  revisoesSemUso,
  semEncerrados,
} from './concursos';
import { calcularCorrelacoes } from './correlacao';
import type { Dados, Plano, Revisao } from './types';

const plano = (id: string, nome: string, ordem: number, extra: Partial<Plano> = {}): Plano => ({
  id,
  nome,
  orgao: null,
  cor: '#000',
  ordem,
  pdf_path: null,
  data_prova: null,
  ...extra,
});
const rev = (id: string, assunto: string, estudo: string, data: string, feita: string | null = null, pct: number | null = null): Revisao => ({
  id,
  estudo_id: estudo,
  assunto_id: assunto,
  tipo: '7d',
  data_prevista: data,
  concluida_em: feita,
  percentual: pct,
  questoes: null,
});

// TRF3 (prova em 12/10) vai ser encerrado; TJ continua.
// X: só no TRF3. W: mesclado com Y do TJ. V: o TJ tem U, igual, nunca estudado ali (U é "estudado via TRF3").
function base(): Dados {
  return {
    planos: [plano('trf', 'TRF3', 0, { data_prova: '2026-10-12', created_at: '2026-06-01T12:00:00Z' }), plano('tj', 'TJ', 1)],
    disciplinas: [
      { id: 'd1', plano_id: 'trf', nome: 'Direito Constitucional', ordem: 0 },
      { id: 'd1b', plano_id: 'trf', nome: 'Português', ordem: 1 },
      { id: 'd2', plano_id: 'tj', nome: 'Direito Constitucional', ordem: 0 },
    ],
    assuntos: [
      { id: 'X', disciplina_id: 'd1', codigo: null, nome: 'Poder constituinte originário', nivel: 1, ordem: 0 },
      { id: 'W', disciplina_id: 'd1', codigo: null, nome: 'Organização do Estado', nivel: 1, ordem: 1 },
      { id: 'V', disciplina_id: 'd1', codigo: null, nome: 'Controle de constitucionalidade', nivel: 1, ordem: 2 },
      { id: 'P', disciplina_id: 'd1b', codigo: null, nome: 'Crase', nivel: 1, ordem: 0 },
      { id: 'Y', disciplina_id: 'd2', codigo: null, nome: 'Ponto 4', nivel: 1, ordem: 0, mesclado_em: 'W' },
      { id: 'U', disciplina_id: 'd2', codigo: null, nome: 'Controle de constitucionalidade', nivel: 1, ordem: 1 },
    ],
    estudos: [
      { id: 'eX', assunto_id: 'X', data: '2026-09-01', percentual: 60, questoes: 10, observacao: null },
      { id: 'eW', assunto_id: 'W', data: '2026-09-02', percentual: 80, questoes: 10, observacao: null },
      { id: 'eV', assunto_id: 'V', data: '2026-09-03', percentual: null, questoes: null, observacao: null },
      // Depois da prova: não conta no resumo do TRF3.
      { id: 'eP', assunto_id: 'P', data: '2026-11-01', percentual: 100, questoes: 5, observacao: null },
    ],
    revisoes: [
      rev('rX', 'X', 'eX', '2026-11-01'),
      rev('rW', 'W', 'eW', '2026-11-02'),
      rev('rV', 'V', 'eV', '2026-11-03'),
      // Feita no Y (TJ), mesclado com W: conta no TRF3 porque foi antes da prova.
      rev('fY', 'Y', 'eW', '2026-09-09', '2026-09-08', 90),
    ],
    sessoes: [
      { id: 's1', plano_id: 'trf', disciplina_id: 'd1', assunto_id: 'X', materia: 'Direito Constitucional', tipo: 'teoria', data: '2026-09-01', inicio: null, duracao_seg: 3600, questoes: null, acertos: null, observacao: null },
      { id: 's2', plano_id: 'trf', disciplina_id: 'd1b', assunto_id: null, materia: 'Português', tipo: 'teoria', data: '2026-09-05', inicio: null, duracao_seg: 1800, questoes: null, acertos: null, observacao: null },
      { id: 's3', plano_id: 'trf', disciplina_id: 'd1b', assunto_id: null, materia: 'Português', tipo: 'teoria', data: '2026-10-20', inicio: null, duracao_seg: 900, questoes: null, acertos: null, observacao: null },
    ],
    assuntos_distintos: [],
  };
}

describe('planos ativos e encerrados', () => {
  it('separa e ordena', () => {
    const ps = [
      plano('a', 'A', 2),
      plano('b', 'B', 0, { encerrado_em: '2026-10-20', data_prova: '2026-10-12' }),
      plano('c', 'C', 1),
      plano('d', 'D', 3, { encerrado_em: '2026-12-01', data_prova: null }),
    ];
    expect(planosAtivos(ps).map((p) => p.id)).toEqual(['c', 'a']);
    expect(planosEncerrados(ps).map((p) => p.id)).toEqual(['d', 'b']);
  });

  it('pergunta só quando a prova passou e o plano está aberto', () => {
    expect(provaPassou(plano('a', 'A', 0, { data_prova: '2026-10-12' }), '2026-10-13')).toBe(true);
    expect(provaPassou(plano('a', 'A', 0, { data_prova: '2026-10-12' }), '2026-10-12')).toBe(false);
    expect(provaPassou(plano('a', 'A', 0, { data_prova: '2026-10-12', encerrado_em: '2026-10-13' }), '2026-10-20')).toBe(false);
    expect(provaPassou(plano('a', 'A', 0), '2026-10-20')).toBe(false);
  });
});

describe('o que continua sendo revisado ao encerrar', () => {
  it('só para o que não serve a nenhum plano ativo', () => {
    const d = base();
    const c = calcularCorrelacoes(d);
    const fechados = new Set(['trf']);
    expect([...assuntosEmUso(d, c, fechados)].sort()).toEqual(['V', 'W']);
    expect(revisoesSemUso(d, c, fechados).map((r) => r.id)).toEqual(['rX']);
  });

  it('o estudo próprio no plano ativo libera o assunto do concurso encerrado', () => {
    const d = base();
    d.estudos.push({ id: 'eU', assunto_id: 'U', data: '2026-12-01', percentual: null, questoes: null, observacao: null });
    const c = calcularCorrelacoes(d);
    expect(revisoesSemUso(d, c, new Set(['trf'])).map((r) => r.id)).toEqual(['rX', 'rV']);
  });

  it('sem plano encerrado, nada muda', () => {
    const d = base();
    expect(revisoesSemUso(d, calcularCorrelacoes(d), new Set())).toEqual([]);
  });

  it('agrupa por plano para guardar', () => {
    const d = base();
    const m = revisoesPorPlano(d, d.revisoes);
    expect(m.get('trf')?.map((r) => r.id)).toEqual(['rX', 'rW', 'rV']);
    expect(m.get('tj')?.map((r) => r.id)).toEqual(['fY']);
  });
});

describe('reabrir', () => {
  it('devolve as guardadas, menos as de grupo que já tem revisão pendente ou de estudo apagado', () => {
    const d = base();
    const guardadas = [rev('rX', 'X', 'eX', '2026-11-01'), rev('rW2', 'W', 'eW', '2026-11-02'), rev('rZ', 'X', 'apagado', '2026-11-05')];
    d.revisoes = d.revisoes.filter((r) => r.id !== 'rX');
    const p = { ...d.planos[0], encerrado_em: '2026-10-20', revisoes_guardadas: guardadas };
    // W (grupo de Y) ainda tem rW pendente: não volta a rW2.
    expect(revisoesParaReabrir(d, p).map((r) => r.id)).toEqual(['rX']);
  });

  it('não duplica revisão que já existe', () => {
    const d = base();
    const p = { ...d.planos[0], revisoes_guardadas: [d.revisoes[0]] };
    expect(revisoesParaReabrir(d, p)).toEqual([]);
  });
});

describe('placar da prova', () => {
  it('usa o total informado', () => {
    expect(placarDaProva({ ...resultadoVazio(), questoes: 100, acertos: 72 })).toEqual({ questoes: 100, acertos: 72, pct: 72 });
  });

  it('sem total, soma as matérias preenchidas', () => {
    const r = {
      ...resultadoVazio(),
      por_materia: [
        { disciplina_id: 'd1', nome: 'Constitucional', questoes: 20, acertos: 15 },
        { disciplina_id: 'd1b', nome: 'Português', questoes: 10, acertos: null },
        { disciplina_id: 'dx', nome: 'Penal', questoes: 10, acertos: 8 },
      ],
    };
    expect(placarDaProva(r)).toEqual({ questoes: 30, acertos: 23, pct: 76.7 });
  });

  it('recusa acertos maiores que as questões', () => {
    expect(placarDe(10, 11)).toBeNull();
    expect(placarDe(0, 0)).toBeNull();
    expect(placarDaProva(null)).toBeNull();
  });
});

describe('resumo do concurso', () => {
  it('conta só até o dia da prova, com o que foi feito no assunto mesclado', () => {
    const d = base();
    d.planos[0] = {
      ...d.planos[0],
      encerrado_em: '2026-10-20',
      resultado: {
        ...resultadoVazio('aprovado'),
        por_materia: [
          { disciplina_id: 'd1', nome: 'Direito Constitucional', questoes: 20, acertos: 17 },
          { disciplina_id: 'apagada', nome: 'Direito Penal', questoes: 10, acertos: 6 },
        ],
      },
    };
    const r = resumoDoConcurso(d, 'trf', calcularCorrelacoes(d), '2026-12-14');
    expect(r.fim).toBe('2026-10-12');
    expect(r.inicio).toBe('2026-06-01');
    expect(r.dias).toBe(133);
    expect(r.segundos).toBe(5400); // s3 foi depois da prova
    expect(r.diasEstudados).toBe(5); // 01, 02, 03, 05 e 08/09
    expect(r.assuntos).toBe(4);
    expect(r.estudados).toBe(3); // Crase foi estudada depois da prova
    expect(r.estudos).toBe(3);
    expect(r.revisoes).toBe(1);
    expect(r.revisoesNoPrazo).toBe(1);
    expect(r.media).toBe(77); // 60, 80, 90
    const [dc, pt, penal] = r.materias;
    expect(dc).toMatchObject({ nome: 'Direito Constitucional', segundos: 3600, assuntos: 3, estudados: 3, media: 77, registros: 3, prova: { questoes: 20, acertos: 17, pct: 85 } });
    expect(pt).toMatchObject({ nome: 'Português', segundos: 1800, assuntos: 1, estudados: 0, media: null, prova: null });
    expect(penal).toMatchObject({ nome: 'Direito Penal', assuntos: 0, prova: { questoes: 10, acertos: 6, pct: 60 } });
  });
});

describe('correlações exibidas', () => {
  it('tiram o plano encerrado dos dois lados', () => {
    const d = base();
    const c = calcularCorrelacoes(d);
    expect(c.assuntos.get('U')?.map((x) => x.plano.id)).toEqual(['trf']);
    d.planos[0] = { ...d.planos[0], encerrado_em: '2026-10-20' };
    const s = semEncerrados(c, d);
    expect(s.assuntos.get('U')).toBeUndefined();
    expect(s.assuntos.get('V')).toBeUndefined();
    expect(s.disciplinas.get('d2')).toBeUndefined();
  });
});
