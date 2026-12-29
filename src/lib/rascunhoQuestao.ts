// O formulário de questão: o que a pessoa digita (rascunho) e a linha que vai para o banco. Lógica pura.
// Tudo o que ela vê na prévia e o que é gravado sai da mesma função, `interpretar`.
import { aguardaSeparacao, CERTO_ERRADO, type Alternativa, type DadosQuestao, type Formato, type Questao } from './questoes';
import { separarTexto, textoDaQuestao, tirarRespostas } from './textoLivre';
import type { Disciplina, Plano } from './types';

/** O que fica guardado no aparelho enquanto a pessoa escreve. */
export interface Rascunho {
  planoId: string;
  disciplinaId: string;
  assuntoId: string;
  materia: string;
  banca: string;
  prova: string;
  /** A pessoa mexeu em plano, matéria, banca ou prova: o cabeçalho do texto e a última questão não trocam mais nada. */
  mexeuNosDados: boolean;
  /** Vazio: o app descobre pelo texto. */
  formato: Formato | '';
  /** A questão inteira, como ela escreveu ou colou. */
  texto: string;
  /** Ela disse que a separação do app está errada. */
  deixarParaOMonitor: boolean;
  /** Vazio: não tocou nos botões (pode estar escrito no texto). SEM_RESPOSTA: tocou em "Não lembro" ou "Não sei". */
  marcada: string;
  gabarito: string;
  comentario: string;
  pergunta: string;
}

/** Ela disse que não sabe, mesmo que o texto diga uma letra. */
export const SEM_RESPOSTA = '-';

export const rascunhoVazio = (): Rascunho => ({
  planoId: '',
  disciplinaId: '',
  assuntoId: '',
  materia: '',
  banca: '',
  prova: '',
  mexeuNosDados: false,
  formato: '',
  texto: '',
  deixarParaOMonitor: false,
  marcada: '',
  gabarito: '',
  comentario: '',
  pergunta: '',
});

/** A questão gravada de volta ao formulário. O que o app leria do texto não vira escolha dela: senão, corrigir o texto não mudaria nada. */
export function rascunhoDe(q: Questao): Rascunho {
  const texto = textoDaQuestao(q);
  const r: Rascunho = {
    ...rascunhoVazio(),
    planoId: q.plano_id ?? '',
    disciplinaId: q.disciplina_id ?? '',
    assuntoId: q.assunto_id ?? '',
    materia: q.materia,
    banca: q.banca ?? '',
    prova: q.prova ?? '',
    mexeuNosDados: true,
    texto,
    // O app saberia separar e mesmo assim a questão espera: foi ela quem escolheu deixar.
    deixarParaOMonitor: aguardaSeparacao(q) && separarTexto(texto).segura,
    comentario: q.comentario,
    pergunta: q.pergunta ?? '',
  };
  if (q.formato === 'certo_errado' && interpretar(r).formato !== 'certo_errado') r.formato = 'certo_errado';
  const doTexto = interpretar(r);
  const escolha = (gravada: string, lida: string) => (gravada === lida ? '' : gravada || SEM_RESPOSTA);
  return { ...r, marcada: escolha(q.marcada ?? '', doTexto.marcada), gabarito: escolha(q.gabarito, doTexto.gabarito) };
}

/** Outra questão no campo: nada da anterior vale para ela. Com o campo ainda vazio, fica o que a pessoa já preencheu. */
export const trocarTexto = (r: Rascunho, texto: string): Rascunho => (r.texto.trim() ? { ...rascunhoVazio(), texto } : { ...r, texto });

/** O rascunho guardado no aparelho. O de antes de 29/12/2026 tinha enunciado e alternativas em campos separados: vira texto. */
export function lerRascunhoGuardado(j: unknown): Rascunho | null {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const o = j as Record<string, unknown>;
  const r = rascunhoVazio();
  for (const k of Object.keys(r) as (keyof Rascunho)[]) if (typeof o[k] === typeof r[k]) (r as unknown as Record<string, unknown>)[k] = o[k];
  if (r.formato !== 'multipla' && r.formato !== 'certo_errado') r.formato = '';
  if ('texto' in o || typeof o.enunciado !== 'string') return r;
  const alternativas: Alternativa[] = (Array.isArray(o.alternativas) ? o.alternativas : [])
    .map((t, i) => ({ letra: 'ABCDE'[i] ?? '', texto: typeof t === 'string' ? t.trim() : '' }))
    .filter((a) => a.letra && a.texto);
  const formato: Formato = r.formato || 'multipla';
  return {
    ...r,
    formato: formato === 'certo_errado' ? 'certo_errado' : '',
    texto: textoDaQuestao({ formato, enunciado: o.enunciado, alternativas }),
    mexeuNosDados: !!(r.planoId || r.materia || r.banca || r.prova),
  };
}

/** Vale guardar no aparelho? Só abrir o formulário (ou ele repetir os dados da última questão) não conta. */
export function valeGuardar(r: Rascunho, inicial: Rascunho | null): boolean {
  if (inicial) return JSON.stringify(r) !== JSON.stringify(inicial);
  return r.mexeuNosDados || [r.texto, r.comentario, r.pergunta].some((t) => !!t.trim());
}

