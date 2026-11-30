// Pausa e mentor (relato de 17/11/2026): aviso de pausa que ficava na tela com o cronômetro rodando,
// e a conclusão da sessão sendo cobrada como pausa longa.
import { beforeEach, describe, expect, it } from 'vitest';
import { cronometro, decorridoSeg, pausaDeDescanso } from '../cronometro';
import { duracaoDoFormulario } from '../tempo';
import { recadoDaPausaVale } from './mentor';

const iniciar = () => cronometro.iniciar({ plano_id: null, disciplina_id: null, assunto_id: null, materia: 'Direito Constitucional', tipo: 'teoria' });

describe('pausa do cronômetro e recados do mentor', () => {
  beforeEach(() => cronometro.descartar());

  it('pausa de verdade é pausa de descanso; concluir não é', () => {
    iniciar();
    expect(pausaDeDescanso(cronometro.estado())).toBe(false); // rodando
    cronometro.pausar();
    expect(pausaDeDescanso(cronometro.estado())).toBe(true);
    cronometro.retomar();
    cronometro.pausarParaConcluir();
    const c = cronometro.estado()!;
    expect(c.rodandoDesde).toBeNull();
    expect(c.concluindo).toBe(true);
    expect(pausaDeDescanso(c)).toBe(false);
  });

  it('concluir depois de uma pausa não zera nem soma tempo', () => {
    iniciar();
    cronometro.pausar();
    const antes = decorridoSeg(cronometro.estado()!);
    const pausadoEm = cronometro.estado()!.pausadoEm;
    cronometro.pausarParaConcluir();
    expect(decorridoSeg(cronometro.estado()!)).toBe(antes);
    expect(cronometro.estado()!.pausadoEm).toBe(pausadoEm);
  });

  it('cancelar a conclusão volta a contar e tira a marca de conclusão', () => {
    iniciar();
    cronometro.pausarParaConcluir();
    cronometro.retomar();
    const c = cronometro.estado()!;
    expect(c.rodandoDesde).not.toBeNull();
    expect(c.concluindo).toBe(false);
  });

  it('recado de pausa some ao retomar por qualquer botão, ao pausar de novo, ao concluir ou descartar', () => {
    iniciar();
    cronometro.pausar();
    const pausa = cronometro.estado()!.pausadoEm!;
    expect(recadoDaPausaVale(pausa, cronometro.estado())).toBe(true);
    cronometro.retomar(); // botão grande do cronômetro, não o do recado
    expect(recadoDaPausaVale(pausa, cronometro.estado())).toBe(false);
    cronometro.pausar(); // nova pausa: o recado antigo não volta
    expect(recadoDaPausaVale(pausa, { ...cronometro.estado()!, pausadoEm: pausa + 1 })).toBe(false);
    expect(recadoDaPausaVale(pausa, { rodandoDesde: null, pausadoEm: pausa, concluindo: true })).toBe(false);
    expect(recadoDaPausaVale(pausa, null)).toBe(false);
  });

  // Relato de 30/11/2026: "ao salvar e voltar, está inconsistente, até nas cobranças". O Voltar do resumo
  // sempre retomava o relógio, mesmo pausado antes: ele voltava a contar sem a pessoa saber, a pausa
  // recomeçava do zero e o mentor cobrava a saída do app como se o cronômetro estivesse rodando.
  it('voltar do resumo com o relógio pausado continua pausado, na mesma pausa e sem somar tempo', () => {
    iniciar();
    cronometro.pausar();
    const antes = cronometro.estado()!;
    cronometro.pausarParaConcluir();
    cronometro.voltarDaConclusao();
    const c = cronometro.estado()!;
    expect(c.rodandoDesde).toBeNull();
    expect(c.concluindo).toBe(false);
    expect(c.pausadoEm).toBe(antes.pausadoEm);
    expect(pausaDeDescanso(c)).toBe(true);
    expect(decorridoSeg(c)).toBe(decorridoSeg(antes));
  });

  it('voltar do resumo com o relógio rodando volta a contar de onde parou', () => {
    iniciar();
    cronometro.pausarParaConcluir();
    const parado = decorridoSeg(cronometro.estado()!);
    cronometro.voltarDaConclusao();
    const c = cronometro.estado()!;
    expect(c.rodandoDesde).not.toBeNull();
    expect(c.concluindo).toBe(false);
    expect(c.pausadoEm).toBeNull();
    expect(decorridoSeg(c)).toBe(parado);
  });

  it('voltar do resumo na pausa da refeição continua na refeição', () => {
    iniciar();
    cronometro.pausarParaRefeicao('almoco', 60);
    const antes = cronometro.estado()!;
    cronometro.pausarParaConcluir();
    cronometro.voltarDaConclusao();
    const c = cronometro.estado()!;
    expect(c.rodandoDesde).toBeNull();
    expect(c.refeicao).toEqual(antes.refeicao);
    expect(c.pausadoEm).toBe(antes.pausadoEm);
  });

  it('tocar em Concluir de novo (ou recarregar no resumo) não esquece que estava rodando', () => {
    iniciar();
    cronometro.pausarParaConcluir();
    cronometro.pausarParaConcluir();
    cronometro.voltarDaConclusao();
    expect(cronometro.estado()!.rodandoDesde).not.toBeNull();
  });
});

describe('duração no resumo da sessão', () => {
  it('arredonda os minutos antes de separar as horas (nunca "60 min")', () => {
    expect(duracaoDoFormulario(59 * 60 + 40)).toEqual({ horas: 1, minutos: 0 });
    expect(duracaoDoFormulario(3600 + 29 * 60 + 45)).toEqual({ horas: 1, minutos: 30 });
    expect(duracaoDoFormulario(2 * 3600 + 59 * 60 + 31)).toEqual({ horas: 3, minutos: 0 });
    expect(duracaoDoFormulario(45 * 60)).toEqual({ horas: 0, minutos: 45 });
    expect(duracaoDoFormulario(60)).toEqual({ horas: 0, minutos: 1 });
  });
});
