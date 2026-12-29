// O Monitor só SEPARA a questão escrita num campo só: aqui se confere, palavra por palavra, que as partes são o texto da pessoa,
// na ordem dela, sem resumir, sem inverter o sentido e sem deixar nada de fora. Puro, testado em separacao.test.ts.
// As mensagens não copiam o texto da pessoa: elas voltam para o Claude na linha de comando do agendado.ps1, onde um texto
// malicioso (ou uma aspa) viraria instrução ou opção do programa.
import { LETRAS } from '../../src/lib/questoes.ts';
import { lerColada } from '../../src/lib/colarQuestao.ts';
import { linhaDeRespostas, tirarRespostas } from '../../src/lib/textoLivre.ts';

/** Uma parte da separação: `onde` diz qual ("o enunciado", "a alternativa B"). */
export interface Pedaco {
  onde: string;
  texto: string;
}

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

const temNumero = (p: string): boolean => /\p{N}/u.test(p);
const contem = (tudo: string[], parte: string[]): boolean => ` ${tudo.join(' ')} `.includes(` ${parte.join(' ')} `);

// ── Cada pedaço está no texto? ──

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

/** Na mensagem, o número é uma palavra só, sem espaço nem aspa. */
function errosDoPedaco({ onde, texto }: Pedaco, originais: string[][]): string[] {
  const p = palavras(texto);
  const inventado = p.find((x) => temNumero(x) && !originais.some((o) => o.includes(x)));
  if (inventado) return [`separacao: ${onde} traz o número ${inventado.slice(0, 20)} que não está no texto da pessoa`];
  const naoEsta = (porque: string) => [`separacao: ${onde} não está no texto da pessoa (${porque}); copie como ela escreveu`];
  if (p.length <= CURTO) return p.length && originais.some((o) => contem(o, p)) ? [] : naoEsta('pedaço curto precisa ser idêntico');
  const igual = Math.max(...originais.map((o) => emComum(p, o))) / p.length;
  return igual >= MINIMO_IGUAL ? [] : naoEsta(`só ${Math.round(igual * 100)}% das palavras`);
}

// ── Todos juntos são o texto inteiro, na ordem? ──

/** Palavras que, sozinhas, invertem a questão. Só casam com elas mesmas (ou com uma lida errado: "n4o", "incorrcta"). */
const INVERTE = new Set('nao nunca jamais nem sem exceto salvo correta corretas correto corretos incorreta incorretas incorreto incorretos'.split(' '));

/** "constitucional" e "inconstitucional": parecidas na escrita, contrárias no sentido. */
function contrarias(a: string, b: string): boolean {
  const [curta, longa] = a.length < b.length ? [a, b] : [b, a];
  return curta.length >= 4 && longa.endsWith(curta) && /^(?:in|im|ir|i|des|anti|nao)$/.test(longa.slice(0, -curta.length));
}

/** Letras trocadas, a mais ou a menos, até `limite` (acima disso, devolve mais que o limite). */
function letrasDiferentes(a: string, b: string, limite: number): number {
  if (Math.abs(a.length - b.length) > limite) return limite + 1;
  let linha = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova.push(Math.min(linha[j] + 1, nova[j - 1] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    linha = nova;
  }
  return linha[b.length];
}

/** `lida` no texto da pessoa e `corrigida` na separação podem ser a mesma palavra, com letra lida errado? */
function mesmaMalLida(lida: string, corrigida: string): boolean {
  if (temNumero(corrigida) || !/\p{L}/u.test(lida) || (INVERTE.has(lida) && INVERTE.has(corrigida)) || contrarias(lida, corrigida)) return false;
  const limite = Math.min(lida.length, corrigida.length) <= 3 ? 1 : 2;
  return letrasDiferentes(lida, corrigida, limite) <= limite;
}

interface PalavraDoTexto {
  p: string;
  /** Linha do texto da pessoa, contada do 1. */
  linha: number;
  /** Pode ficar de fora sem aviso: letra de alternativa, cabeçalho do site, linha de respostas, o que o agente pôs em `fora`. */
  livre: boolean;
}

/** Começo de linha que é letra ou número de alternativa, mesmo mal lido: "a) ", "8) ", "D. ", "£ ". */
const ROTULO = /^\s*(?:[^\s]{1,3}[)\]}]|\(?[^\s]{1,3}[.:](?=\s|\p{L})|\p{L}\s*[-–—]\s|[^\p{L}\d\s]{1,2}\s)/u;

function palavrasDoTexto(texto: string, fora: string[]): PalavraDoTexto[] {
  // O que sobra depois de tirar cabeçalho, botões do site e respostas: é isto que precisa estar na separação.
  const { rascunho, trechos } = lerColada(tirarRespostas(texto).texto);
  const daQuestao = palavras([rascunho.enunciado ?? '', ...trechos.map((t, i) => `${LETRAS[i]} ${t}`)].join('\n'));
  const lista = texto.split(/\r?\n/).flatMap((l, n) => {
    const todas = palavras(l);
    const doRotulo = palavras(ROTULO.exec(l)?.[0] ?? '').length;
    const dispensada = !contem(daQuestao, todas) || !!linhaDeRespostas(l);
    return todas.map((p, i): PalavraDoTexto => ({ p, linha: n + 1, livre: dispensada || i < doRotulo || /^\p{L}$/u.test(p) }));
  });
  // O trecho que o agente disse que não é da questão sai antes de comparar (se aparece mais de uma vez, o último).
  for (const f of fora.map(palavras).filter((x) => x.length)) {
    for (let i = lista.length - f.length; i >= 0; i--)
      if (f.every((p, k) => lista[i + k].p === p)) {
        lista.splice(i, f.length);
        break;
      }
  }
  return lista;
}

