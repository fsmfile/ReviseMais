// A separação que o Monitor faz da questão escrita num campo só (texto_livre): conferência contra o que a pessoa escreveu e o
// SQL que grava tudo junto. Desenho: docs/superpowers/specs/2026-12-29-cadastro-texto-livre-design.md. Puro, testado sem banco.
// Regra: o Monitor só SEPARA. Corrige letra lida errado pela foto; não reescreve, não completa e nunca mexe em número.
import { aguardaSeparacao, CERTO_ERRADO, LETRAS } from '../../src/lib/questoes.ts';
import { lit } from './api.ts';
import type { Pendente, SeparacaoMonitor } from './esquema.ts';

/** O app não reconheceu as partes: o item do Monitor precisa trazer `separacao`. */
export const precisaSeparar = (q: Pendente): boolean => aguardaSeparacao(q);

/** A pessoa não informou a resposta certa. (Ausente é outra coisa: o lote não disse.) */
export const semGabarito = (q: Pendente): boolean => q.gabarito === '';

// ── Fidelidade ao texto ──

/** Um pedaço pode ter até esta parte das palavras diferente do original (letra trocada pela foto)... */
const MINIMO_IGUAL = 0.85;
/** ...menos os curtos, que precisam estar lá exatamente, com as palavras juntas: em 3 palavras, uma já muda o sentido. */
const CURTO = 3;

/** Sem acento, caixa nem pontuação; "5º", "5°" e "5o" são a mesma palavra. */
const palavras = (t: string): string[] =>
  t
    .replace(/°/g, 'º')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Tamanho da maior sequência de palavras em comum, na ordem (com o que vier no meio). */
function emComum(a: string[], b: string[]): number {
  let linha = new Array<number>(b.length + 1).fill(0);
  for (const p of a) {
    const nova = [0];
    for (let j = 0; j < b.length; j++) nova.push(p === b[j] ? linha[j] + 1 : Math.max(linha[j + 1], nova[j]));
    linha = nova;
  }
  return linha[b.length];
}

/**
 * `onde` diz qual pedaço. A mensagem não copia o texto da pessoa: ela volta para o Claude na linha de comando do agendado.ps1,
 * onde um texto malicioso (ou uma aspa) viraria instrução ou opção do programa. O número é uma palavra só, sem espaço nem aspa.
 */
function errosDoPedaco(onde: string, pedaco: string, originais: string[][]): string[] {
  const p = palavras(pedaco);
  const inventado = p.find((x) => /\p{N}/u.test(x) && !originais.some((o) => o.includes(x)));
  if (inventado) return [`separacao: ${onde} traz o número ${inventado.slice(0, 20)} que não está no texto da pessoa`];
  const naoEsta = (porque: string) => [`separacao: ${onde} não está no texto da pessoa (${porque}); copie como ela escreveu`];
  if (p.length <= CURTO) return p.length && originais.some((o) => ` ${o.join(' ')} `.includes(` ${p.join(' ')} `)) ? [] : naoEsta('pedaço curto precisa ser idêntico');
  const igual = Math.max(...originais.map((o) => emComum(p, o))) / p.length;
  return igual >= MINIMO_IGUAL ? [] : naoEsta(`só ${Math.round(igual * 100)}% das palavras`);
}

// ── Forma ──

