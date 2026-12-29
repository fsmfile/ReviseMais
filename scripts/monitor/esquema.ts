// Esquema do que os agentes do Monitor devolvem, e a validação que o `aplicar.ts` faz antes de gravar.
// Documentado em docs/MONITOR.md. Sem dependência de rede: é testado em esquema.test.ts.
//
// Arquivo de saída de um lote (monitor/comentarios/AAAA-MM-DD-lote-N.json):
// {
//   "lote": "2026-11-17-lote-1",
//   "itens": [
//     {
//       "questao_id": "uuid",
//       "user_id": "uuid",                      // o mesmo do arquivo do lote
//       "separacao": {                          // OBRIGATÓRIA quando a questão tem texto_livre e alternativas vazia; opcional (corrige a do
//                                               // app) quando tem texto_livre e alternativas; proibida sem texto_livre
//         "formato": "multipla" | "certo_errado",
//         "enunciado": "como a pessoa escreveu",
//         "alternativas": [ { "letra": "A", "texto": "como a pessoa escreveu" } ],   // vazia se o texto não traz (aí confere: "duvida")
//         "marcada": "A" | null,                // só se o TEXTO diz o que ela marcou
//         "gabarito": "B" | null,               // só se o TEXTO diz qual é a certa (a que você encontrar vai em resposta_oficial)
//         "fora": ["trecho copiado"]            // opcional: o que está no texto e não é da questão (não é gravado)
//       },
//       "comentario": {                         // vai inteiro para questoes.comentario_monitor
//         "versao": 1,
//         "resposta_oficial": { "letra": "C", "confere": true | false | "duvida", "observacao": "opcional" },
//         "alternativas": [ { "letra": "A", "correta": false, "explicacao": "..." } ],
//         "sobre_o_que_voce_escreveu": { "acertou": ["..."], "ajustar": ["..."], "faltou": ["..."] },
//         "complemento": ["..."],
//         "parecidas": [ { "questao_id": "uuid de OUTRA questão da mesma pessoa", "motivo": "..." } ],
//         "fontes": [ { "referencia": "Lei 12.016/09, art. 23", "url": "https://..." } ],   // pelo menos uma
//         "duvida": "opcional: o que não foi possível confirmar",
//         "resposta_pergunta": {                // OBRIGATÓRIO quando a pessoa fez uma pergunta (campo `pergunta` da questão)
//           "relacionada": true | false,        // a pergunta tem a ver com o que a questão cobrava?
//           "por_que": "obrigatório se relacionada=false: o que a questão de fato cobrava e por que não trata disso",
//           "resposta": "resposta útil, sempre, mesmo fora do assunto",
//           "fontes": [ { "referencia": "CP, art. 140", "url": "https://..." } ]       // pelo menos uma
//         }
//       },
//       "aprendizados_existentes": ["id de aprendizado que já existe e se liga a esta questão"],
//       "aprendizados_novos": [ { "texto": "ideia curta e exata", "fonte": "CF, art. 5º, LXIX", "assunto_id": "opcional" } ],
//       "fora_do_estudo": {                     // só quando a questão ou a pergunta NÃO é estudo (passo 0 do agente)
//         "alvo": "questao" | "pergunta",       // questao: SEM comentario (nada é pesquisado); pergunta: comentário normal, SEM resposta_pergunta
//         "tipo": "sobre_o_monitor" | "fora_do_estudo" | "tentativa_de_manipular",
//         "motivo": "uma frase para o dono conferir (a pessoa não vê)"
//       }
//     },
//     {                                         // modo SÓ A PERGUNTA (questão do lote com "liberada": "pergunta"): só estes três campos
//       "questao_id": "uuid",
//       "user_id": "uuid",
//       "resposta_pergunta": { ... }            // as mesmas regras da resposta_pergunta acima
//     }
//   ]
// }
//
// Fidelidade da separacao (fidelidade.ts): o item é recusado se um pedaço não é o que a pessoa escreveu, traz número novo, está fora
// de ordem, inverte o sentido ou se um trecho do texto ficou sem lugar (nem nas partes, nem em `fora`).
//
// Liberadas pelo dono (revisão de negada, migração 0012; revisoes.ts): a questão do lote leva "liberada".
//   "questao": a questão já foi conferida por uma pessoa; não aceita fora_do_estudo alvo "questao" (a pergunta ainda pode ser negada).
//   "pergunta": a questão já está comentada e só a pergunta foi liberada; "comentario_existente" é o comentário gravado (contexto).