type Destino = 'igual' | 'parecida' | 'sozinha';

/** Casa as duas sequências, na ordem, com o mínimo de palavras sobrando dos dois lados. */
function alinhar(texto: string[], separado: string[]): { texto: Destino[]; separado: Destino[] } {
  const n = texto.length;
  const m = separado.length;
  const vistas = new Map<string, boolean>();
  const parecida = (a: string, b: string): boolean => {
    const chave = `${a} ${b}`;
    let r = vistas.get(chave);
    if (r === undefined) vistas.set(chave, (r = mesmaMalLida(a, b)));
    return r;
  };
  const w = m + 1;
  const custo = new Uint16Array((n + 1) * w);
  for (let j = 1; j <= m; j++) custo[j] = j;
  for (let i = 1; i <= n; i++) {
    custo[i * w] = i;
    for (let j = 1; j <= m; j++) {
      const diagonal = custo[(i - 1) * w + j - 1];
      const sobra = Math.min(custo[(i - 1) * w + j], custo[i * w + j - 1]) + 1;
      if (texto[i - 1] === separado[j - 1]) custo[i * w + j] = diagonal;
      else custo[i * w + j] = diagonal + 1 < sobra && parecida(texto[i - 1], separado[j - 1]) ? diagonal + 1 : sobra;
    }
  }
  const r = { texto: new Array<Destino>(n).fill('sozinha'), separado: new Array<Destino>(m).fill('sozinha') };
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const aqui = custo[i * w + j];
    const diagonal = custo[(i - 1) * w + j - 1];
    const igual = texto[i - 1] === separado[j - 1];
    if (igual ? aqui === diagonal : aqui === diagonal + 1 && parecida(texto[i - 1], separado[j - 1])) {
      r.texto[i - 1] = r.separado[j - 1] = igual ? 'igual' : 'parecida';
      i--;
      j--;
    } else if (aqui === custo[(i - 1) * w + j] + 1) i--;
    else j--;
  }
  return r;
}

function errosDoConjunto(pedacos: Pedaco[], fora: string[], original: string): string[] {
  const texto = palavrasDoTexto(original, fora);
  const separado = pedacos.flatMap((x, k) => palavras(x.texto).map((p) => ({ p, k })));
  const r = alinhar(texto.map((x) => x.p), separado.map((x) => x.p));

  // Palavra que muda o sentido: a mais na separação, a menos nela, ou trocada pela contrária.
  const sobrando = separado.filter((_, j) => r.separado[j] === 'sozinha');
  const faltando = texto.filter((x, i) => r.texto[i] === 'sozinha' && !x.livre);
  const inverteu = [...sobrando, ...faltando].some((x) => INVERTE.has(x.p)) || sobrando.some((s) => faltando.some((f) => contrarias(s.p, f.p)));

  // Cada pedaço, no lugar dele: trocar a A com a C deixa uma das duas sem par.
  for (const [k, { onde }] of pedacos.entries()) {
    const destinos = r.separado.filter((_, j) => separado[j].k === k);
    const certas = destinos.filter((d) => d === 'igual' || (d === 'parecida' && destinos.length > CURTO)).length;
    if (certas < destinos.length * (destinos.length <= CURTO ? 1 : MINIMO_IGUAL))
      return [`separacao: ${onde} está repetida ou fora da ordem do texto da pessoa; copie cada parte uma vez, na ordem em que ela escreveu`];
  }

  // O que ficou de fora: um número, uma linha inteira, três palavras seguidas ou mais de 10% do texto.
  const porLinha = new Map<number, { total: number; fora: number }>();
  let seguidas = 0;
  let falta: number | null = null;
  let total = 0;
  texto.forEach((x, i) => {
    const saiu = r.texto[i] === 'sozinha';
    if (x.livre) return;
    total++;
    const l = porLinha.get(x.linha) ?? { total: 0, fora: 0 };
    porLinha.set(x.linha, { total: l.total + 1, fora: l.fora + (saiu ? 1 : 0) });
    seguidas = saiu ? seguidas + 1 : 0;
    if (saiu && (seguidas >= 3 || /^\p{N}+$/u.test(x.p))) falta ??= x.linha;
  });
  for (const [linha, l] of porLinha) if (l.fora === l.total) falta ??= linha;
  if (falta === null && faltando.length > Math.max(2, total * 0.1)) falta = faltando[0].linha;
  if (falta !== null) return [`separacao: ficou de fora um trecho do texto da pessoa (linha ${falta}); ponha onde ele é ou, se não faz parte da questão, copie em separacao.fora`];
  if (inverteu) return ['separacao: uma palavra que muda o sentido (não, exceto, correta, incorreta...) entrou, saiu ou trocou; copie como ela escreveu'];
  return [];
}

/** O que a separação mudou no texto da pessoa. `fora`: os trechos que o agente disse que não são da questão. Vazia = fiel. */
export function errosDeFidelidade(pedacos: Pedaco[], fora: string[], textoDaPessoa: string): string[] {
  // A palavra partida no fim da linha ("ajuiza-\nmento") vale inteira ou em pedaços.
  const versoes = [textoDaPessoa, textoDaPessoa.replace(/-[ ]*\r?\n\s*/g, '')];
  const originais = versoes.map(palavras);
  const erros = pedacos.flatMap((p) => errosDoPedaco(p, originais));
  if (erros.length) return erros;
  const conjunto = versoes.map((v) => errosDoConjunto(pedacos, fora, v));
  return conjunto.find((e) => !e.length) ?? conjunto[0];
}