/** Questão nova já vem com plano, matéria, banca e prova da última cadastrada. O assunto não: muda de questão para questão. */
export function herdarDaUltima(r: Rascunho, questoes: Questao[], planos: Plano[], disciplinas: Disciplina[]): Rascunho {
  if (r.mexeuNosDados || !questoes.length) return r;
  const u = questoes.reduce((a, b) => (b.criada_em > a.criada_em ? b : a));
  const planoVale = planos.some((p) => p.id === u.plano_id && !p.encerrado_em) && disciplinas.some((d) => d.id === u.disciplina_id && d.plano_id === u.plano_id);
  return {
    ...r,
    planoId: planoVale ? u.plano_id! : '',
    disciplinaId: planoVale ? u.disciplina_id! : '',
    assuntoId: '',
    materia: u.materia,
    banca: u.banca ?? '',
    prova: u.prova ?? '',
  };
}

/** O rascunho lido: o que a prévia mostra e o que será gravado. */
export interface Interpretacao {
  /** false: o Monitor separa. */
  separada: boolean;
  formato: Formato;
  enunciado: string;
  alternativas: Alternativa[];
  marcada: string;
  gabarito: string;
  planoId: string;
  disciplinaId: string;
  assuntoId: string;
  materia: string;
  banca: string;
  prova: string;
}

const chave = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

export function interpretar(r: Rascunho): Interpretacao {
  const lido = separarTexto(r.texto);
  const { planoId, disciplinaId, assuntoId, materia, banca, prova } = r;
  let dados = { planoId, disciplinaId, assuntoId, materia, banca, prova };
  if (!r.mexeuNosDados) {
    // Banca ou prova diferente no texto: é de outra prova, e a outra metade repetida não serve.
    const outra = (doTexto: string, repetida: string) => !!doTexto && chave(doTexto) !== chave(repetida);
    const outraProva = outra(lido.banca, banca) || outra(lido.prova, prova);
    dados.banca = lido.banca || (outraProva ? '' : banca);
    dados.prova = lido.prova || (outraProva ? '' : prova);
    if (outra(lido.materia, materia)) dados = { ...dados, planoId: '', disciplinaId: '', assuntoId: '', materia: lido.materia };
  }
  const separada = r.formato === 'certo_errado' || (lido.segura && !r.deixarParaOMonitor && (!r.formato || r.formato === lido.formato));
  const formato = r.formato === 'certo_errado' ? r.formato : separada ? lido.formato : 'multipla';
  // A letra do texto só vale no formato dela: "Certo" não é a alternativa C.
  const doTexto = (letra: string) => (formato === lido.formato || (formato === 'certo_errado' && 'CE'.includes(letra)) ? letra : '');
  const resposta = (tocada: string, letra: string) => (tocada === SEM_RESPOSTA ? '' : tocada || doTexto(letra));
  if (r.formato === 'certo_errado') {
    // Ela disse que é certo ou errado: "marquei errado" vale mesmo que o app, sozinho, ficasse na dúvida.
    const { texto, marcada, gabarito } = tirarRespostas(r.texto);
    const enunciado = lido.segura && lido.formato === 'certo_errado' ? lido.enunciado : texto.trim();
    const respostas = { marcada: resposta(r.marcada, marcada), gabarito: resposta(r.gabarito, gabarito || lido.gabarito) };
    return { separada: true, formato: 'certo_errado', enunciado, alternativas: CERTO_ERRADO, ...respostas, ...dados };
  }
  const respostas = { marcada: resposta(r.marcada, lido.marcada), gabarito: resposta(r.gabarito, lido.gabarito) };
  return separada
    ? { separada, formato, enunciado: lido.enunciado, alternativas: lido.alternativas, ...respostas, ...dados }
    : { separada, formato, enunciado: r.texto.trim(), alternativas: [], ...respostas, ...dados };
}

/** Mensagens (em português simples) do que falta para cadastrar. Lista vazia = pode salvar. */
export function validarRascunho(r: Rascunho): string[] {
  const i = interpretar(r);
  const erros: string[] = [];
  if (!i.materia.trim()) erros.push('Diga de que matéria é a questão.');
  if (!i.enunciado) erros.push('Escreva ou cole a questão.');
  if (i.separada) {
    const existe = (letra: string) => !letra || i.alternativas.some((a) => a.letra === letra);
    if (!existe(i.gabarito)) erros.push('A resposta certa precisa ser uma das alternativas.');
    if (!existe(i.marcada)) erros.push('A alternativa que você marcou precisa existir.');
  }
  return erros;
}

/** Monta a linha para gravar. Devolve null se o rascunho não é válido. */
export function montarQuestao(r: Rascunho): DadosQuestao | null {
  if (validarRascunho(r).length) return null;
  const i = interpretar(r);
  const vazioNulo = (s: string) => s.trim() || null;
  return {
    plano_id: vazioNulo(i.planoId),
    disciplina_id: vazioNulo(i.disciplinaId),
    assunto_id: vazioNulo(i.assuntoId),
    materia: i.materia.trim(),
    banca: vazioNulo(i.banca),
    prova: vazioNulo(i.prova),
    formato: i.formato,
    enunciado: i.enunciado,
    alternativas: i.alternativas,
    texto_livre: r.texto,
    marcada: vazioNulo(i.marcada),
    gabarito: i.gabarito,
    comentario: r.comentario.trim(),
    pergunta: r.pergunta.trim(),
  };
}
