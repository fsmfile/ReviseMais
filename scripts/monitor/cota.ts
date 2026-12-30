// A cota mensal de cada plano (migração 020 do Tô Advogando): quem espera o Monitor e quem fica para o mês seguinte.
// Com a cobrança desligada, a função do banco devolve null para todos e ninguém é cortado.
import { lerCota, passouDaCota, type CotaDoMonitor } from '../../src/lib/cotaMonitor.ts';
import { sql } from './api.ts';
import type { AlvoRevisao } from './revisoes.ts';

export const SQL_COTAS = `select u.id as user_id, public.cota_do_monitor(u.id) as cota
  from (select distinct user_id as id from public.questoes where status = 'pendente') u`;

export interface Cotas {
  /** Só quem tem limite. */
  cotas: Map<string, CotaDoMonitor>;
  /** Não nulo quando o banco ainda não tem a 020: o `exportar` escreve `AVISO cota: …` e segue sem limite. */
  aviso: string | null;
}

/** Qualquer erro que não seja a falta da 020 LANÇA: a rodada falha em vez de comentar além da cota. */
export async function lerCotas(consultar: (consulta: string) => Promise<unknown[]> = sql): Promise<Cotas> {
  try {
    const linhas = (await consultar(SQL_COTAS)) as { user_id: string; cota: unknown }[];
    const cotas = new Map<string, CotaDoMonitor>();
    for (const l of linhas) {
      const c = lerCota(l.cota);
      if (c) cotas.set(l.user_id, c);
    }
    return { cotas, aviso: null };
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (!(m.includes('42883') && m.includes('cota_do_monitor'))) throw e;
    return { cotas: new Map(), aviso: `falta a migração 020 no banco; seguindo sem limite (${m.slice(0, 160)})` };
  }
}

/** Separa a fila: o que o Monitor comenta agora e o que passou da cota da pessoa. O que o dono liberou vai sempre. */
export function dentroDaCota<T extends { id: string; user_id: string; criada_em: string; liberada: AlvoRevisao | null }>(
  esperando: readonly T[],
  cotas: ReadonlyMap<string, CotaDoMonitor>,
): { vai: T[]; passou: T[] } {
  const depois = new Set<string>();
  for (const [pessoa, cota] of cotas) {
    const dela = esperando.filter((q) => q.user_id === pessoa).map((q) => ({ id: q.id, criada_em: q.criada_em, liberada: q.liberada !== null }));
    for (const id of passouDaCota(dela, cota)) depois.add(id);
  }
  return { vai: esperando.filter((q) => !depois.has(q.id)), passou: esperando.filter((q) => depois.has(q.id)) };
}