const ehTexto = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const ehObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** O que há de errado na separação. Lista vazia = pode gravar. */
export function errosDaSeparacao(s: unknown, q: Pendente): string[] {
  if (!q.texto_livre?.trim()) return ['separacao: questão sem texto_livre (cadastrada em partes) não leva separacao'];
  if (!ehObjeto(s)) return ['separacao mal formada'];
  const erros: string[] = [];
  if (s.formato !== 'multipla' && s.formato !== 'certo_errado') erros.push('separacao.formato deve ser multipla ou certo_errado');
  if (!ehTexto(s.enunciado)) erros.push('separacao.enunciado é obrigatório');
  if (!Array.isArray(s.alternativas) || !s.alternativas.every((a) => ehObjeto(a) && typeof a.letra === 'string' && typeof a.texto === 'string')) erros.push('separacao.alternativas deve ser uma lista de { letra, texto }');
  if (erros.length) return erros;

  const { formato, enunciado, alternativas } = s as unknown as SeparacaoMonitor;
  const letras = alternativas.map((a) => a.letra);
  if (formato === 'certo_errado') {
    if (JSON.stringify(alternativas.map((a) => [a.letra, a.texto])) !== JSON.stringify(CERTO_ERRADO.map((a) => [a.letra, a.texto])))
      erros.push('separacao: em certo_errado as alternativas são sempre duas: letra C com o texto Certo e letra E com o texto Errado');
  } else {
    if (letras.length === 1) erros.push('separacao: múltipla escolha tem pelo menos duas alternativas (nenhuma, se o texto não traz)');
    if (letras.length > LETRAS.length || letras.some((l, i) => l !== LETRAS[i])) erros.push('separacao: as letras vão em ordem, sem pular (A, B, C...), até E');
    if (alternativas.some((a) => !a.texto.trim())) erros.push('separacao: alternativa sem texto');
  }
  for (const campo of ['marcada', 'gabarito'] as const)
    if (s[campo] != null && !letras.includes(s[campo] as string)) erros.push(`separacao.${campo} deve ser uma das letras, ou null quando o texto não diz`);
  if (erros.length) return erros;

  // A palavra partida no fim da linha ("ajuiza-\nmento") vale inteira ou em pedaços.
  const originais = [palavras(q.texto_livre), palavras(q.texto_livre.replace(/-[ ]*\r?\n\s*/g, ''))];
  return [
    ...errosDoPedaco('o enunciado', enunciado, originais),
    ...(formato === 'multipla' ? alternativas.flatMap((a) => errosDoPedaco(`a alternativa ${a.letra}`, a.texto, originais)) : []),
  ];
}

/** A questão com as partes separadas. O que a pessoa informou nos botões vale mais que o que o Monitor leu no texto. */
export function comSeparacao<T extends Pendente>(q: T, s?: SeparacaoMonitor): T {
  if (!s) return q;
  return { ...q, formato: s.formato, enunciado: s.enunciado, alternativas: s.alternativas, marcada: q.marcada || s.marcada, gabarito: q.gabarito || s.gabarito || '' };
}

// ── Gravar ──

/** Só grava se a pessoa não mudou o texto enquanto o Monitor trabalhava (senão, a questão volta para a fila). */
export const mesmoTexto = (q: Pendente): string => (q.texto_livre == null ? '' : ` and texto_livre = ${lit(q.texto_livre)}`);

/**
 * O update que comenta a questão (`q` como veio no lote), com a separação e a resposta certa encontrada, se for o caso.
 * Só casa com a questão ainda pendente e com o mesmo texto. Nunca atribui `texto_livre`. Termina em `returning id`.
 */
export function sqlDoComentario({ q, user_id, comentario, separacao: s }: { q: Pendente; user_id: string; comentario: Record<string, unknown>; separacao?: SeparacaoMonitor }): string {
  // Quem diz que a resposta foi encontrada pelo Monitor é esta função, não o agente.
  const { gabarito_do_monitor: _, ...c } = comentario;
  const ro = c.resposta_oficial as { letra?: string; confere?: unknown } | undefined;
  const encontrou = semGabarito(comSeparacao(q, s)) && ro?.confere === true ? ro.letra : undefined;
  const mudancas = [
    ...(s
      ? [
          `formato = ${lit(s.formato)}`,
          `enunciado = ${lit(s.enunciado.trim())}`,
          `alternativas = ${lit(s.alternativas.map((a) => ({ letra: a.letra, texto: a.texto.trim() })))}::jsonb`,
          ...(s.marcada ? [`marcada = coalesce(marcada, ${lit(s.marcada)})`] : []),
          ...(s.gabarito ? [`gabarito = coalesce(nullif(gabarito, ''), ${lit(s.gabarito)})`] : []),
        ]
      : []),
    ...(encontrou ? [`gabarito = ${lit(encontrou)}`] : []),
    `comentario_monitor = ${lit(encontrou ? { ...c, gabarito_do_monitor: true } : c)}::jsonb`,
    `status = 'comentada'`,
    `comentada_em = now()`,
    `atualizada_em = now()`,
  ];
  // Encontrou a resposta que faltava: se a pessoa a informou enquanto isso, a questão volta para a fila para ser conferida.
  return `update public.questoes set ${mudancas.join(', ')}
       where id = ${lit(q.id)} and user_id = ${lit(user_id)} and status = 'pendente'${mesmoTexto(q)}${encontrou ? ` and gabarito = ''` : ''} returning id`;
}
