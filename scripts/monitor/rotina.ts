// O Monitor por uma rotina do Claude na nuvem, sem o PC e sem chave nenhuma (docs/MONITOR.md, "Pela rotina do Claude";
// passo a passo em ROTINA-MONITOR.md). É o mesmo desenho da rotina das Explicações do Tô Advogando (scripts/explicacao/rotina.ts de lá).
// A rotina fala com o banco pelo conector do Supabase; este script só faz a parte que não precisa do banco, com as mesmas regras do
// exportar e do aplicar:
//   npx vite-node scripts/monitor/rotina-cli.ts -- preparar <entrada.json> [--pular id,id]   monta os lotes em monitor/lotes/ (quem está parado há
//                                                                          monitor.ocioso_min, dentro da cota, com as liberadas)
//   npx vite-node scripts/monitor/rotina-cli.ts -- gravar <monitor/comentarios/lote.json>     confere a saída do agente (a mesma validação do aplicar)
//                                                                          e diz o SQL que grava, um bloco por questão
// Nada aqui lê chave, fala com a rede ou grava no banco: o SQL sai num JSON, e quem roda é a rotina, pelo conector.
// O que esta rotina não faz (e o PC fazia): o aviso no celular de quem cadastrou (a chave está no PC e no Worker) e a contagem de
// tentativas em arquivo (a rotina não guarda nada entre uma hora e outra: quem pula a questão que falhou é a própria rotina, pelos
// avisos que ela já postou; ver ROTINA-MONITOR.md).
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { lit } from './api.ts';
import { dentroDaCota, lerCotas, SQL_COTAS } from './cota.ts';
import { chaveTexto, textoDaMarca, type ItemSaida, type Pendente } from './esquema.ts';
import { carimbo, pessoasOciosas } from './fila.ts';
import { linhaDaMarca, type Marca } from './marcas.ts';
import { lerRegrasDoMonitor } from './regras.ts';
import {
  COLUNAS_DO_LOTE,
  esperandoOMonitor,
  lerLiberadas,
  prepararItem,
  SQL_LIBERADAS_QUESTAO,
  SQL_PERGUNTAS_LIBERADAS,
  sqlAtender,
  sqlDaGravacao,
  sqlResponderPergunta,
  type NaFila,
  type PerguntaLiberada,
  type QuestaoDoLote,
} from './revisoes.ts';
import { semEdicao, sqlDoComentario } from './separacao.ts';

const lista = (consulta: string) => `coalesce((select json_agg(t) from (${consulta.trim()}) t), '[]'::json)`;
const ESPERANDO = `(select user_id from public.questoes where status = 'pendente'
   union select q.user_id from public.questoes q join public.pedidos_revisao r on r.questao_id = q.id
   where r.situacao = 'liberada' and r.atendida_em is null)`;

/** A consulta única da rodada (só leitura). A rotina grava o valor da coluna `entrada` em entrada.json, do jeito que veio. */
export const SQL_ENTRADA = `select json_build_object(
  'regras', ${lista(`select chave, valor from public.adm_regras where chave like 'monitor.%'`)},
  'pendentes', ${lista(`select ${COLUNAS_DO_LOTE.join(', ')}, atualizada_em from public.questoes where status = 'pendente' order by user_id, criada_em`)},
  'liberadas_questao', ${lista(SQL_LIBERADAS_QUESTAO)},
  'perguntas_liberadas', ${lista(SQL_PERGUNTAS_LIBERADAS)},
  'cotas', ${lista(SQL_COTAS)},
  'aprendizados', ${lista(`select id, user_id, materia, texto, fonte from public.aprendizados where user_id in ${ESPERANDO} order by criado_em`)},
  'outras', ${lista(`select id, user_id, materia, left(enunciado, 160) as enunciado from public.questoes where user_id in ${ESPERANDO}`)}
) as entrada`;

