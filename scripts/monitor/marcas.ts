// Marcas de quem mandou ao Monitor o que não é estudo (tabela marcas_monitor, migração 0010; docs/MONITOR.md).
// O SQL fica aqui, puro, para ser testado sem banco (marcas.test.ts).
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
 * Junta a mudança da questão e a marca numa instrução só: ou as duas acontecem, ou nenhuma.
 * `update` precisa terminar em `returning id` e só casar com a questão ainda pendente; sem linha, nada é marcado.
 */
export const sqlComMarca = (update: string, m: Marca): string =>
  `with u as (${update.trim()})
   insert into public.marcas_monitor (user_id, questao_id, alvo, tipo, texto, motivo)
   select ${lit(m.user_id)}, u.id, ${lit(m.fora.alvo)}, ${lit(m.fora.tipo)}, ${lit(m.texto)}, ${lit(m.fora.motivo.trim())} from u
   returning questao_id as id`;

/** Desfaz marca injusta: apaga as marcas da questão e, se ela ficou "não comentada", devolve para a fila do Monitor. */
export const sqlDesmarcar = (questao_id: string): string =>
  `with m as (delete from public.marcas_monitor where questao_id = ${lit(questao_id)} returning id)
   update public.questoes set status = 'pendente', comentada_em = null, atualizada_em = now()
   where id = ${lit(questao_id)} and status = 'nao_comentada'
   returning id, (select count(*) from m) as marcas_apagadas`;

/** Uma linha por marca no resumo do aplicar, para o dono conferir se é justa (sem o texto da pessoa). */
export const linhaDaMarca = (m: Marca): string =>
  `MARCA: questão ${m.questao_id} · pessoa ${m.user_id.slice(0, 8)} · ${m.fora.alvo} · ${m.fora.tipo} · ${m.fora.motivo.trim()}`;
