// A cota mensal do Monitor (migração 020 do Tô Advogando): a mesma conta decide o que o PC exporta e o que a tela diz.
import { describe, expect, it } from 'vitest';
import { avisoDaCota, lerCota, linhaDaCota, passouDaCota, seloDaCota, type CotaDoMonitor } from './cotaMonitor';

const cota = (extra: Partial<CotaDoMonitor> = {}): CotaDoMonitor => ({ garantidas: 3, bonus: 3, usadas: 2, restam: 4, volta_em: '2027-01-01', ...extra });
const q = (id: string, dia: number, liberada = false) => ({ id, criada_em: `2026-12-${String(dia).padStart(2, '0')}T10:00:00Z`, liberada });

describe('lerCota', () => {
  it('lê o que a função do banco devolve', () => {
    expect(lerCota({ garantidas: 3, bonus: 3, usadas: 2, restam: 4, volta_em: '2027-01-01' })).toEqual(cota());
  });
  it('null (cobrança desligada ou sem limite) e qualquer coisa ilegível viram "sem limite"', () => {
    for (const v of [null, undefined, 'x', 3, [], {}, { garantidas: 3 }, { ...cota(), restam: '4' }, { ...cota(), restam: -1 }, { ...cota(), volta_em: 'amanhã' }]) expect(lerCota(v)).toBeNull();
  });
});

describe('passouDaCota', () => {
  it('sem cota, nenhuma espera', () => {
    expect(passouDaCota([q('a', 1), q('b', 2)], null).size).toBe(0);
  });
  it('vão as mais antigas, na ordem de cadastro, até acabar o que resta', () => {
    expect([...passouDaCota([q('c', 3), q('a', 1), q('b', 2)], cota({ restam: 2 }))]).toEqual(['c']);
  });
  it('sem nada restando, todas esperam', () => {
    expect([...passouDaCota([q('a', 1), q('b', 2)], cota({ restam: 0 }))]).toEqual(['a', 'b']);
  });
  it('a que o dono liberou na revisão vai sempre e não ocupa a vaga de outra', () => {
    expect([...passouDaCota([q('a', 1, true), q('b', 2), q('c', 3)], cota({ restam: 1 }))]).toEqual(['c']);
    expect([...passouDaCota([q('a', 1, true)], cota({ restam: 0 }))]).toEqual([]);
  });
  it('cadastradas no mesmo instante: a ordem é a mesma venha a lista como vier', () => {
    const l = [q('b', 1), q('a', 1)];
    expect([...passouDaCota(l, cota({ restam: 1 }))]).toEqual(['b']);
    expect([...passouDaCota([...l].reverse(), cota({ restam: 1 }))]).toEqual(['b']);
  });
  it('a hora vale nos dois formatos: o da API do app e o da consulta do PC', () => {
    const l = [
      { id: 'nova', criada_em: '2026-12-02 10:00:00.123456+00' },
      { id: 'antiga', criada_em: '2026-12-02T09:00:00.654321+00:00' },
    ];
    expect([...passouDaCota(l, cota({ restam: 1 }))]).toEqual(['nova']);
  });
});

describe('o que a tela diz', () => {
  it('a conta do mês, com o bônus dito como temporário', () => {
    expect(linhaDaCota(cota())).toBe('Comentários do Monitor neste mês: 2 de 6 (3 do seu plano e 3 de bônus temporário).');
    expect(linhaDaCota(cota({ bonus: 0, restam: 1 }))).toBe('Comentários do Monitor neste mês: 2 de 3.');
  });
  it('usou mais do que tem (plano trocado, questão liberada): não mostra "7 de 6"', () => {
    expect(linhaDaCota(cota({ usadas: 7, restam: 0 }))).toContain('6 de 6');
  });
  it('a questão que ficou para depois: por quê e quando a fila volta a andar', () => {
    expect(avisoDaCota(cota({ usadas: 6, restam: 0 }))).toBe(
      'Os 6 comentários deste mês já foram usados ou vão para questões que você cadastrou antes desta. Ela espera a vez na fila, que volta a andar em 1º de janeiro.',
    );
    expect(avisoDaCota(cota({ garantidas: 1, bonus: 0, usadas: 1, restam: 0, volta_em: '2027-03-01' }))).toBe(
      'O comentário deste mês já foi usado ou vai para uma questão que você cadastrou antes desta. Ela espera a vez na fila, que volta a andar em 1º de março.',
    );
    expect(seloDaCota(cota({ restam: 0 }))).toBe('Aguardando o próximo mês');
  });
  it('plano sem comentários (o Grátis): não promete fila nenhuma', () => {
    const nada = cota({ garantidas: 0, bonus: 0, usadas: 0, restam: 0 });
    expect(linhaDaCota(nada)).toBe('O seu plano não inclui comentários do Monitor.');
    expect(avisoDaCota(nada)).toBe('O seu plano não inclui comentários do Monitor. A questão continua guardada aqui, com tudo o que você escreveu.');
    expect(seloDaCota(nada)).toBe('Guardada');
  });
});
