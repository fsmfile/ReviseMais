// A questão escrita ou colada num campo só (docs/superpowers/specs/2026-12-29-cadastro-texto-livre-design.md). Lógica pura.
// O app só separa as partes quando tem certeza; na dúvida, devolve `segura: false` e o Monitor separa ao comentar.
import { lerColada } from './colarQuestao';
import { CERTO_ERRADO, LETRAS, type Alternativa, type Formato, type Questao } from './questoes';

export interface TextoLido {
  /** O app reconheceu as partes com segurança. */
  segura: boolean;
  formato: Formato;
  /** Só o enunciado, se separou; senão, o texto inteiro. */
  enunciado: string;
  /** Vazia quando não separou. */
  alternativas: Alternativa[];
  marcada: string;
  gabarito: string;
  materia: string;
  banca: string;
  prova: string;
}

// ── A linha de respostas: "marquei a, certa b", "Gabarito: C" ──

const VALOR = String.raw`\(?(certo|errado|[a-e])\)?(?![\p{L}\d])`;
const LIGA = String.raw`(?:(?:a|o|é|era|foi|de|que)\s+)*(?:(?:letra|alternativa|op[çc][ãa]o|item)\s+)?`;
const RX_MARQUEI = new RegExp(String.raw`^(?:eu\s+)?(?:marquei|respondi|assinalei|coloquei)\s*:?\s*${LIGA}${VALOR}`, 'iu');
const RX_CERTA = new RegExp(String.raw`^(?:a\s+|o\s+)?(?:(?:resposta|alternativa|letra)\s+)?(?:certa|correta|gabarito|gab|resposta)\s*[:.]?\s*${LIGA}${VALOR}`, 'iu');
const ENTRE = /^[\s,;.·|/-]*(?:(?:e|mas|e a|mas a)\s+(?=\p{L}))?/iu;

/** Lê uma linha que SÓ tem respostas. Sobrou qualquer outra coisa: null (é texto da questão). */
function linhaDeRespostas(linha: string): { marcada: string; gabarito: string } | null {
  let resto = linha.trim();
  let marcada = '';
  let gabarito = '';
  while (resto) {
    const marquei = marcada ? null : RX_MARQUEI.exec(resto);
    const certa = marquei || gabarito ? null : RX_CERTA.exec(resto);
    const achou = marquei ?? certa;
    if (!achou) return null;
    if (marquei) marcada = marquei[1];
    else gabarito = achou[1];
    resto = resto.slice(achou[0].length).replace(ENTRE, '');
  }
  return marcada || gabarito ? { marcada, gabarito } : null;
}

const porExtenso = (v: string) => v.length > 1;
/** Certo e Errado viram C e E, como o banco guarda. */
const letraDe = (v: string) => v.charAt(0).toUpperCase();

/** Tira do fim do texto as linhas em que a pessoa conta o que marcou e qual era a certa. */
export function tirarRespostas(texto: string): { texto: string; marcada: string; gabarito: string; certoErrado: boolean } {
  const linhas = texto.replace(/\r\n?/g, '\n').trimEnd().split('\n');
  let marcada = '';
  let gabarito = '';
  while (linhas.length) {
    const ultima = linhas[linhas.length - 1];
    if (ultima.trim()) {
      const r = linhaDeRespostas(ultima);
      if (!r || (r.marcada && marcada) || (r.gabarito && gabarito)) break;
      marcada ||= r.marcada;
      gabarito ||= r.gabarito;
    }
    linhas.pop();
  }
  if (!marcada && !gabarito) return { texto, marcada: '', gabarito: '', certoErrado: false };
  return { texto: linhas.join('\n'), marcada: letraDe(marcada), gabarito: letraDe(gabarito), certoErrado: porExtenso(marcada) || porExtenso(gabarito) };
}

// ── Separar ──

/** Começo de linha com cara de letra de alternativa que a foto leu errado: "≈. ", "() ", "8) ", "£ ". */
const PARECE_LETRA = /^[ ]*(?:\(?[^\s]{1,2}[.)\]]|\([^\s]?\)?|[^\p{L}\d\s"“'‘(\-–—]{1,2})[ ]+\S/u;
const MINIMO_SEGURO = 4;

export function separarTexto(texto: string): TextoLido {
  const respostas = tirarRespostas(texto);
  const { rascunho: p, avisos, trechos } = lerColada(respostas.texto);
  const enunciado = p.enunciado?.trim() ?? '';
  const alts = p.formato === 'multipla' ? (p.alternativas ?? []).map((t, i) => ({ letra: LETRAS[i] as string, texto: t.trim() })).slice(0, trechos.length) : [];
  const dados = { materia: p.materia ?? '', banca: p.banca ?? '', prova: p.prova ?? '' };

  // Banca Cebraspe sozinha não basta: linhas que parecem alternativas são múltipla escolha com a letra mal lida.
  const certoErrado = respostas.certoErrado || (p.formato === 'certo_errado' && !enunciado.split('\n').some((l) => PARECE_LETRA.test(l)));
  if (enunciado && !alts.length && certoErrado)
    return { segura: true, formato: 'certo_errado', enunciado, alternativas: CERTO_ERRADO, marcada: respostas.marcada, gabarito: respostas.gabarito || (p.gabarito ?? ''), ...dados };

  const letraMalLida = trechos.some((t) => t.split('\n').slice(1).some((l) => PARECE_LETRA.test(l)));
  const segura = !!enunciado && alts.length >= MINIMO_SEGURO && alts.every((a) => a.texto) && !avisos.length && !letraMalLida && !respostas.certoErrado;
  if (segura) return { segura, formato: 'multipla', enunciado, alternativas: alts, marcada: respostas.marcada, gabarito: respostas.gabarito || (p.gabarito ?? ''), ...dados };
  return { segura: false, formato: 'multipla', enunciado: texto.trim(), alternativas: [], ...(respostas.certoErrado ? { marcada: '', gabarito: '' } : { marcada: respostas.marcada, gabarito: respostas.gabarito }), ...dados };
}

/** A questão de volta a um texto só: o que a pessoa escreveu ou, nas de antes, as partes em linhas. */
export function textoDaQuestao(q: Pick<Questao, 'formato' | 'enunciado' | 'alternativas' | 'texto_livre'>): string {
  if (q.texto_livre) return q.texto_livre;
  if (q.formato === 'certo_errado' || !q.alternativas.length) return q.enunciado;
  return `${q.enunciado}\n\n${q.alternativas.map((a) => `${a.letra.toLowerCase()}) ${a.texto}`).join('\n')}`.trim();
}

// ── Botão "+ Alternativa" ──

/** Põe "a) ", "b) "... numa linha nova depois da linha do cursor. null: já chegou na e). */
export function porAlternativa(texto: string, cursor: number): { texto: string; cursor: number } | null {
  const quebra = texto.indexOf('\n', cursor);
  const fim = quebra < 0 ? texto.length : quebra;
  const antes = texto.slice(0, fim);
  const ultima = [...antes.matchAll(/^[ ]*\(?([a-e])[ ]?[).:]/gim)].pop()?.[1].toUpperCase();
  const proxima = LETRAS[ultima ? LETRAS.indexOf(ultima as (typeof LETRAS)[number]) + 1 : 0];
  if (!proxima) return null;
  const novo = `${antes}${!antes || antes.endsWith('\n') ? '' : '\n'}${proxima.toLowerCase()}) `;
  return { texto: novo + texto.slice(fim), cursor: novo.length };
}
