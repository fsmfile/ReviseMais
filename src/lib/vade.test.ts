import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { editalParaVade, lerMensagemDoVade, temDireito } from './vade';
import type { Assunto, Dados, Disciplina, Plano } from './types';

const plano = (id: string, nome: string): Plano => ({ id, nome, orgao: null, cor: '#000', ordem: 0, pdf_path: null, data_prova: null });
const disc = (id: string, plano_id: string, nome: string): Disciplina => ({ id, plano_id, nome, ordem: 0 });
const ass = (id: string, disciplina_id: string, nome: string, ordem = 0): Assunto => ({ id, disciplina_id, codigo: null, nome, nivel: 0, ordem });
const dados = (planos: Plano[], disciplinas: Disciplina[], assuntos: Assunto[] = []) => ({ planos, disciplinas, assuntos }) as Pick<Dados, 'planos' | 'disciplinas' | 'assuntos'>;
const comDisc = (...nomes: string[]) => dados([plano('p', 'Plano')], nomes.map((n, i) => disc('d' + i, 'p', n)));

describe('temDireito', () => {
  it('reconhece disciplinas jurídicas', () => {
    expect(temDireito(comDisc('Direito Constitucional'))).toBe(true);
    expect(temDireito(comDisc('Noções de Direito Administrativo'))).toBe(true);
    expect(temDireito(comDisc('Legislação Específica'))).toBe(true);
    expect(temDireito(comDisc('Ética no Serviço Público'))).toBe(true);
    expect(temDireito(comDisc('Estatuto da Pessoa com Deficiência'))).toBe(true);
    expect(temDireito(comDisc('Código de Trânsito'))).toBe(true);
    expect(temDireito(comDisc('Regimento Interno'))).toBe(true);
    expect(temDireito(comDisc('Leis Penais Especiais'))).toBe(true);
    expect(temDireito(comDisc('DIREITO PENAL'))).toBe(true);
    expect(temDireito(comDisc('legislacao especifica'))).toBe(true);
  });
  it('não reconhece o resto', () => {
    expect(temDireito(comDisc('Português', 'Matemática', 'Informática'))).toBe(false);
    expect(temDireito(comDisc('Estatística', 'Leitura e interpretação', 'Raciocínio Lógico'))).toBe(false);
  });
  it('sem plano ou sem disciplina: falso', () => {
    expect(temDireito(dados([], []))).toBe(false);
    expect(temDireito(dados([plano('p', 'Plano')], []))).toBe(false);
  });
  it('ignora disciplina de plano que não está na lista', () => {
    expect(temDireito(dados([plano('p', 'Plano')], [disc('d', 'outro', 'Direito Civil')]))).toBe(false);
  });
});

