// arquivo compartilhado: igual a `ReviseMais/scripts/monitor/regras-pc.ts` e a `AdvogandoGame/scripts/explicacao/regras-pc.ts`; mude nos dois.
// Lê as regras do banco a cada rodada, guarda o último valor num arquivo e cai nele (ou no padrão do código) se o banco falhar.
// Nunca lança: a fila não pode parar porque o banco, a rede ou o arquivo falharam. Só decide e lê/grava o arquivo (testável).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export interface Definicao { padrao: number | null; minimo: number; maximo: number; semLimite?: boolean }
export type Valores<K extends string> = Record<K, number | null>;
export interface Leitura<K extends string> { valores: Valores<K>; origem: 'banco' | 'arquivo' | 'padrao'; problemas: string[] }

/** Inteiro entre mínimo e máximo, ou null só onde a regra aceita "sem limite". */
function valido(d: Definicao, v: unknown): v is number | null {
  if (v === null) return d.semLimite === true;
  return typeof v === 'number' && Number.isInteger(v) && v >= d.minimo && v <= d.maximo;
}

/** Os valores válidos do arquivo ({} se não existe, não é JSON ou tem outra forma). */
function doArquivo<K extends string>(defs: Record<K, Definicao>, arquivo: string): Partial<Valores<K>> {
  try {
    const bruto = JSON.parse(readFileSync(arquivo, 'utf8')) as { valores?: Record<string, unknown> } | null;
    const v = bruto && typeof bruto === 'object' && bruto.valores && typeof bruto.valores === 'object' ? bruto.valores : {};
    const r: Partial<Valores<K>> = {};
    for (const k of Object.keys(defs) as K[]) if (Object.prototype.hasOwnProperty.call(v, k) && valido(defs[k], v[k])) r[k] = v[k] as number | null;
    return r;
  } catch {
    return {};
  }
}

export async function lerRegras<K extends string>(
  defs: Record<K, Definicao>,
  consultar: () => Promise<{ chave: string; valor: unknown }[]>,
  arquivo: string,
  agora: Date = new Date(),
): Promise<Leitura<K>> {
  const chaves = Object.keys(defs) as K[];
  const guardado = doArquivo(defs, arquivo);
  const valores = {} as Valores<K>;
  const problemas: string[] = [];

  let linhas: { chave: string; valor: unknown }[] | null = null;
  try {
    const r = await consultar();
    if (Array.isArray(r)) linhas = r;
  } catch {
    linhas = null;
  }

  if (!linhas) {
    let doArq = 0;
    for (const k of chaves) {
      if (k in guardado) {
        valores[k] = guardado[k] as number | null;
        doArq++;
      } else valores[k] = defs[k].padrao;
    }
    return { valores, origem: doArq ? 'arquivo' : 'padrao', problemas };
  }

  for (const k of chaves) {
    const linha = linhas.find((l) => l && l.chave === k);
    if (linha && valido(defs[k], linha.valor)) {
      valores[k] = linha.valor;
      continue;
    }
    const razao = linha ? `valor inválido no banco (${JSON.stringify(linha.valor)})` : 'ausente no banco';
    if (k in guardado) {
      valores[k] = guardado[k] as number | null;
      problemas.push(`${k}: ${razao}; usando o último valor lido (${JSON.stringify(valores[k])})`);
    } else {
      valores[k] = defs[k].padrao;
      problemas.push(`${k}: ${razao}; usando o padrão (${JSON.stringify(valores[k])})`);
    }
  }
  try {
    mkdirSync(dirname(arquivo), { recursive: true });
    writeFileSync(arquivo, JSON.stringify({ lido_em: agora.toISOString(), valores }, null, 2));
  } catch {
    problemas.push('não consegui gravar o arquivo das regras (o último valor não fica guardado)');
  }
  return { valores, origem: 'banco', problemas };
}
