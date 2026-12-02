// Relato de 02/12/2026: "zerou o tempo do cronômetro, ela nem lembra o tempo que estava; continuou com o que
// tinha selecionado e marcando desde 12:06". O desconto (do mentor ou do Advogando) levava o relógio a zero,
// sem deixar rastro nem jeito de desfazer.
import { beforeEach, describe, expect, it } from 'vitest';
import { cronometro, decorridoSeg } from './cronometro';
import { anotar, descontosAtivos, LIMITE_DIARIO, refazerDiario, tempoRodando, type EventoCronometro } from './diarioCronometro';

const iniciar = () => cronometro.iniciar({ plano_id: null, disciplina_id: null, assunto_id: null, materia: 'Direito Civil', tipo: 'teoria' });
const MIN = 60000;
const ev = (em: number, tipo: EventoCronometro['tipo'], rodando: boolean, extra: Partial<EventoCronometro> = {}): EventoCronometro => ({
  id: `${tipo}-${em}`,
  em,
  tipo,
  seg: 0,
  rodando,
  ...extra,
});

describe('registro do cronômetro', () => {
  beforeEach(() => cronometro.descartar());

  it('anota cada mudança com o tempo do relógio e quem pediu', () => {
    iniciar();
    cronometro.pausar('barra');
    cronometro.retomar('cronometro');
    const d = cronometro.estado()!.diario!;
    expect(d.map((e) => e.tipo)).toEqual(['iniciou', 'pausou', 'retomou']);
    expect(d[1].origem).toBe('barra');
    expect(d[1].rodando).toBe(false);
    expect(d[2].rodando).toBe(true);
  });

  it('desconto fica anotado com o antes e o depois, e pode ser devolvido uma vez só', () => {
    iniciar();
    cronometro.pausar();
    cronometro.estado()!.acumuladoMs = 30 * MIN; // simula meia hora contada
    expect(cronometro.devolver('__teste__')).toBe(0); // id inexistente: nada muda
    expect(decorridoSeg(cronometro.estado()!)).toBe(30 * 60);
    const d = cronometro.descontar(45 * MIN, 'mentor: Outra coisa')!;
    expect(d.ms).toBe(30 * MIN); // nunca tira mais do que havia
    const s = cronometro.estado()!;
    expect(decorridoSeg(s)).toBe(0);
    const anotado = s.diario!.find((x) => x.id === d.id)!;
    expect(anotado.tipo).toBe('descontou');
    expect(anotado.antesSeg).toBe(30 * 60);
    expect(anotado.seg).toBe(0);
    expect(anotado.origem).toBe('mentor: Outra coisa');
    expect(descontosAtivos(s.diario).map((x) => x.id)).toEqual([d.id]);

    expect(cronometro.devolver(d.id, 'tela')).toBe(30 * MIN);
    expect(decorridoSeg(cronometro.estado()!)).toBe(30 * 60);
    expect(descontosAtivos(cronometro.estado()!.diario)).toEqual([]);
    expect(cronometro.devolver(d.id, 'tela')).toBe(0); // segunda vez: nada
    expect(decorridoSeg(cronometro.estado()!)).toBe(30 * 60);
  });

  it('o registro não cresce sem fim, mas guarda o começo e todos os descontos', () => {
    let d: EventoCronometro[] = [ev(0, 'iniciou', true), ev(1, 'descontou', true, { ms: MIN })];
    for (let i = 2; i < LIMITE_DIARIO + 50; i++) d = anotar(d, ev(i, i % 2 ? 'saiuDoApp' : 'voltouAoApp', true));
    expect(d.length).toBe(LIMITE_DIARIO);
    expect(d[0].tipo).toBe('iniciou');
    expect(d.some((x) => x.tipo === 'descontou')).toBe(true);
  });
});

