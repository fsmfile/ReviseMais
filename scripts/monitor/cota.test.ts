import { describe, expect, it } from 'vitest';
import { dentroDaCota, lerCotas, SQL_COTAS } from './cota';

const linha = (user_id: string, restam: number) => ({ user_id, cota: { garantidas: 3, bonus: 0, usadas: 3 - restam, restam, volta_em: '2027-01-01' } });
const q = (id: string, user_id: string, dia: number, liberada: 'questao' | 'pergunta' | null = null) => ({ id, user_id, criada_em: `2026-12-0${dia}T10:00:00Z`, liberada });

describe('lerCotas', () => {
  it('só quem tem limite entra na lista (cobrança desligada: ninguém)', async () => {
    const r = await lerCotas(async (c) => (c === SQL_COTAS ? [linha('u1', 1), { user_id: 'u2', cota: null }] : []));
    expect([...r.cotas.keys()]).toEqual(['u1']);
    expect(r.aviso).toBeNull();
  });
  it('sem a 020 no banco (42883 da cota_do_monitor): sem limite, com aviso', async () => {
    const r = await lerCotas(async () => {
      throw new Error('Supabase 400: {"message":"Failed to run sql query: ERROR: 42883: function public.cota_do_monitor(uuid) does not exist"}');
    });
    expect(r.cotas.size).toBe(0);
    expect(r.aviso).toMatch(/020/);
  });
  it('outro erro lança: a rodada falha em vez de gastar além da cota', async () => {
    const erro = (m: string) => lerCotas(async () => Promise.reject(new Error(m)));
    await expect(erro('Supabase 500: upstream timeout')).rejects.toThrow(/500/);
    await expect(erro('Supabase 400: ERROR: 42883: function public.regra_valendo(text, uuid) does not exist')).rejects.toThrow(/regra_valendo/);
  });
});

describe('dentroDaCota', () => {
  it('conta por pessoa: uma sem limite não é cortada pela cota da outra', async () => {
    const { cotas } = await lerCotas(async () => [linha('u1', 1)]);
    const r = dentroDaCota([q('a', 'u1', 1), q('b', 'u1', 2), q('c', 'u2', 1), q('d', 'u2', 2)], cotas);
    expect(r.vai.map((x) => x.id)).toEqual(['a', 'c', 'd']);
    expect(r.passou.map((x) => x.id)).toEqual(['b']);
  });
  it('o que o dono liberou (questão ou pergunta) vai sempre, sem ocupar vaga', async () => {
    const { cotas } = await lerCotas(async () => [linha('u1', 1)]);
    const r = dentroDaCota([q('p', 'u1', 1, 'pergunta'), q('l', 'u1', 1, 'questao'), q('a', 'u1', 2), q('b', 'u1', 3)], cotas);
    expect(r.vai.map((x) => x.id)).toEqual(['p', 'l', 'a']);
  });
});
