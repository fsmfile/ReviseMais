// Marcas de quem mandou ao Monitor o que não é estudo (tabela marcas_monitor, migração 0010; docs/MONITOR.md).
// O SQL fica aqui, puro, para ser testado sem banco (marcas.test.ts). Marca injusta sai pelo `monitor:desmarcar`,
// que libera a questão ou a pergunta pela rev_liberar da migração 0012 (revisoes.ts).
import { lit } from './api.ts';
import type { ForaDoEstudo } from './esquema.ts';

export interface Marca {
  user_id: string;
  questao_id: string;
  /** O enunciado ou a pergunta como estava (textoDaMarca). */
  texto: string;
  fora: ForaDoEstudo;
}

/**
 * O insert da marca, que lê a questão gravada do CTE `u` (sem linha em `u`, nada é marcado).
 * Usado aqui e no `sqlAtender` (revisoes.ts), sempre no nível de cima do WITH.
 */
export const insercaoDaMarca = (m: Marca): string =>
  `insert into public.marcas_monitor (user_id, questao_id, alvo, tipo, texto, motivo)
   select ${lit(m.user_id)}, u.id, ${lit(m.fora.alvo)}, ${lit(m.fora.tipo)}, ${lit(m.texto)}, ${lit(m.fora.motivo.trim())} from u`;

/**
 * Junta a mudança da questão e a marca numa instrução só: ou as duas acontecem, ou nenhuma.
 * `update` precisa terminar em `returning id` e só casar com a questão ainda pendente; sem linha, nada é marcado.
 * Questão liberada pelo dono usa o `sqlAtender` (revisoes.ts), que põe a marca no mesmo WITH.
 */
export const sqlComMarca = (update: string, m: Marca): string =>
  `with u as (${update.trim()})
   ${insercaoDaMarca(m)}
   returning questao_id as id`;

/** Uma linha por marca no resumo do aplicar, para o dono conferir se é justa (sem o texto da pessoa). */
export const linhaDaMarca = (m: Marca): string =>
  `MARCA: questão ${m.questao_id} · pessoa ${m.user_id.slice(0, 8)} · ${m.fora.alvo} · ${m.fora.tipo} · ${m.fora.motivo.trim()}`;