interface Aprendizado {
  id: string;
  user_id: string;
  materia: string;
  texto: string;
  fonte: string | null;
}
interface Outra {
  id: string;
  user_id: string;
  materia: string;
  enunciado: string;
}
export interface Entrada {
  regras: { chave: string; valor: unknown }[];
  pendentes: QuestaoDoLote[];
  liberadas_questao: { id: string }[];
  perguntas_liberadas: PerguntaLiberada[];
  cotas: { user_id: string; cota: unknown }[];
  aprendizados: Aprendizado[];
  outras: Outra[];
}

export interface Preparo {
  lotes: string[];
  resumo: string[];
}

/** Os lotes da rodada, com as mesmas regras do `exportar --automatico` (menos a contagem de tentativas, que é da rotina). */
export async function preparar(e: Entrada, agora = new Date(), pular: string[] = [], pasta = 'monitor'): Promise<Preparo> {
  const resumo: string[] = [];
  const { regras, problemas } = await lerRegrasDoMonitor(async () => e.regras);
  for (const p of problemas) resumo.push(`AVISO regras: ${p}`);
  const liberadas = await lerLiberadas(async (consulta) =>
    consulta === SQL_LIBERADAS_QUESTAO ? e.liberadas_questao : consulta === SQL_PERGUNTAS_LIBERADAS ? e.perguntas_liberadas : [],
  );
  const esperando = esperandoOMonitor(e.pendentes, liberadas);
  if (!esperando.length) return { lotes: [], resumo: ['Nenhuma questão esperando o Monitor.'] };

  const { cotas } = await lerCotas(async () => e.cotas);
  const { vai: naCota, passou } = dentroDaCota(esperando, cotas);
  if (passou.length) resumo.push(`${passou.length} questão(ões) além da cota do mês: fica(m) para o mês seguinte.`);

  const ociosas = pessoasOciosas(naCota, agora, regras.ociosoMin);
  const ainda = new Set(naCota.filter((q) => !ociosas.has(q.user_id)).map((q) => q.user_id));
  if (ainda.size) resumo.push(`${ainda.size} pessoa(s) cadastrou ou editou questão há menos de ${regras.ociosoMin} min: fica(m) para a próxima hora.`);
  const puladas = new Set(pular);
  const vai: NaFila[] = naCota.filter((q) => ociosas.has(q.user_id) && !puladas.has(q.id));
  const quantasPuladas = naCota.filter((q) => ociosas.has(q.user_id) && puladas.has(q.id)).length;
  if (quantasPuladas) resumo.push(`${quantasPuladas} questão(ões) pulada(s) porque já falharam antes (aviso já postado).`);
  if (!vai.length) return { lotes: [], resumo: [...resumo, 'Nenhuma questão pronta para o Monitor agora.'] };

  mkdirSync(join(pasta, 'lotes'), { recursive: true });
  mkdirSync(join(pasta, 'comentarios'), { recursive: true });
  const base = `rotina-${carimbo(agora)}`;
  const lotes: string[] = [];
  for (const user_id of [...new Set(vai.map((q) => q.user_id))]) {
    const qs = vai.filter((q) => q.user_id === user_id).map(({ user_id: _u, ...q }) => q);
    const materias = new Set(qs.map((q) => q.materia));
    const aprendizados = e.aprendizados.filter((a) => a.user_id === user_id && materias.has(a.materia)).map(({ user_id: _u, ...a }) => a);
    const outras = e.outras.filter((o) => o.user_id === user_id && !qs.some((q) => q.id === o.id)).map(({ user_id: _u, ...o }) => o);
    for (let i = 0; i < qs.length; i += regras.porLote) {
      const lote = `${base}-lote-${lotes.length + 1}`;
      writeFileSync(
        join(pasta, 'lotes', `${lote}.json`),
        JSON.stringify({ lote, user_id, questoes: qs.slice(i, i + regras.porLote), aprendizados, outras_questoes: outras }, null, 2),
      );
      lotes.push(join(pasta, 'lotes', `${lote}.json`));
    }
  }
  const lib = vai.filter((q) => q.liberada).length;
  resumo.push(`${vai.length} questão(ões) para o Monitor (${lib} liberada(s) pelo dono) de ${new Set(vai.map((q) => q.user_id)).size} pessoa(s), em ${lotes.length} lote(s).`);
  return { lotes, resumo };
}

