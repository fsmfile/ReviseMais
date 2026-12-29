// A separação que o Monitor faz da questão escrita num campo só (texto_livre): conferência contra o que a pessoa escreveu e o
// SQL que grava tudo junto. Desenho: docs/superpowers/specs/2026-12-29-cadastro-texto-livre-design.md. Puro, testado sem banco.
// Regra: o Monitor só SEPARA. Corrige letra lida errado pela foto; não reescreve, não completa e nunca mexe em número (fidelidade.ts).
import { aguardaSeparacao, CERTO_ERRADO, LETRAS } from '../../src/lib/questoes.ts';
import { lit } from './api.ts';
import type { Pendente, SeparacaoMonitor } from './esquema.ts';
import { errosDeFidelidade } from './fidelidade.ts';

/** O app não reconheceu as partes: o item do Monitor precisa trazer `separacao`. */
export const precisaSeparar = (q: Pendente): boolean => aguardaSeparacao(q);

/** A pessoa não informou a resposta certa. (Ausente é outra coisa: o lote não disse.) */
export const semGabarito = (q: Pendente): boolean => q.gabarito === '';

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
  if (s.fora != null && !(Array.isArray(s.fora) && s.fora.every((f) => typeof f === 'string'))) erros.push('separacao.fora deve ser uma lista de textos');
  if (erros.length) return erros;

  const { formato, enunciado, alternativas, fora } = s as unknown as SeparacaoMonitor;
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

  const pedacos = [{ onde: 'o enunciado', texto: enunciado }, ...(formato === 'multipla' ? alternativas.map((a) => ({ onde: `a alternativa ${a.letra}`, texto: a.texto })) : [])];
  return errosDeFidelidade(pedacos, fora ?? [], q.texto_livre);
}

/** A questão com as partes separadas. O que a pessoa informou nos botões vale mais que o que o Monitor leu no texto. */
export function comSeparacao<T extends Pendente>(q: T, s?: SeparacaoMonitor): T {
  if (!s) return q;
  return { ...q, formato: s.formato, enunciado: s.enunciado, alternativas: s.alternativas, marcada: q.marcada || s.marcada, gabarito: q.gabarito || s.gabarito || '' };
}

// ── Gravar ──

/**
 * Só grava se a pessoa não editou NADA desde que o lote saiu: nem o texto, nem as respostas, o que estudou, a pergunta ou o
 * "Deixe para o Monitor" (senão, a questão volta para a fila). Lote antigo, sem a hora: ao menos o mesmo texto.
 */
export const semEdicao = (q: Pendente): string =>
  (q.atualizada_em ? ` and atualizada_em = ${lit(q.atualizada_em)}` : '') + (q.texto_livre == null ? '' : ` and texto_livre = ${lit(q.texto_livre)}`);

interface AComentar {
  q: Pendente;
  comentario: Record<string, unknown>;
  separacao?: SeparacaoMonitor;
}

/** O que vai para `comentario_monitor`, e a resposta certa que o Monitor encontrou quando a pessoa não informou. */
export function comentarioAGravar({ q, comentario, separacao: s }: AComentar): { comentario: Record<string, unknown>; encontrou?: string } {
  // Quem diz que a resposta foi encontrada pelo Monitor é esta função, não o agente.
  const { gabarito_do_monitor: _, ...c } = comentario;
  const ro = c.resposta_oficial as { letra?: string; confere?: unknown } | undefined;
  const encontrou = semGabarito(comSeparacao(q, s)) && ro?.confere === true ? ro.letra : undefined;
  return { comentario: encontrou ? { ...c, gabarito_do_monitor: true } : c, encontrou };
}

/**
 * O update que comenta a questão (`q` como veio no lote), com a separação e a resposta certa encontrada, se for o caso.
 * Só casa com a questão ainda pendente e sem edição desde o lote. Nunca atribui `texto_livre`. Termina em `returning id`.
 */
export function sqlDoComentario({ q, user_id, comentario, separacao: s }: AComentar & { user_id: string }): string {
  const { comentario: gravado, encontrou } = comentarioAGravar({ q, comentario, separacao: s });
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
    `comentario_monitor = ${lit(gravado)}::jsonb`,
    `status = 'comentada'`,
    `comentada_em = now()`,
    `atualizada_em = now()`,
  ];
  // Encontrou a resposta que faltava: se a pessoa a informou enquanto isso, a questão volta para a fila para ser conferida.
  return `update public.questoes set ${mudancas.join(', ')}
       where id = ${lit(q.id)} and user_id = ${lit(user_id)} and status = 'pendente'${semEdicao(q)}${encontrou ? ` and gabarito = ''` : ''} returning id`;
}
