// Revisão das negadas (tabela pedidos_revisao e função rev_liberar, migração 0012; docs/MONITOR.md): o que o dono liberou
// e como o Monitor fecha a revisão depois de gravar. O SQL fica aqui, puro, para ser testado sem banco (revisoes.test.ts).
//   - questão liberada: volta a "pendente" (a rev_liberar faz isso) e vai ao agente com `liberada: 'questao'`, para não ser negada de novo;
//   - pergunta liberada: a questão continua "comentada" e vai ao agente com `liberada: 'pergunta'` (modo só a pergunta).
// Quando o Monitor grava, a revisão ganha `atendida_em` na mesma instrução (sqlAtender): sem questão gravada, a revisão fica aberta.
import { lit, sql } from './api.ts';
import { insercaoDaMarca, type Marca } from './marcas.ts';

export type AlvoRevisao = 'questao' | 'pergunta';

/** As colunas da questão que vão para o lote (o agente lê). `atualizada_em` fica de fora: cada consulta diz qual hora conta. */
export const COLUNAS_DO_LOTE = [
  'id',
  'user_id',
  'materia',
  'assunto_id',
  'banca',
  'prova',
  'formato',
  'enunciado',
  'alternativas',
  'marcada',
  'gabarito',
  'comentario',
  'pergunta',
  'criada_em',
] as const;

export interface QuestaoDoLote {
  id: string;
  user_id: string;
  materia: string;
  assunto_id: string | null;
  banca: string | null;
  prova: string | null;
  formato: string;
  enunciado: string;
  alternativas: unknown;
  marcada: string | null;
  gabarito: string;
  comentario: string;
  pergunta: string;
  criada_em: string;
  /** Na pergunta liberada, a hora da liberação (a espera de ociosidade conta dela). */
  atualizada_em: string;
}
export interface PerguntaLiberada extends QuestaoDoLote {
  comentario_monitor: Record<string, unknown>;
}
export interface Liberadas {
  /** Ids das questões pendentes que o dono liberou (revisão da questão liberada e ainda não atendida). */
  questoes: Set<string>;
  perguntas: PerguntaLiberada[];
  /** Não nulo quando o banco ainda não tem a 0012: o `exportar` escreve `AVISO revisões: …` e segue como antes. */
  aviso: string | null;
}
/** Item da fila do Monitor: a pendente (liberada ou não) ou a pergunta liberada, com o comentário de contexto. */
export type NaFila = QuestaoDoLote & { liberada: AlvoRevisao | null; comentario_existente?: Record<string, unknown> };

const ABERTA_LIBERADA = `r.situacao = 'liberada' and r.atendida_em is null`;

export const SQL_LIBERADAS_QUESTAO = `select q.id from public.questoes q
 where q.status = 'pendente'
   and exists (select 1 from public.pedidos_revisao r where r.questao_id = q.id and r.alvo = 'questao' and ${ABERTA_LIBERADA})`;

export const SQL_PERGUNTAS_LIBERADAS = `select ${COLUNAS_DO_LOTE.map((c) => `q.${c}`).join(', ')}, r.decidida_em as atualizada_em, q.comentario_monitor
  from public.questoes q
  join public.pedidos_revisao r on r.questao_id = q.id and r.alvo = 'pergunta' and ${ABERTA_LIBERADA}
 where q.status = 'comentada' and q.comentario_monitor ? 'pergunta_fora_do_estudo'
 order by q.user_id, q.criada_em`;

/** A lista do `desmarcar` sem argumento: as revisões que esperam o dono, mais antigas primeiro (com o id para liberar). */
export const SQL_REVISOES_PEDIDAS = `select q.protocolo, r.alvo, r.questao_id, left(r.user_id::text, 8) as pessoa, r.pedida_em
  from public.pedidos_revisao r
  join public.questoes q on q.id = r.questao_id
 where r.situacao = 'pedida'
 order by r.pedida_em`;

/**
 * Grava a questão e fecha a revisão liberada numa instrução só, com todos os CTEs no nível de cima (o Postgres recusa WITH
 * com gravação dentro de outro WITH). `update` termina em `returning id`; sem linha, nem a marca nem o fechamento acontecem.
 */
export const sqlAtender = (update: string, questao_id: string, alvo: AlvoRevisao, marca?: Marca): string =>
  `with u as (${update.trim()}),${marca ? `\n   m as (${insercaoDaMarca(marca)}),` : ''}
   r as (update public.pedidos_revisao set atendida_em = now()
          where questao_id = ${lit(questao_id)} and questao_id in (select id from u) and alvo = ${lit(alvo)} and situacao = 'liberada' and atendida_em is null)
   select id from u`;

