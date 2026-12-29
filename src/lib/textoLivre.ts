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
// Preguiçoso: "marquei a e a certa é b" é a letra A. Só pula o "a" como artigo se o que vem depois não fecha a resposta (SEGUE).
const LIGA = String.raw`(?:(?:a|o|é|era|foi|de|que)\s+)*?(?:(?:letra|alternativa|op[çc][ãa]o|item)\s+)?`;
const MARQUEI = String.raw`(?:(?:eu\s+)?(?:marquei|respondi|assinalei|coloquei)|(?:a\s+)?(?:minha|sua)\s+resposta)(?!\p{L})`;
const CERTA = String.raw`(?:a\s+|o\s+)?(?:(?:resposta|alternativa|letra)\s+)?(?:certa|correta|gabarito|gab|resposta)(?!\p{L})`;
// Depois da letra vem o fim, pontuação, "e/mas" com a outra resposta, ou a outra resposta direto. Direto depois de um "a", só se
// esse "a" não puder ser artigo: "marquei a certa: b" não diz que ela marcou A.
const DIRETO = String.raw`(?:(?:eu\s+)?(?:marquei|respondi|assinalei|coloquei)|(?:o\s+)?gab(?:arito)?|a\s+(?:certa|correta|resposta))(?!\p{L})`;
const SEGUE = String.raw`(?=\s*(?:$|[,;.·|/-])|\s+(?:e|mas)\s+(?:${MARQUEI}|${CERTA})|\s+${DIRETO}|(?<![^\p{L}]a\)?)\s+${CERTA})`;
const RX_MARQUEI = new RegExp(String.raw`^${MARQUEI}\s*:?\s*${LIGA}${VALOR}${SEGUE}`, 'iu');
const RX_CERTA = new RegExp(String.raw`^${CERTA}\s*[:.]?\s*${LIGA}${VALOR}${SEGUE}`, 'iu');
const ENTRE = /^[\s,;.·|/-]*(?:(?:e|mas|e a|mas a)\s+(?=\p{L}))?/iu;

