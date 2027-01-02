// O Monitor pela rotina do Claude (rotina.ts): os lotes saem da consulta única com as regras do exportar, e o gravar devolve o SQL
// do aplicar, um bloco por questão. O SQL foi rodado num Postgres de teste (PGlite) em 02/01/2027: comentada, negada com marca,
// liberada com a revisão fechada, caderno sem repetir e rodar duas vezes sem efeito.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gravar, preparar, SQL_ENTRADA, type Entrada } from './rotina.ts';

const AGORA = new Date('2027-01-02T12:00:00Z');
const ha = (min: number) => new Date(AGORA.getTime() - min * 60_000).toISOString();
const P = '11111111-1111-1111-1111-111111111111';
const OUTRA = '22222222-2222-2222-2222-222222222222';
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

const questao = (n: number, user_id: string, min: number) => ({
  id: id(n),
  user_id,
  materia: 'Direito Civil',
  assunto_id: null,
  banca: 'FGV',
  prova: null,
  formato: 'multipla',
  enunciado: `Enunciado ${n}.`,
  alternativas: [{ letra: 'A', texto: 'um' }, { letra: 'B', texto: 'dois' }],
  texto_livre: null,
  marcada: 'B',
  gabarito: 'A',
  comentario: '',
  pergunta: '',
  criada_em: ha(min),
  atualizada_em: ha(min),
});

const entrada = (e: Partial<Entrada> = {}): Entrada => ({
  regras: [{ chave: 'monitor.ocioso_min', valor: 20 }],
  pendentes: [],
  liberadas_questao: [],
  perguntas_liberadas: [],
  cotas: [],
  aprendizados: [],
  outras: [],
  ...e,
});

describe('SQL_ENTRADA', () => {
  it('é uma consulta só de leitura', () => {
    expect(SQL_ENTRADA).toMatch(/^select json_build_object\(/);
    expect(SQL_ENTRADA).not.toMatch(/\b(insert|update|delete|truncate|drop|alter)\b/i);
  });
});

describe('preparar', () => {
  it('sem nada esperando, não monta lote', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'rotina-'));
    expect((await preparar(entrada(), AGORA, [], pasta)).lotes).toEqual([]);
  });

  it('só vai quem parou de cadastrar há 20 minutos (a regra do banco), e a pessoa vai inteira', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'rotina-'));
    const r = await preparar(entrada({ pendentes: [questao(1, P, 60), questao(2, P, 25), questao(3, OUTRA, 5)] }), AGORA, [], pasta);
    expect(r.lotes).toHaveLength(1);
    const lote = JSON.parse(readFileSync(r.lotes[0], 'utf8'));
    expect(lote.user_id).toBe(P);
    expect(lote.questoes.map((q: { id: string }) => q.id)).toEqual([id(1), id(2)]);
    expect(r.resumo.join(' ')).toContain('há menos de 20 min');
  });

  it('a regra monitor.ocioso_min do banco vale mais que o padrão', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'rotina-'));
    const r = await preparar(entrada({ regras: [{ chave: 'monitor.ocioso_min', valor: 90 }], pendentes: [questao(1, P, 60)] }), AGORA, [], pasta);
    expect(r.lotes).toEqual([]);
  });

  it('pula as questões que já falharam (a rotina passa os ids) e marca a liberada pelo dono', async () => {
    const pasta = mkdtempSync(join(tmpdir(), 'rotina-'));
    const r = await preparar(entrada({ pendentes: [questao(1, P, 60), questao(2, P, 60)], liberadas_questao: [{ id: id(2) }] }), AGORA, [id(1)], pasta);
    const lote = JSON.parse(readFileSync(r.lotes[0], 'utf8'));
    expect(lote.questoes.map((q: { id: string; liberada: unknown }) => [q.id, q.liberada])).toEqual([[id(2), 'questao']]);
    expect(r.resumo.join(' ')).toContain('1 questão(ões) pulada(s)');
  });
});

describe('gravar', () => {
  async function loteCom(itens: unknown[]) {
    const pasta = mkdtempSync(join(tmpdir(), 'rotina-'));
    const r = await preparar(
      entrada({ pendentes: [questao(1, P, 60), questao(2, P, 60)], aprendizados: [{ id: id(90), user_id: P, materia: 'Direito Civil', texto: 'Ideia antiga', fonte: 'CC' }] }),
      AGORA,
      [],
      pasta,
    );
    const saida = r.lotes[0].replace('/lotes/', '/comentarios/');
    writeFileSync(saida, JSON.stringify({ itens }));
    return gravar(saida, pasta);
  }
  const comentario = {
    versao: 1,
    resposta_oficial: { letra: 'A', confere: true },
    alternativas: [{ letra: 'A', correta: true, explicacao: "Certa ('aspas' e $s0$)." }, { letra: 'B', correta: false, explicacao: 'Errada.' }],
    sobre_o_que_voce_escreveu: { acertou: [], ajustar: [], faltou: [] },
    complemento: [],
    parecidas: [],
    fontes: [{ referencia: 'CC, art. 1', url: 'https://www.planalto.gov.br/x' }],
  };

  it('um bloco por questão, entre begin e commit, e o caderno sem repetir', async () => {
    const g = await loteCom([
      { questao_id: id(1), user_id: P, comentario, aprendizados_novos: [{ texto: 'ideia  antiga', fonte: 'CC' }, { texto: 'Ideia nova', fonte: 'CC, art. 2' }] },
      { questao_id: id(2), user_id: P, fora_do_estudo: { alvo: 'questao', tipo: 'fora_do_estudo', motivo: 'Não é estudo.' } },
    ]);
    expect(g.gravadas).toEqual([id(1), id(2)]);
    expect(g.recusados).toEqual([]);
    expect(g.marcas).toHaveLength(1);
    expect(g.sql.startsWith('begin;\n')).toBe(true);
    expect(g.sql.endsWith('\ncommit;')).toBe(true);
    expect(g.sql.match(/^do \$b\d+\$$/gm)).toHaveLength(2);
    // "ideia  antiga" já está no caderno: só liga; "Ideia nova" entra uma vez.
    expect(g.sql.match(/insert into public\.aprendizados/g)).toHaveLength(1);
    expect(g.sql).toContain(`where id = '${id(90)}'`);
    // O marcador do bloco não aparece no texto da pessoa (que tem "$s0$").
    expect(g.sql).toContain('execute $s1$');
  });

  it('recusa o item inválido sem gravar nada dele', async () => {
    const g = await loteCom([{ questao_id: id(1), user_id: P, comentario: { ...comentario, fontes: [] } }]);
    expect(g.gravadas).toEqual([]);
    expect(g.recusados).toHaveLength(1);
    expect(g.sql).toBe('');
  });
});