/**
 * Modo só a pergunta: a resposta entra no comentário que já existe, a pergunta deixa de estar negada e a questão volta a ser
 * "nova" para a pessoa. Só casa com a questão ainda comentada e com a pergunta negada (apagada ou já respondida: nenhuma linha).
 */
export const sqlResponderPergunta = (questao_id: string, user_id: string, resposta: unknown): string =>
  `update public.questoes set comentario_monitor = (comentario_monitor - 'pergunta_fora_do_estudo') || jsonb_build_object('resposta_pergunta', ${lit(resposta)}::jsonb),
          lida_em = null, atualizada_em = now()
    where id = ${lit(questao_id)} and user_id = ${lit(user_id)} and status = 'comentada' and comentario_monitor ? 'pergunta_fora_do_estudo'
    returning id`;

const mensagem = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** O banco ainda não tem a 0012: a tabela pedidos_revisao (42P01) ou a função rev_liberar (42883) não existe. */
export function faltaA0012(e: unknown): boolean {
  const m = mensagem(e);
  return (m.includes('42P01') && m.includes('pedidos_revisao')) || (m.includes('42883') && m.includes('rev_liberar'));
}

type Consultar = (consulta: string) => Promise<unknown[]>;

/**
 * O que o dono liberou e o Monitor ainda não atendeu. Sem a 0012 no banco: nada liberado, com aviso (a rodada segue como antes).
 * Qualquer outro erro LANÇA: a rodada falha como quando o banco não responde, e nenhuma liberada vai ao agente sem a marca.
 */
export async function lerLiberadas(consultar: Consultar = sql): Promise<Liberadas> {
  try {
    const questoes = (await consultar(SQL_LIBERADAS_QUESTAO)) as { id: string }[];
    const perguntas = (await consultar(SQL_PERGUNTAS_LIBERADAS)) as PerguntaLiberada[];
    return { questoes: new Set(questoes.map((r) => String(r.id))), perguntas, aviso: null };
  } catch (e) {
    if (!faltaA0012(e)) throw e;
    return { questoes: new Set(), perguntas: [], aviso: `falta a migração 0012 no banco; seguindo sem as liberadas (${mensagem(e).slice(0, 160)})` };
  }
}

/** A fila da rodada: as pendentes (com `liberada` 'questao' ou null) e as perguntas liberadas. Ociosos, tentativas e lotes usam esta lista. */
export function esperandoOMonitor(pendentes: QuestaoDoLote[], l: Pick<Liberadas, 'questoes' | 'perguntas'>): NaFila[] {
  return [
    ...pendentes.map((q): NaFila => ({ ...q, liberada: l.questoes.has(q.id) ? 'questao' : null })),
    ...l.perguntas.map(({ comentario_monitor, ...q }): NaFila => ({ ...q, liberada: 'pergunta', comentario_existente: comentario_monitor })),
  ];
}

/** O que a rev_liberar devolve: `{ ok, protocolo, alvo, com_pedido, marcas, … }` ou `{ erro }`. */
export interface ResultadoLiberar {
  ok?: boolean;
  erro?: string;
  protocolo?: string;
  alvo?: string;
  com_pedido?: boolean;
  marcas?: number;
}

/** A linha que o `desmarcar` imprime depois de chamar a rev_liberar. */
export function fraseDaLiberacao(r: ResultadoLiberar): string {
  if (r.erro === 'nada_a_liberar') return 'Esta questão não está negada (ou a pergunta não foi negada). Nada mudou.';
  if (r.erro === 'nao_existe') return 'Não achei esta questão (apagada ou id errado). Nada mudou.';
  if (r.erro || !r.ok) return `Não deu para liberar (${r.erro ?? 'resposta inesperada'}). Nada mudou.`;
  const oque =
    r.alvo === 'pergunta'
      ? 'pergunta liberada; na próxima rodada o Monitor responde só a pergunta.'
      : 'questão liberada; voltou para a fila do Monitor (pendente) e não pode ser negada de novo.';
  const pedido = r.com_pedido ? 'O pedido de revisão da pessoa foi atendido.' : 'Sem pedido da pessoa: liberada por você.';
  return `${r.protocolo}: ${oque} ${pedido} ${r.marcas ?? 0} marca(s) apagada(s).`;
}
