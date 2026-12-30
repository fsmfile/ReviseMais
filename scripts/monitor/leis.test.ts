// As leis no PC (monitor/leis/): o Monitor lê o texto oficial daqui, em vez de abrir o site a cada questão.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { atualizarLeis, textoDaNorma } from './leis.mjs';

const norma = {
  id: 'CPX', nome: 'Código de Teste', urlOficial: 'https://www.planalto.gov.br/x.htm', conferidoEm: '2026-12-29',
  blocos: [
    { tipo: 'titulo', id: 't1', texto: 'TÍTULO I', nome: 'Dos crimes' },
    { tipo: 'artigo', id: 'art155', rubrica: 'Furto', linhas: [{ texto: 'Art. 155. Subtrair coisa\n alheia móvel:' }, { texto: '§ 1º A pena aumenta-se.', notas: ['(Vide ADI 1)'] }] },
  ],
};

describe('textoDaNorma', () => {
  it('uma linha por pedaço, com o artigo na frente, a rubrica, as notas e a fonte oficial no alto', () => {
    expect(textoDaNorma(norma).split('\n')).toEqual([
      '# Código de Teste | fonte oficial: https://www.planalto.gov.br/x.htm | conferida em 2026-12-29',
      't1 | TÍTULO I - Dos crimes',
      'art155 | (Furto)',
      'art155 | Art. 155. Subtrair coisa alheia móvel:',
      'art155 | § 1º A pena aumenta-se. (Vide ADI 1)',
    ]);
  });

  it('linha comprida é dividida sem perder palavra: a busca do Claude Code omite linha com mais de 500 letras', () => {
    const palavras = Array.from({ length: 300 }, (_, i) => `palavra${i}`);
    const linhas = textoDaNorma({ ...norma, blocos: [{ id: 'art5', linhas: [{ texto: palavras.join(' ') }] }] }).split('\n').slice(1);
    expect(linhas.length).toBeGreaterThan(5);
    for (const l of linhas) {
      expect(l.length).toBeLessThanOrEqual(420);
      expect(l).toMatch(/^art5 \| /);
    }
    expect(linhas.map((l) => l.replace(/^art5 \| (\(continua\) )?/, '')).join(' ').split(' ')).toEqual(palavras);
  });
});

describe('atualizarLeis', () => {
  let pasta: string;
  const de = () => join(pasta, 'normas');
  const para = () => join(pasta, 'leis');
  beforeEach(() => {
    pasta = mkdtempSync(join(tmpdir(), 'leis-'));
    mkdirSync(de());
    writeFileSync(join(de(), 'CPX.json'), JSON.stringify(norma));
  });
  afterEach(() => rmSync(pasta, { recursive: true, force: true }));

  it('cria um arquivo por norma e o índice', () => {
    expect(atualizarLeis(de(), para())).toEqual({ feito: true, normas: 1 });
    expect(readFileSync(join(para(), 'CPX.txt'), 'utf8')).toContain('art155 | Art. 155.');
    expect(readFileSync(join(para(), 'INDICE.txt'), 'utf8')).toBe('CPX.txt | Código de Teste | https://www.planalto.gov.br/x.htm');
  });

  it('só refaz quando uma lei mudou, entrou ou saiu', () => {
    atualizarLeis(de(), para());
    expect(atualizarLeis(de(), para()).feito).toBe(false);
    const depois = new Date(statSync(join(de(), 'CPX.json')).mtimeMs + 60_000);
    writeFileSync(join(de(), 'CPX.json'), JSON.stringify({ ...norma, nome: 'Nome novo' }));
    utimesSync(join(de(), 'CPX.json'), depois, depois);
    expect(atualizarLeis(de(), para()).feito).toBe(true);
    expect(readFileSync(join(para(), 'INDICE.txt'), 'utf8')).toContain('Nome novo');
    writeFileSync(join(de(), 'OUTRA.json'), JSON.stringify({ ...norma, id: 'OUTRA' }));
    atualizarLeis(de(), para());
    rmSync(join(de(), 'CPX.json'));
    expect(atualizarLeis(de(), para())).toEqual({ feito: true, normas: 1 });
    expect(readdirSync(para()).filter((a) => a.endsWith('.txt')).sort()).toEqual(['INDICE.txt', 'OUTRA.txt']);
  });

  it('sem nenhuma lei na origem, falha e não apaga as que já estão no PC', () => {
    atualizarLeis(de(), para());
    rmSync(join(de(), 'CPX.json'));
    expect(() => atualizarLeis(de(), para())).toThrow(/nenhuma lei/);
    expect(readdirSync(para())).toContain('CPX.txt');
  });
});