describe('editalParaVade', () => {
  it('manda só os planos com disciplina jurídica, com nomes de disciplinas e assuntos', () => {
    const d = dados(
      [plano('p1', 'TRT'), plano('p2', 'Banco')],
      [disc('d1', 'p1', 'Direito Constitucional'), disc('d2', 'p1', 'Português'), disc('d3', 'p2', 'Matemática')],
      [ass('a2', 'd1', 'Arts. 37 a 41', 2), ass('a1', 'd1', 'Lei 8.112/1990', 1), ass('a3', 'd2', 'Crase')],
    );
    expect(editalParaVade(d)).toEqual({
      planos: [{ nome: 'TRT', disciplinas: [{ nome: 'Direito Constitucional', assuntos: ['Lei 8.112/1990', 'Arts. 37 a 41'] }] }],
    });
  });
  it('corta o que passa dos limites do Vade: texto em 1000 letras, 20 planos, 100 disciplinas, 300 assuntos', () => {
    const muitosPlanos = dados(
      Array.from({ length: 25 }, (_, i) => plano('p' + i, 'Plano ' + i)),
      Array.from({ length: 25 }, (_, i) => disc('d' + i, 'p' + i, 'Direito ' + i)),
    );
    expect(editalParaVade(muitosPlanos).planos).toHaveLength(20);
    const muitasDisc = dados([plano('p', 'P')], Array.from({ length: 130 }, (_, i) => disc('d' + i, 'p', 'Direito ' + i)));
    expect(editalParaVade(muitasDisc).planos[0].disciplinas).toHaveLength(100);
    const muitosAssuntos = dados([plano('p', 'P')], [disc('d', 'p', 'Direito Civil')], Array.from({ length: 350 }, (_, i) => ass('a' + i, 'd', 'Art. ' + i, i)));
    expect(editalParaVade(muitosAssuntos).planos[0].disciplinas[0].assuntos).toHaveLength(300);
    const longo = dados([plano('p', 'x'.repeat(1300))], [disc('d', 'p', 'Direito ' + 'y'.repeat(1300))], [ass('a', 'd', 'z'.repeat(1300))]);
    const r = editalParaVade(longo).planos[0];
    expect(r.nome).toHaveLength(1000);
    expect(r.disciplinas[0].nome).toHaveLength(1000);
    expect(r.disciplinas[0].assuntos[0]).toHaveLength(1000);
  });
  it('edital real (TRF3, Direito Penal com assunto de mais de 1000 letras) sai cortado e inteiro nos outros textos', () => {
    const linhas = readFileSync(join('editais', 'trf3-2026-vunesp', 'texto.txt'), 'utf8').split(/\r?\n/);
    const penal = linhas.slice(9679, 9688).join(' ').replace(/\s+/g, ' ').trim().replace(/^Direito Penal: /, '');
    expect(penal.length).toBeGreaterThan(1000);
    const r = editalParaVade(dados([plano('p', 'TRF3')], [disc('d', 'p', 'Direito Penal')], [ass('a1', 'd', penal, 1), ass('a2', 'd', 'Código Penal', 2)]));
    expect(r.planos[0].disciplinas[0].assuntos[0]).toBe(penal.slice(0, 1000));
    expect(r.planos[0].disciplinas[0].assuntos[1]).toBe('Código Penal');
  });
  it('sem Direito: lista vazia', () => {
    expect(editalParaVade(comDisc('Português'))).toEqual({ planos: [] });
  });
});

describe('lerMensagemDoVade', () => {
  const janela = {} as Window;
  const msg = (data: unknown, origin = 'https://x.app', source: unknown = janela) => ({ data, origin, source }) as unknown as MessageEvent;
  it('aceita as três mensagens combinadas', () => {
    expect(lerMensagemDoVade(msg({ tipo: 'vade:pronto' }), janela, 'https://x.app')).toEqual({ tipo: 'vade:pronto' });
    expect(lerMensagemDoVade(msg({ tipo: 'vade:titulo', titulo: 'Leitor' }), janela, 'https://x.app')).toEqual({ tipo: 'vade:titulo', titulo: 'Leitor' });
    expect(lerMensagemDoVade(msg({ tipo: 'vade:no-inicio', noInicio: true }), janela, 'https://x.app')).toEqual({ tipo: 'vade:no-inicio', noInicio: true });
  });
  it('recusa outra origem, outra janela e formato errado', () => {
    expect(lerMensagemDoVade(msg({ tipo: 'vade:pronto' }, 'https://outro.app'), janela, 'https://x.app')).toBeNull();
    expect(lerMensagemDoVade(msg({ tipo: 'vade:pronto' }, 'https://x.app', {}), janela, 'https://x.app')).toBeNull();
    expect(lerMensagemDoVade(msg({ tipo: 'vade:pronto' }), null, 'https://x.app')).toBeNull();
    expect(lerMensagemDoVade(msg({ tipo: 'vade:titulo', titulo: 3 }), janela, 'https://x.app')).toBeNull();
    expect(lerMensagemDoVade(msg({ tipo: 'vade:no-inicio', noInicio: 'sim' }), janela, 'https://x.app')).toBeNull();
    expect(lerMensagemDoVade(msg('texto'), janela, 'https://x.app')).toBeNull();
    expect(lerMensagemDoVade(msg(null), janela, 'https://x.app')).toBeNull();
  });
});