describe('quanto o relógio contou num intervalo (pelo registro)', () => {
  // 12:06 começou; 12:08 o celular apagou (saiu); 13:30 voltou. Pausa das 13:40 às 13:50.
  const t0 = Date.UTC(2026, 11, 2, 15, 6);
  const diario = [
    ev(t0, 'iniciou', true),
    ev(t0 + 2 * MIN, 'saiuDoApp', true),
    ev(t0 + 84 * MIN, 'voltouAoApp', true),
    ev(t0 + 94 * MIN, 'pausou', false),
    ev(t0 + 104 * MIN, 'retomou', true),
  ];

  it('conta só enquanto rodava', () => {
    expect(tempoRodando(diario, t0, t0 + 110 * MIN)).toBe(100 * MIN);
    expect(tempoRodando(diario, t0 + 90 * MIN, t0 + 100 * MIN)).toBe(4 * MIN);
  });

  it('fora da tela: só o tempo em que rodava com o app fora da tela', () => {
    expect(tempoRodando(diario, t0, t0 + 110 * MIN, { soFora: true })).toBe(82 * MIN);
    // Caso do Advogando de 20 min registrado às 13:35: o relógio rodou fora da tela nesse período.
    expect(tempoRodando(diario, t0 + 89 * MIN - 35 * MIN, t0 + 89 * MIN, { soFora: true })).toBe(30 * MIN);
  });

  it('qualquer ação na tela (pausar, continuar) prova que a pessoa estava no app', () => {
    const d = [ev(t0, 'iniciou', true), ev(t0 + MIN, 'saiuDoApp', true), ev(t0 + 10 * MIN, 'pausou', false), ev(t0 + 20 * MIN, 'retomou', true)];
    expect(tempoRodando(d, t0, t0 + 30 * MIN, { soFora: true })).toBe(9 * MIN);
  });

  it('caso do Advogando feito antes de começar o cronômetro não tira nada (antes zerava)', () => {
    // Começou às 12:06 e não saiu do app; às 12:40 registra um caso de 40 min feito de manhã.
    const d = [ev(t0, 'iniciou', true)];
    const agora = t0 + 34 * MIN;
    expect(tempoRodando(d, agora - 40 * MIN - 10 * MIN, agora, { soFora: true })).toBe(0);
  });

  it('cronômetro sem registro (começou antes desta versão): não sabe (null)', () => {
    expect(tempoRodando(undefined, t0, t0 + MIN)).toBeNull();
    expect(tempoRodando([], t0, t0 + MIN)).toBeNull();
  });
});

describe('cronômetro começado antes do registro', () => {
  // A sessão de 02/12/2026: começou 12:06, saiu logo depois, voltou 12:27 e o mentor tirou os 21 min.
  const ini = Date.UTC(2026, 11, 2, 15, 6);
  const saidas = [
    { id: 'aus-1', inicio: ini + 30000, fim: ini + 21 * MIN, materia: 'Direito do Trabalho', motivo: 'outro', descontadoMs: 21 * MIN - 30000 },
    { id: 'aus-velha', inicio: ini - 60 * MIN, fim: ini - 40 * MIN, materia: 'Direito do Trabalho', motivo: 'redes', descontadoMs: 20 * MIN },
    { id: 'aus-outra', inicio: ini + 25 * MIN, fim: ini + 30 * MIN, materia: 'Ética', motivo: 'redes', descontadoMs: 5 * MIN },
    { id: 'aus-devolvida', inicio: ini + 40 * MIN, fim: ini + 55 * MIN, materia: 'Direito do Trabalho', motivo: 'video', descontadoMs: 0 },
  ];

  it('refaz o desconto do mentor desta sessão, que pode ser devolvido', () => {
    const d = refazerDiario(new Date(ini).toISOString(), 'Direito do Trabalho', saidas, (m) => `motivo ${m}`);
    const ativos = descontosAtivos(d);
    expect(ativos.map((x) => x.id)).toEqual(['aus-1']);
    expect(ativos[0].ms).toBe(21 * MIN - 30000);
    expect(ativos[0].origem).toBe('mentor: motivo outro');
    expect(d.every((x) => x.estimado)).toBe(true);
  });

  it('nunca devolve mais do que o tempo desde o começo', () => {
    const d = refazerDiario(new Date(ini).toISOString(), 'X', [{ id: 'a', inicio: ini + 1000, fim: ini + 5 * MIN, materia: 'X', descontadoMs: 60 * MIN }], () => '');
    expect(descontosAtivos(d)[0].ms).toBe(5 * MIN);
  });

  it('o registro refeito não serve para medir quanto o relógio rodou (não se sabe)', () => {
    const d = refazerDiario(new Date(ini).toISOString(), 'Direito do Trabalho', saidas, () => '');
    expect(tempoRodando(d, ini, ini + 60 * MIN)).toBeNull();
    const comAbertura = [...d, { id: 'ab', em: ini + 50 * MIN, tipo: 'abriuOApp' as const, seg: 0, rodando: true }];
    expect(tempoRodando(comAbertura, ini, ini + 60 * MIN)).toBe(10 * MIN);
  });
});