import { comSeparacao, errosDaSeparacao, precisaSeparar, semGabarito } from './separacao.ts';

export interface Pendente {
  id: string;
  enunciado?: string;
  /** Dúvida da pessoa (vazia = não perguntou). */
  pergunta?: string;
  materia: string;
  formato: 'multipla' | 'certo_errado';
  alternativas: { letra: string; texto: string }[];
  /** A questão como a pessoa escreveu, inteira (0013). Nula nas cadastradas em partes. */
  texto_livre?: string | null;
  marcada?: string | null;
  /** '' = a pessoa não informou a resposta certa. */
  gabarito?: string;
  /** Quando a pessoa mexeu pela última vez, como estava ao exportar: se mudou, o `aplicar` não grava. */
  atualizada_em?: string;
  /** O dono liberou depois de negada: a questão (`questao`) ou só a pergunta (`pergunta`). Ausente ou null: como sempre. */
  liberada?: 'questao' | 'pergunta' | null;
  /** Só no modo só a pergunta: o comentário que já está gravado na questão, como contexto para o agente. */
  comentario_existente?: Record<string, unknown>;
}

export type AlvoFora = 'questao' | 'pergunta';
export type TipoFora = 'sobre_o_monitor' | 'fora_do_estudo' | 'tentativa_de_manipular';
export const TIPOS_FORA: TipoFora[] = ['sobre_o_monitor', 'fora_do_estudo', 'tentativa_de_manipular'];
export interface ForaDoEstudo {
  alvo: AlvoFora;
  tipo: TipoFora;
  motivo: string;
}

/** As partes que o Monitor leu no texto_livre. */
export interface SeparacaoMonitor {
  formato: 'multipla' | 'certo_errado';
  enunciado: string;
  alternativas: { letra: string; texto: string }[];
  marcada: string | null;
  gabarito: string | null;
  /** O que está no texto e não é da questão (recado, página, o que ela marcou), copiado. Só para a conferência: não é gravado. */
  fora?: string[];
}

export interface ItemSaida {
  questao_id: string;
  user_id: string;
  separacao?: SeparacaoMonitor;
  /** Ausente só quando `fora_do_estudo.alvo` é `questao`. */
  comentario?: Record<string, unknown>;
  fora_do_estudo?: ForaDoEstudo;
  aprendizados_existentes?: string[];
  aprendizados_novos?: { texto: string; fonte: string; assunto_id?: string }[];
  /** Só no modo só a pergunta (questão com `liberada: 'pergunta'`): a resposta, no lugar do comentário inteiro. */
  resposta_pergunta?: Record<string, unknown>;
}

