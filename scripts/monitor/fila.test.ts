import { describe, expect, it } from 'vitest';
import { carimbo, opcoesDaRodada, PADRAO_MONITOR, pessoasOciosas, registrarTentativas, semAsEditadas, separarPorTentativa } from './fila';
import { regrasDoMonitor } from './regras';

const agora = new Date('2026-11-18T15:00:00Z');
const min = (m: number) => new Date(agora.getTime() - m * 60_000).toISOString();

describe('quem já está ocioso (20 min sem cadastrar nem editar questão pendente)', () => {
  it('conta a questão pendente mais recente de cada pessoa', () => {
    const ociosas = pessoasOciosas(
      [
        { user_id: 'ana', criada_em: min(50), atualizada_em: min(50) },
        { user_id: 'ana', criada_em: min(25), atualizada_em: min(25) },
        { user_id: 'bia', criada_em: min(40), atualizada_em: min(40) },
        { user_id: 'bia', criada_em: min(5), atualizada_em: min(5) }, // cadastrou outra: a contagem recomeça
      ],
      agora,
      20,
    );
    expect([...ociosas]).toEqual(['ana']);
  });
  it('editar uma questão pendente também recomeça a contagem', () => {
    expect(pessoasOciosas([{ user_id: 'ana', criada_em: min(60), atualizada_em: min(3) }], agora, 20).size).toBe(0);
  });
  it('exatamente 20 minutos já vale', () => {
    expect(pessoasOciosas([{ user_id: 'ana', criada_em: min(20), atualizada_em: min(20) }], agora, 20).has('ana')).toBe(true);
  });
});

describe('tentativas (não gastar tokens repetindo uma rodada que falhou)', () => {
  it('questão nova vai; tentada há pouco espera; tentada 3 vezes desiste', () => {
    const r = separarPorTentativa(
      ['nova', 'recente', 'antiga', 'esgotada'],
      { recente: { n: 1, ultima: min(10) }, antiga: { n: 2, ultima: min(61) }, esgotada: { n: 3, ultima: min(500) } },
      agora,
    );
    expect(r).toEqual({ vai: ['nova', 'antiga'], espera: ['recente'], desistiu: ['esgotada'] });
  });
  it('questão editada depois da tentativa é outra questão: a contagem recomeça', () => {
    const t = { editada: { n: 3, ultima: min(40) }, parada: { n: 1, ultima: min(40) }, 'já sumiu': { n: 1, ultima: min(40) } };
    const esperando = [{ id: 'editada', atualizada_em: min(25) }, { id: 'parada', atualizada_em: min(90) }];
    expect(semAsEditadas(t, esperando)).toEqual({ parada: t.parada, 'já sumiu': t['já sumiu'] });
  });
  it('soma uma tentativa nas enviadas e esquece as que já não estão pendentes', () => {
    const t = registrarTentativas({ antiga: { n: 1, ultima: min(90) }, comentada: { n: 1, ultima: min(90) } }, ['antiga', 'nova'], ['antiga', 'nova'], agora);
    expect(t).toEqual({ antiga: { n: 2, ultima: agora.toISOString() }, nova: { n: 1, ultima: agora.toISOString() } });
  });
});

describe('nome dos lotes', () => {
  it('data e hora locais, para várias rodadas no mesmo dia não se sobreporem', () => {
    expect(carimbo(new Date(2026, 10, 18, 9, 5))).toBe('2026-11-18-0905');
  });
});

describe('opcoesDaRodada (as regras do banco mandam, a linha de comando vence)', () => {
  it('--automatico usa o padrão: 6 por lote e 20 minutos ociosos', () => {
    expect(opcoesDaRodada(['--automatico'], PADRAO_MONITOR)).toEqual({ porLote: 6, ociosos: 20, automatico: true });
  });
  it('--ociosos na linha de comando vence a regra', () => {
    expect(opcoesDaRodada(['--ociosos', '15', '--automatico'], PADRAO_MONITOR).ociosos).toBe(15);
  });
  it('sem --automatico nem --ociosos: ociosos 0 e não automático', () => {
    expect(opcoesDaRodada([], PADRAO_MONITOR)).toEqual({ porLote: 6, ociosos: 0, automatico: false });
  });
  it('--por-lote vence a regra', () => {
    expect(opcoesDaRodada(['--por-lote', '3'], PADRAO_MONITOR).porLote).toBe(3);
  });
  it('--automatico com ociosoMin 30 na regra: 30', () => {
    expect(opcoesDaRodada(['--automatico'], { ...PADRAO_MONITOR, ociosoMin: 30 }).ociosos).toBe(30);
  });
  it('valor inválido na linha de comando (0, texto) cai na regra', () => {
    expect(opcoesDaRodada(['--por-lote', 'x', '--ociosos', '0', '--automatico'], { ...PADRAO_MONITOR, porLote: 8, ociosoMin: 25 })).toEqual({ porLote: 8, ociosos: 25, automatico: true });
  });
});

describe('regrasDoMonitor', () => {
  it('converte as chaves', () => {
    expect(
      regrasDoMonitor({ 'monitor.ocioso_min': 30, 'monitor.espera_falha_min': 90, 'monitor.tentativas_max': 5, 'monitor.questoes_por_lote': 8 }),
    ).toEqual({ ociosoMin: 30, esperaMin: 90, tentativas: 5, porLote: 8 });
  });
});
