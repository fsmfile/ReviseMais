import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lerRegras, type Definicao } from './regras-pc.ts';

type K = 'a.lote' | 'a.teto';
const DEFS: Record<K, Definicao> = {
  'a.lote': { padrao: 10, minimo: 1, maximo: 30 },
  'a.teto': { padrao: 60, minimo: 0, maximo: 2000, semLimite: true },
};
const AGORA = new Date('2026-12-15T12:00:00Z');
let pasta: string;
let arq: string;
beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), 'regras-pc-'));
  arq = join(pasta, 'sub', 'regras.json');
});
afterEach(() => rmSync(pasta, { recursive: true, force: true }));
const gravarArquivo = (valores: Record<string, unknown>, texto?: string) => {
  mkdirSync(join(pasta, 'sub'), { recursive: true });
  writeFileSync(arq, texto ?? JSON.stringify({ lido_em: '2026-12-14T00:00:00Z', valores }));
};
const banco = (linhas: { chave: string; valor: unknown }[]) => async () => linhas;
const caiu = (msg: string) => async () => {
  throw new Error(msg);
};

describe('lerRegras', () => {
  it('banco respondeu: valores do banco, origem banco, arquivo gravado', async () => {
    const r = await lerRegras(DEFS, banco([{ chave: 'a.lote', valor: 5 }, { chave: 'a.teto', valor: null }]), arq, AGORA);
    expect(r).toEqual({ valores: { 'a.lote': 5, 'a.teto': null }, origem: 'banco', problemas: [] });
    expect(JSON.parse(readFileSync(arq, 'utf8'))).toEqual({ lido_em: AGORA.toISOString(), valores: { 'a.lote': 5, 'a.teto': null } });
  });

  it('banco falhou com 42P01 (adm_regras não existe): usa o arquivo, origem arquivo, arquivo intacto', async () => {
    gravarArquivo({ 'a.lote': 7, 'a.teto': 100 });
    const antes = readFileSync(arq, 'utf8');
    const r = await lerRegras(DEFS, caiu('Supabase 400: {"message":"Failed to run sql query: ERROR: 42P01: relation \\"public.adm_regras\\" does not exist"}'), arq, AGORA);
    expect(r.origem).toBe('arquivo');
    expect(r.valores).toEqual({ 'a.lote': 7, 'a.teto': 100 });
    expect(readFileSync(arq, 'utf8')).toBe(antes);
  });

  it('banco falhou e sem arquivo: padrões, origem padrao', async () => {
    const r = await lerRegras(DEFS, caiu('sem rede'), arq, AGORA);
    expect(r.origem).toBe('padrao');
    expect(r.valores).toEqual({ 'a.lote': 10, 'a.teto': 60 });
    expect(existsSync(arq)).toBe(false);
  });

  it('arquivo corrompido e banco fora: padrões', async () => {
    gravarArquivo({}, '{ isto não é json');
    const r = await lerRegras(DEFS, caiu('sem rede'), arq, AGORA);
    expect(r.origem).toBe('padrao');
    expect(r.valores).toEqual({ 'a.lote': 10, 'a.teto': 60 });
    expect(readFileSync(arq, 'utf8')).toBe('{ isto não é json');
  });

  it('arquivo com valor inválido e banco fora: o inválido cai no padrão', async () => {
    gravarArquivo({ 'a.lote': 99, 'a.teto': 5 });
    const r = await lerRegras(DEFS, caiu('x'), arq, AGORA);
    expect(r.origem).toBe('arquivo');
    expect(r.valores).toEqual({ 'a.lote': 10, 'a.teto': 5 });
  });

  it('valor inválido do banco (0 abaixo do mínimo, 2.5, "10", null sem semLimite) cai no arquivo ou no padrão, só naquela chave, e entra em problemas', async () => {
    for (const ruim of [0, 2.5, '10', null]) {
      rmSync(join(pasta, 'sub'), { recursive: true, force: true });
      const r = await lerRegras(DEFS, banco([{ chave: 'a.lote', valor: ruim }, { chave: 'a.teto', valor: 3 }]), arq, AGORA);
      expect(r.valores).toEqual({ 'a.lote': 10, 'a.teto': 3 });
      expect(r.origem).toBe('banco');
      expect(r.problemas).toHaveLength(1);
      expect(r.problemas[0]).toContain('a.lote');
    }
    gravarArquivo({ 'a.lote': 8 });
    const r = await lerRegras(DEFS, banco([{ chave: 'a.lote', valor: 0 }, { chave: 'a.teto', valor: 3 }]), arq, AGORA);
    expect(r.valores['a.lote']).toBe(8);
    expect(r.problemas).toHaveLength(1);
  });

  it('chave ausente no banco cai no arquivo', async () => {
    gravarArquivo({ 'a.lote': 4, 'a.teto': 9 });
    const r = await lerRegras(DEFS, banco([{ chave: 'a.teto', valor: 20 }]), arq, AGORA);
    expect(r.valores).toEqual({ 'a.lote': 4, 'a.teto': 20 });
    expect(r.problemas).toHaveLength(1);
    expect(JSON.parse(readFileSync(arq, 'utf8')).valores).toEqual({ 'a.lote': 4, 'a.teto': 20 });
  });

  it('null aceito onde semLimite (e guardado como null no arquivo)', async () => {
    const r = await lerRegras(DEFS, banco([{ chave: 'a.lote', valor: 3 }, { chave: 'a.teto', valor: null }]), arq, AGORA);
    expect(r.valores['a.teto']).toBeNull();
    expect(r.problemas).toEqual([]);
    gravarArquivo({ 'a.lote': 3, 'a.teto': null });
    const r2 = await lerRegras(DEFS, caiu('x'), arq, AGORA);
    expect(r2.valores['a.teto']).toBeNull();
  });

  it('nunca lança, nem se não dá para gravar o arquivo', async () => {
    writeFileSync(join(pasta, 'sub'), 'sou um arquivo, não uma pasta');
    const r = await lerRegras(DEFS, banco([{ chave: 'a.lote', valor: 5 }, { chave: 'a.teto', valor: 5 }]), arq, AGORA);
    expect(r.origem).toBe('banco');
    expect(r.valores['a.lote']).toBe(5);
  });
});