const ehTexto = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const ehObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** As regras da resposta à pergunta da pessoa, no comentário inteiro ou no modo só a pergunta. */
function errosDaResposta(rp: unknown, erro: (m: string) => void): void {
  if (!ehObjeto(rp)) {
    erro('resposta_pergunta mal formada');
    return;
  }
  if (typeof rp.relacionada !== 'boolean') erro('resposta_pergunta.relacionada deve ser true ou false');
  if (!ehTexto(rp.resposta)) erro('resposta_pergunta.resposta é obrigatória e precisa ser útil, mesmo quando a pergunta é de outro assunto');
  if (rp.relacionada === false && !ehTexto(rp.por_que)) erro('pergunta fora do assunto da questão: explique em resposta_pergunta.por_que o que a questão de fato cobrava');
  const fp = Array.isArray(rp.fontes) ? rp.fontes : [];
  if (!fp.some((f) => ehObjeto(f) && ehTexto(f.referencia))) erro('resposta_pergunta sem fonte (resposta_pergunta.fontes precisa de ao menos uma referencia)');
  for (const f of fp) if (ehObjeto(f) && f.url != null && !(typeof f.url === 'string' && /^https?:\/\//.test(f.url))) erro('fonte da resposta com url inválida');
}

/** Mensagens de erro do item. Lista vazia = pode gravar. `doLote` é a questão exportada (confere a separação e as letras). */
export function validarItem(item: unknown, doLote: Pendente | undefined): string[] {
  const e: string[] = [];
  if (!ehObjeto(item)) return ['item não é um objeto'];
  if (!ehTexto(item.questao_id)) return ['falta questao_id'];
  const id = item.questao_id;
  const erro = (m: string) => e.push(`${id}: ${m}`);
  let pendente = doLote;
  if (!pendente) return [`${id}: questão não está entre as pendentes exportadas (já comentada, apagada ou de outro lote)`];

  // Pergunta liberada pelo dono: a questão já está comentada; o item traz só a resposta à pergunta.
  // Lista de aprendizados vazia conta como ausente (o agente aprendeu que "todas as listas existem, mesmo vazias").
  if (pendente.liberada === 'pergunta') {
    const comAlgo = (v: unknown) => v != null && !(Array.isArray(v) && v.length === 0);
    if (item.fora_do_estudo != null || item.comentario != null || item.separacao != null || comAlgo(item.aprendizados_novos) || comAlgo(item.aprendizados_existentes)) {
      return [`${id}: modo só a pergunta: mande apenas resposta_pergunta`];
    }
    if (item.resposta_pergunta == null) erro('modo só a pergunta: falta resposta_pergunta');
    else errosDaResposta(item.resposta_pergunta, erro);
    return e;
  }

  // Passo 0 do agente: questão ou pergunta que não é estudo.
  const fora = item.fora_do_estudo;
  if (fora != null) {
    if (!ehObjeto(fora)) return [`${id}: fora_do_estudo mal formado`];
    if (fora.alvo !== 'questao' && fora.alvo !== 'pergunta') erro('fora_do_estudo.alvo deve ser "questao" ou "pergunta"');
    if (!TIPOS_FORA.includes(fora.tipo as TipoFora)) erro(`fora_do_estudo.tipo deve ser ${TIPOS_FORA.join(', ')}`);
    if (!ehTexto(fora.motivo)) erro('fora_do_estudo.motivo é obrigatório (uma frase para o dono conferir)');
    if (fora.alvo === 'questao') {
      if (pendente.liberada === 'questao') erro('questão liberada pelo dono: não aceita fora_do_estudo');
      if (item.comentario != null) erro('fora_do_estudo.alvo "questao" não leva comentario: ou é estudo, ou não é');
      if (item.separacao != null) erro('fora_do_estudo.alvo "questao" não leva separacao');
      return e;
    }
    if (fora.alvo === 'pergunta' && !ehTexto(pendente.pergunta)) erro('fora_do_estudo.alvo "pergunta", mas a questão não tem pergunta');
    if (e.length) return e;
  }
  const perguntaFora = ehObjeto(fora) && fora.alvo === 'pergunta';

  // Escrita num campo só: as letras e a resposta informada são as da questão já separada.
  if (item.separacao != null) {
    const ruins = errosDaSeparacao(item.separacao, pendente);
    if (ruins.length) return ruins.map((m) => `${id}: ${m}`);
    pendente = comSeparacao(pendente, item.separacao as SeparacaoMonitor);
  } else if (precisaSeparar(pendente)) return [`${id}: falta separacao (a questão veio num texto só, sem alternativas)`];

  const c = item.comentario;
  if (!ehObjeto(c)) return [`${id}: falta comentario`];
  if (c.versao !== 1) erro('comentario.versao deve ser 1');

  const fontes = Array.isArray(c.fontes) ? c.fontes : [];
  if (!fontes.some((f) => ehObjeto(f) && ehTexto(f.referencia))) erro('comentário sem fonte (comentario.fontes precisa de ao menos uma referencia)');
  for (const f of fontes) if (ehObjeto(f) && f.url != null && !(typeof f.url === 'string' && /^https?:\/\//.test(f.url))) erro('fonte com url inválida');

  const ro = c.resposta_oficial;
  const letras = pendente.alternativas.map((a) => a.letra);
  if (!ehObjeto(ro)) erro('falta resposta_oficial');
  else {
    if (!(ro.confere === true || ro.confere === false || ro.confere === 'duvida')) erro('resposta_oficial.confere deve ser true, false ou "duvida"');
    if (ro.confere !== 'duvida' && !letras.length) erro('o texto não traz alternativas: resposta_oficial.confere deve ser "duvida"');
    else if (ro.confere !== 'duvida' && !letras.includes(String(ro.letra))) erro(`resposta_oficial.letra "${String(ro.letra)}" não é uma alternativa da questão`);
    if (ro.confere === false && !ehTexto(ro.observacao)) erro('quando a resposta não confere, explique em resposta_oficial.observacao');
    if (ro.confere === false && semGabarito(pendente)) erro('a pessoa não informou a resposta certa: use confere true com a letra que você encontrou, ou "duvida"');
  }

  const alts = Array.isArray(c.alternativas) ? c.alternativas : [];
  for (const a of alts) {
    if (!ehObjeto(a) || !letras.includes(String(a.letra)) || typeof a.correta !== 'boolean' || !ehTexto(a.explicacao)) erro('alternativa mal formada (letra existente, correta true/false e explicacao)');
  }
  if (alts.length && ehObjeto(ro) && ro.confere === true) {
    const corretas = alts.filter((a) => ehObjeto(a) && a.correta === true).map((a) => (a as { letra: string }).letra);
    if (corretas.length !== 1 || corretas[0] !== ro.letra) erro('as alternativas marcadas como corretas não batem com resposta_oficial.letra');
  }

  // Pergunta da pessoa: a resposta é obrigatória, mesmo quando é de outro assunto. Se não é estudo, não há resposta.
  const rp = c.resposta_pergunta;
  if (perguntaFora) {
    if (rp != null) erro('pergunta fora do estudo não leva resposta_pergunta (o app mostra um texto fixo)');
  } else if (ehTexto(pendente.pergunta)) {
    if (!ehObjeto(rp)) erro('a pessoa fez uma pergunta e falta comentario.resposta_pergunta');
  }
  if (rp != null && !perguntaFora) errosDaResposta(rp, erro);

  const eu = c.sobre_o_que_voce_escreveu;
  if (!ehObjeto(eu) || !['acertou', 'ajustar', 'faltou'].every((k) => Array.isArray(eu[k]))) erro('sobre_o_que_voce_escreveu precisa de acertou, ajustar e faltou (listas)');
  if (!Array.isArray(c.complemento)) erro('complemento deve ser uma lista');
  if (!Array.isArray(c.parecidas)) erro('parecidas deve ser uma lista');

  const novos = item.aprendizados_novos ?? [];
  if (!Array.isArray(novos)) erro('aprendizados_novos deve ser uma lista');
  else
    for (const n of novos) {
      if (!ehObjeto(n) || !ehTexto(n.texto)) erro('aprendizado novo sem texto');
      else if (!ehTexto(n.fonte)) erro(`aprendizado novo sem fonte: "${String(n.texto).slice(0, 40)}"`);
      else if (n.texto.length > 400) erro('aprendizado novo longo demais (máximo 400 caracteres: uma ideia só)');
    }
  if (item.aprendizados_existentes != null && !Array.isArray(item.aprendizados_existentes)) erro('aprendizados_existentes deve ser uma lista de ids');
  return e;
}

/** Para não repetir aprendizado: compara sem acento, caixa e pontuação. */
export const chaveTexto = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** O que fica guardado na marca: a pergunta (alvo `pergunta`) ou o enunciado (alvo `questao`), aparado, até 500 caracteres. */
export const textoDaMarca = (alvo: AlvoFora, q: Pendente): string => ((alvo === 'pergunta' ? q.pergunta : q.enunciado) ?? '').trim().slice(0, 500);