/** Lê uma linha que SÓ tem respostas. Sobrou qualquer outra coisa: null (é texto da questão). */
export function linhaDeRespostas(linha: string): { marcada: string; gabarito: string } | null {
  // "a E marquei": com maiúscula, o "a" é artigo e o "E" é a letra. Tudo minúsculo, "a e marquei" é a letra A.
  let resto = linha.trim().replace(/(?<!\p{L})a\s+(?=E(?!\p{L}))/gu, '');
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

/**
 * Tira do fim do texto as linhas em que a pessoa conta o que marcou e qual era a certa.
 * `certoErrado`: a certa está por extenso ("gabarito errado") ou só o que ela marcou ("marquei errado", que também se diz de quem errou).
 */
export function tirarRespostas(texto: string): { texto: string; marcada: string; gabarito: string; certoErrado: false | 'marcada' | 'certa' } {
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
  return { texto: linhas.join('\n'), marcada: letraDe(marcada), gabarito: letraDe(gabarito), certoErrado: porExtenso(gabarito) ? 'certa' : porExtenso(marcada) && 'marcada' };
}

// ── Separar ──

/** Começo de linha com cara de letra de alternativa que a foto leu errado: "≈. ", "() ", "8) ", "£ ". */
const PARECE_LETRA = /^[ ]*(?:\(?[^\s]{1,2}[.)\]]|\([^\s]?\)?|[^\p{L}\d\s"“'‘(\-–—]{1,2})[ ]+\S/u;
/** A letra "E" sem o ponto ou mal lida: "E 240 dias", "EJ 240", "e} 240", "£)240". */
const PARECE_E = /^\(?(?:[Ee€£&]\s|E\p{Lu}\s|[Ee€£][^\p{L}\d\s]{1,2}\s*\S)/u;
const MINIMO_SEGURO = 4;

const linhasDe = (t: string): string[] => t.split('\n').map((l) => l.trim()).filter(Boolean);
/** A linha parou bem antes da margem: quem quebrou foi a pessoa, não a tela de onde o texto veio. */
const curta = (l: string, margem: number): boolean => l.length < margem * 0.6;
const margemDe = (linhas: string[]): number => Math.max(0, ...linhas.map((l) => l.length));

/** Sobrou texto depois da última alternativa (a "E" mal lida, um recado, outra questão), e não a continuação dela? */
function sobrouNaUltima(trechos: string[]): boolean {
  const ultima = linhasDe(trechos[trechos.length - 1]);
  if (ultima.length < 2) return false;
  const outras = trechos.slice(0, -1);
  if (outras.every((t) => linhasDe(t).length < 2)) return true;
  const pulaLinha = (t: string) => /\n[ ]*\n[ ]*\S/.test(t);
  if (pulaLinha(trechos[trechos.length - 1]) && !outras.some(pulaLinha)) return true;
  const margem = margemDe(trechos.flatMap(linhasDe));
  return ultima.slice(0, -1).some((l) => curta(l, margem)) || (trechos.length < LETRAS.length && ultima.slice(1).some((l) => PARECE_E.test(l)));
}

/** Parece pergunta com opções sem letra, e não um item de certo ou errado? */
function pareceEscolha(enunciado: string): boolean {
  if (/(?:assinale|marque|indique|aponte)\s+(?:a|o|as|os)\s|(?:alternativa|op[çc][ãa]o)\s+(?:in)?correta/i.test(enunciado)) return true;
  if (/julgue/i.test(enunciado)) return false;
  const linhas = linhasDe(enunciado);
  const margem = margemDe(linhas);
  return /\?$/.test(enunciado) || linhas.slice(0, -1).filter((l) => /[.;:!?]$/.test(l) || curta(l, margem)).length >= 2;
}

export function separarTexto(texto: string): TextoLido {
  const respostas = tirarRespostas(texto);
  const { rascunho: p, avisos, trechos, opcoesCertoErrado } = lerColada(respostas.texto);
  const enunciado = p.enunciado?.trim() ?? '';
  const alts = p.formato === 'multipla' ? (p.alternativas ?? []).map((t, i) => ({ letra: LETRAS[i] as string, texto: t.trim() })).slice(0, trechos.length) : [];
  const dados = { materia: p.materia ?? '', banca: p.banca ?? '', prova: p.prova ?? '' };

  // Certo ou errado com certeza: as duas opções do site, ou a certa por extenso. "marquei errado" e a banca Cebraspe sozinhos não
  // bastam: pode ser uma múltipla escolha sem as letras, ou com a letra mal lida.
  const talvez = respostas.certoErrado === 'marcada' || p.formato === 'certo_errado';
  const certoErrado =
    respostas.certoErrado === 'certa' ||
    (talvez && opcoesCertoErrado) ||
    (talvez && !pareceEscolha(enunciado) && !enunciado.split('\n').some((l) => PARECE_LETRA.test(l)));
  if (enunciado && !alts.length && certoErrado && 'CE'.includes(respostas.marcada) && 'CE'.includes(respostas.gabarito))
    return { segura: true, formato: 'certo_errado', enunciado, alternativas: CERTO_ERRADO, marcada: respostas.marcada, gabarito: respostas.gabarito || (p.gabarito ?? ''), ...dados };

  const letraMalLida = trechos.some((t) => t.split('\n').slice(1).some((l) => PARECE_LETRA.test(l)));
  const segura =
    !!enunciado && alts.length >= MINIMO_SEGURO && alts.every((a) => a.texto) && !avisos.length && !letraMalLida && !respostas.certoErrado &&
    !sobrouNaUltima(trechos) &&
    // Alternativas também no enunciado: são duas questões coladas juntas.
    lerColada(enunciado).trechos.length < 2;
  if (segura) return { segura, formato: 'multipla', enunciado, alternativas: alts, marcada: respostas.marcada, gabarito: respostas.gabarito || (p.gabarito ?? ''), ...dados };
  // "Certo" e "Errado" não são letra de alternativa: quem separa é que diz o que ela marcou.
  const letra = (v: string) => (respostas.certoErrado ? '' : v);
  return { segura: false, formato: 'multipla', enunciado: texto.trim(), alternativas: [], marcada: letra(respostas.marcada), gabarito: letra(respostas.gabarito), ...dados };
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