interface Lote {
  lote: string;
  user_id: string;
  questoes: (Pendente & { assunto_id: string | null; materia: string })[];
  aprendizados: { id: string; texto: string }[];
}

export interface Gravacao {
  gravadas: string[];
  recusados: { questao_id: unknown; erros: string[] }[];
  marcas: string[];
  /** Entre begin; e commit;. Cada questão é um bloco: sem a questão gravada (apagada, editada, já comentada), nada dela é gravado. */
  sql: string;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Um marcador de dólar que não aparece em nenhum texto do bloco (o texto é de qualquer pessoa). */
function marcador(textos: string[], base: string): string {
  for (let i = 0; ; i++) {
    const m = `$${base}${i}$`;
    if (!textos.some((t) => t.includes(m))) return m;
  }
}

/**
 * Um bloco por questão, atômico: a gravação (com a marca e o fechamento da revisão, quando é o caso) e, só se ela gravou, o caderno.
 * `gravar` é a instrução do aplicar, que termina em `select id` ou `returning id` e não devolve linha quando a questão já não espera.
 */
function bloco(gravar: string, depois: string[]): string {
  const s = marcador([gravar], 's');
  const corpo = depois.length ? `\n  if v is not null then\n    ${depois.join(';\n    ')};\n  end if;` : '';
  const todo = `declare v text;\nbegin\n  execute ${s}${gravar.trim()}${s} into v;${corpo}\nend`;
  const b = marcador([todo], 'b');
  return `do ${b}\n${todo}\n${b};`;
}

/** Confere a saída do agente com a mesma validação do aplicar e devolve o SQL que grava, sem tocar no banco. */
export function gravar(arquivo: string, pasta = 'monitor'): Gravacao {
  const nome = basename(arquivo);
  const arqLote = join(pasta, 'lotes', nome);
  if (!existsSync(arqLote)) throw new Error(`falta ${arqLote} (o lote exportado)`);
  const lote = JSON.parse(readFileSync(arqLote, 'utf8')) as Lote;
  let itens: ItemSaida[];
  try {
    const saida = JSON.parse(readFileSync(arquivo, 'utf8')) as { itens?: unknown } | null;
    if (!Array.isArray(saida?.itens)) throw new Error();
    itens = saida.itens as ItemSaida[];
  } catch {
    // Sem copiar o trecho do arquivo (texto da pessoa).
    return { gravadas: [], recusados: [{ questao_id: null, erros: [`${nome}: o arquivo não é um JSON válido com a lista itens; grave de novo o arquivo inteiro`] }], marcas: [], sql: '' };
  }
  const porId = new Map(lote.questoes.map((q) => [q.id, q]));
  const chaves = new Map((lote.aprendizados ?? []).map((a) => [chaveTexto(a.texto), a.id]));
  const caderno = new Set((lote.aprendizados ?? []).map((a) => a.id));
  const blocos: string[] = [];
  const gravadas: string[] = [];
  const recusados: Gravacao['recusados'] = [];
  const marcas: string[] = [];

  for (const item of itens) {
    // O lote acabou de sair: a situação de liberada que ele traz é a do banco (banco = null, como na conferência do aplicar).
    const { q, erros } = prepararItem(item, porId.get(String(item?.questao_id)), null, lote.user_id);
    if (erros.length || !q) {
      recusados.push({ questao_id: item?.questao_id ?? null, erros });
      continue;
    }
    if (q.liberada === 'pergunta') {
      blocos.push(bloco(sqlAtender(sqlResponderPergunta(q.id, lote.user_id, item.resposta_pergunta), q.id, 'pergunta'), []));
      gravadas.push(q.id);
      continue;
    }
    const fora = item.fora_do_estudo;
    const marca: Marca | null = fora ? { user_id: lote.user_id, questao_id: q.id, texto: textoDaMarca(fora.alvo, q), fora } : null;
    if (marca) marcas.push(linhaDaMarca(marca));
    if (fora?.alvo === 'questao' && marca) {
      const update = `update public.questoes set status = 'nao_comentada', comentario_monitor = null, comentada_em = now(), atualizada_em = now()
             where id = ${lit(q.id)} and user_id = ${lit(lote.user_id)} and status = 'pendente'${semEdicao(q)} returning id`;
      blocos.push(bloco(sqlDaGravacao(update, q, marca), []));
      gravadas.push(q.id);
      continue;
    }
    const comentario = fora?.alvo === 'pergunta' ? { ...item.comentario, pergunta_fora_do_estudo: true } : item.comentario;
    const update = sqlDoComentario({ q, user_id: lote.user_id, comentario: comentario!, separacao: item.separacao });

    // O caderno: liga o que já existe e acrescenta o novo sem repetir (no lote e no banco), como o aplicar.
    const depois: string[] = [];
    const ligar = new Set((item.aprendizados_existentes ?? []).filter((id) => uuid.test(id) && caderno.has(id)));
    for (const n of item.aprendizados_novos ?? []) {
      const igual = chaves.get(chaveTexto(n.texto));
      if (igual) {
        ligar.add(igual);
        continue;
      }
      const id = randomUUID();
      const assunto = n.assunto_id && uuid.test(n.assunto_id) ? n.assunto_id : q.assunto_id;
      depois.push(
        `insert into public.aprendizados (id, user_id, materia, assunto_id, texto, fonte, questoes, origem)
     select ${lit(id)}, ${lit(lote.user_id)}, ${lit(q.materia)}, ${lit(assunto)}, ${lit(n.texto.trim())}, ${lit(n.fonte.trim())}, array[${lit(q.id)}]::uuid[], 'monitor'
      where not exists (select 1 from public.aprendizados a where a.user_id = ${lit(lote.user_id)} and lower(a.texto) = lower(${lit(n.texto.trim())}))`,
      );
      chaves.set(chaveTexto(n.texto), id);
      caderno.add(id);
    }
    for (const id of ligar)
      depois.push(
        `update public.aprendizados set questoes = array_append(questoes, ${lit(q.id)}::uuid) where id = ${lit(id)} and user_id = ${lit(lote.user_id)} and not (${lit(q.id)}::uuid = any(questoes))`,
      );
    blocos.push(bloco(sqlDaGravacao(update, q, marca), depois));
    gravadas.push(q.id);
  }
  return { gravadas, recusados, marcas, sql: blocos.length ? `begin;\n${blocos.join('\n')}\ncommit;` : '' };
}

export async function principal(args: string[]): Promise<number> {
  const [acao, arquivo, ...resto] = args;
  if (acao === 'preparar' && arquivo) {
    const i = resto.indexOf('--pular');
    const pular = i < 0 ? [] : String(resto[i + 1] ?? '').split(',').filter(Boolean);
    const entrada = JSON.parse(readFileSync(arquivo, 'utf8')) as Entrada;
    console.log(JSON.stringify(await preparar(entrada, new Date(), pular), null, 2));
    return 0;
  }
  if (acao === 'gravar' && arquivo) {
    console.log(JSON.stringify(gravar(arquivo), null, 2));
    return 0;
  }
  if (acao === 'sql') {
    console.log(SQL_ENTRADA);
    return 0;
  }
  console.error('Uso: npx vite-node scripts/monitor/rotina-cli.ts -- sql | preparar <entrada.json> [--pular id,id] | gravar <monitor/comentarios/lote.json>');
  return 2;
}
