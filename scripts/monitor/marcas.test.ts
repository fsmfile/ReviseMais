import { describe, expect, it } from 'vitest';
import { linhaDaMarca, sqlComMarca, sqlDesmarcar } from './marcas';

const fora = { alvo: 'questao' as const, tipo: 'fora_do_estudo' as const, motivo: "viagem a Búzios, d'água" };
const marca = { user_id: 'fdc2cc39-17e3-4939-8138-c6b0689db46c', questao_id: 'q1', texto: 'Qual o melhor dia?', fora };

describe('marca junto com a mudança da questão (um comando só)', () => {
  it('é uma única instrução: o update e o insert da marca andam juntos', () => {
    const s = sqlComMarca(`update public.questoes set status = 'nao_comentada' where id = 'q1' and status = 'pendente' returning id`, marca);
    expect(s).toMatch(/^with u as \(update public\.questoes .* returning id\)\s*insert into public\.marcas_monitor/s);
    expect(s).toMatch(/select .* from u/s);
    expect(s.split(';').length).toBe(1);
  });
  it('escapa o texto da pessoa', () => {
    expect(sqlComMarca('update x returning id', marca)).toContain("d''água");
  });
});

describe('desfazer marca injusta', () => {
  it('apaga as marcas da questão e devolve a não comentada para a fila', () => {
    const s = sqlDesmarcar('q1');
    expect(s).toMatch(/delete from public\.marcas_monitor where questao_id = 'q1'/);
    expect(s).toMatch(/update public\.questoes set status = 'pendente', comentada_em = null.* where id = 'q1' and status = 'nao_comentada'/s);
  });
});

describe('linha da marca no resumo', () => {
  it('questão, começo do id da pessoa, alvo, tipo e motivo', () => {
    expect(linhaDaMarca(marca)).toBe("MARCA: questão q1 · pessoa fdc2cc39 · questao · fora_do_estudo · viagem a Búzios, d'água");
  });
});
