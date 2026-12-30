// Guarda e carrega as questões e os aprendizados (supabase/migrations/0006_questoes.sql) e os pedidos de revisão das negadas (0012).
// Sem Supabase (modo local), tudo fica no localStorage deste navegador. A conta é lida a cada chamada, nunca guardada.
import { useEffect, useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { modoLocal, supabase } from './backend';
import { lerCota, type CotaDoMonitor } from './cotaMonitor';
import { estadoDe, type Aprendizado, type DadosQuestao, type Questao } from './questoes';
import { mensagemDoPedido, perguntaNegada, type AlvoRevisao, type PedidoRevisao } from './pedidosRevisao';

interface Estado {
  carregando: boolean;
  erro: string | null;
  /** As tabelas ainda não existem no Supabase (migração 0006 não rodou). */
  semTabelas: boolean;
  usuario: string | null;
  questoes: Questao[];
  aprendizados: Aprendizado[];
  /** Pedidos de revisão da pessoa (0012). Vazio se o banco ainda não tem a tabela ou a leitura falhou. */
  revisoes: PedidoRevisao[];
  /** Regra `revisao.repetir_depois_de_mantida`: pode pedir de novo depois que o dono manteve a negação. */
  podeRepetir: boolean;
  /** Comentários do Monitor no mês, no plano da pessoa. null = sem limite (cobrança desligada) ou não deu para ler. */
  cota: CotaDoMonitor | null;
}

const CHAVE_LOCAL = 'revisemais:questoes';
const REGRA_REPETIR = 'revisao.repetir_depois_de_mantida';
const COLUNAS_REVISAO = 'id, questao_id, alvo, situacao, pedida_em, recado, atendida_em';
const CONGELADA = 'Esta questão já foi comentada ou está em revisão e não pode mais ser editada.';
let estado: Estado = { carregando: true, erro: null, semTabelas: false, usuario: null, questoes: [], aprendizados: [], revisoes: [], podeRepetir: false, cota: null };
const ouvintes = new Set<() => void>();
let versao = 0;
let ouvindoConta = false;
/** Conta para a qual já pedimos a leitura (várias telas usam o hook; só a primeira pede). */
let pedidoPara: string | null | undefined;

const publicar = (p: Partial<Estado>) => {
  estado = { ...estado, ...p };
  ouvintes.forEach((f) => f());
};

/** O estado atual, fora do React (testes). */
export const estadoAtual = (): Readonly<Estado> => estado;

const novoId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const agora = () => new Date().toISOString();
const ordenar = (l: Questao[]) => [...l].sort((a, b) => b.criada_em.localeCompare(a.criada_em));

function lerLocal(): { questoes: Questao[]; aprendizados: Aprendizado[]; revisoes: PedidoRevisao[] } {
  try {
    const j = JSON.parse(localStorage.getItem(CHAVE_LOCAL) ?? 'null');
    return {
      questoes: Array.isArray(j?.questoes) ? j.questoes : [],
      aprendizados: Array.isArray(j?.aprendizados) ? j.aprendizados : [],
      revisoes: Array.isArray(j?.revisoes) ? j.revisoes : [],
    };
  } catch {
    return { questoes: [], aprendizados: [], revisoes: [] };
  }
}
const gravarLocal = () => {
  try {
    localStorage.setItem(CHAVE_LOCAL, JSON.stringify({ questoes: estado.questoes, aprendizados: estado.aprendizados, revisoes: estado.revisoes }));
  } catch {
    /* sem espaço ou bloqueado */
  }
};

async function usuarioAtual(): Promise<string | null> {
  if (!supabase) return 'local';
  return (await supabase.auth.getSession()).data.session?.user.id ?? null;
}

/** Os pedidos de revisão da pessoa. null = não deu para ler (banco sem a 0012, rede): a tela segue sem os estados da revisão. */
async function lerRevisoes(sb: SupabaseClient): Promise<PedidoRevisao[] | null> {
  try {
    const { data, error } = await sb.from('pedidos_revisao').select(COLUNAS_REVISAO).order('pedida_em', { ascending: false });
    return !error && Array.isArray(data) ? (data as PedidoRevisao[]) : null;
  } catch {
    return null;
  }
}

/** A única regra da revisão que o app lê (minhas_regras, da 009 do Tô Advogando). Na falta, não pode repetir. */
async function lerPodeRepetir(sb: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await sb.rpc('minhas_regras');
    return !error && !!data && typeof data === 'object' && (data as Record<string, unknown>)[REGRA_REPETIR] === true;
  } catch {
    return false;
  }
}

/** A cota do Monitor no mês (minha_cota_do_monitor, da 020 do Tô Advogando). Na falta, a tela não fala em limite. */
async function lerCotaDaPessoa(sb: SupabaseClient): Promise<CotaDoMonitor | null> {
  try {
    const { data, error } = await sb.rpc('minha_cota_do_monitor');
    return error ? null : lerCota(data);
  } catch {
    return null;
  }
}

export async function carregar(): Promise<void> {
  const minha = ++versao;
  const usuario = await usuarioAtual();
  if (minha !== versao) return;
  if (!supabase) {
    publicar({ ...lerLocal(), podeRepetir: false, cota: null, usuario, carregando: false, erro: null });
    return;
  }
  if (!usuario) return publicar({ usuario: null, questoes: [], aprendizados: [], revisoes: [], podeRepetir: false, cota: null, carregando: false });
  const [q, a, revisoes, podeRepetir, cota] = await Promise.all([
    supabase.from('questoes').select('*').order('criada_em', { ascending: false }),
    supabase.from('aprendizados').select('*').order('criado_em', { ascending: false }),
    lerRevisoes(supabase),
    lerPodeRepetir(supabase),
    lerCotaDaPessoa(supabase),
  ]);
  if (minha !== versao) return; // chegou depois de outra leitura ou de uma troca de conta
  const erro = q.error ?? a.error;
  if (erro) {
    const falta = /relation .* does not exist|schema cache|Could not find the table/i.test(erro.message);
    return publicar({ usuario, carregando: false, semTabelas: falta, erro: falta ? null : 'Não consegui carregar as suas questões. Tente de novo em instantes.' });
  }
  publicar({
    usuario,
    questoes: (q.data ?? []) as Questao[],
    aprendizados: (a.data ?? []) as Aprendizado[],
    revisoes: revisoes ?? [],
    podeRepetir,
    cota,
    carregando: false,
    erro: null,
    semTabelas: false,
  });
}

function ligarConta() {
  if (ouvindoConta) return;
  ouvindoConta = true;
  // Ao voltar para o app (celular), confere se o Monitor comentou alguma questão enquanto estava fora.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && pedidoPara) void carregar();
  });
  supabase?.auth.onAuthStateChange((_e, s) => {
    const id = s?.user.id ?? null;
    if (id === pedidoPara) return;
    pedidoPara = id;
    // Outra conta no mesmo aparelho não herda as questões da anterior.
    publicar({ usuario: id, questoes: [], aprendizados: [], revisoes: [], podeRepetir: false, cota: null, carregando: !!id, erro: null });
    if (id) void carregar();
  });
}

const falha = (e: { message: string } | null) => {
  if (e) throw new Error(e.message);
};

export async function salvarQuestao(id: string | null, dados: DadosQuestao): Promise<string> {
  if (!supabase) {
    const t = agora();
    if (id) {
      const atual = estado.questoes.find((q) => q.id === id);
      if (!atual || atual.status !== 'pendente' || estado.revisoes.some((r) => r.questao_id === id)) throw new Error(CONGELADA);
      publicar({ questoes: estado.questoes.map((q) => (q.id === id ? { ...q, ...dados, atualizada_em: t } : q)) });
      gravarLocal();
      return id;
    }
    const nova: Questao = { ...dados, id: novoId(), status: 'pendente', comentario_monitor: null, comentada_em: null, lida_em: null, criada_em: t, atualizada_em: t };
    publicar({ questoes: ordenar([nova, ...estado.questoes]) });
    gravarLocal();
    return nova.id;
  }
  if (id) {
    // Só enquanto pendente e sem pedido de revisão: depois disso o banco congela o texto (questao_congelada, 0012).
    const { data, error } = await supabase.from('questoes').update({ ...dados, atualizada_em: agora() }).eq('id', id).eq('status', 'pendente').select('*').maybeSingle();
    if (error && /questao_congelada/.test(error.message)) throw new Error(CONGELADA);
    falha(error);
    if (!data) throw new Error(CONGELADA);
    publicar({ questoes: estado.questoes.map((q) => (q.id === id ? (data as Questao) : q)) });
    return id;
  }
  const { data, error } = await supabase.from('questoes').insert(dados).select('*').single();
  falha(error);
  publicar({ questoes: ordenar([data as Questao, ...estado.questoes]) });
  return (data as Questao).id;
}

export async function excluirQuestao(id: string): Promise<void> {
  if (supabase) falha((await supabase.from('questoes').delete().eq('id', id)).error);
  // No banco as revisões da questão saem junto (on delete cascade).
  publicar({
    questoes: estado.questoes.filter((q) => q.id !== id),
    aprendizados: estado.aprendizados.map((a) => ({ ...a, questoes: a.questoes.filter((x) => x !== id) })),
    revisoes: estado.revisoes.filter((r) => r.questao_id !== id),
  });
  if (!supabase) gravarLocal();
}

/** A pessoa abriu o comentário: tira a marca de "nova". */
export async function marcarLida(id: string): Promise<void> {
  const q = estado.questoes.find((x) => x.id === id);
  if (!q || estadoDe(q) !== 'nova') return;
  const t = agora();
  publicar({ questoes: estado.questoes.map((x) => (x.id === id ? { ...x, lida_em: t } : x)) });
  if (!supabase) return gravarLocal();
  await supabase.from('questoes').update({ lida_em: t }).eq('id', id); // se falhar, a marca volta na próxima abertura
}

/** Pedidos em andamento, por questão e alvo: dois toques seguidos (antes de a tela desligar o botão) viram um pedido só. */
const pedindo = new Map<string, Promise<string | null>>();

/** "Pedir revisão" da questão negada (alvo questao) ou da pergunta negada (alvo pergunta). Devolve a mensagem, ou null se pediu. */
export async function pedirRevisao(id: string, alvo: AlvoRevisao): Promise<string | null> {
  const chave = `${id}:${alvo}`;
  const andamento = pedindo.get(chave);
  if (andamento) return andamento;
  const p = enviarPedido(id, alvo).finally(() => pedindo.delete(chave));
  pedindo.set(chave, p);
  return p;
}

async function enviarPedido(id: string, alvo: AlvoRevisao): Promise<string | null> {
  if (!supabase) return pedirNoAparelho(id, alvo);
  const conta = estado.usuario;
  try {
    const { data, error } = await supabase.rpc('pedir_revisao', { p_questao: id, p_alvo: alvo });
    if (error || !data || typeof data !== 'object') return mensagemDoPedido({ situacao: 'erro' });
    const r = data as { situacao?: unknown; limite?: unknown };
    const msg = mensagemDoPedido({ situacao: typeof r.situacao === 'string' ? r.situacao : 'erro', limite: typeof r.limite === 'number' ? r.limite : undefined });
    if (msg === null) {
      const revisoes = await lerRevisoes(supabase);
      if (estado.usuario !== conta) return msg; // trocou de conta no meio
      // Se a releitura falhar, a revisão aparece assim mesmo (o botão some); a próxima leitura traz a de verdade.
      const provisoria: PedidoRevisao = { id: novoId(), questao_id: id, alvo, situacao: 'pedida', pedida_em: agora(), recado: null, atendida_em: null };
      publicar({ revisoes: revisoes ?? [provisoria, ...estado.revisoes] });
    }
    return msg;
  } catch {
    return mensagemDoPedido({ situacao: 'erro' });
  }
}

/** Modo local (telas de exemplo): as mesmas conferências da RPC pedir_revisao, sem o limite do dia. */
function pedirNoAparelho(id: string, alvo: AlvoRevisao): string | null {
  const q = estado.questoes.find((x) => x.id === id);
  if (!q) return mensagemDoPedido({ situacao: 'invalida' });
  const negada = alvo === 'questao' ? q.status === 'nao_comentada' : q.status === 'comentada' && perguntaNegada(q.comentario_monitor);
  if (!negada) return mensagemDoPedido({ situacao: 'nao_negada' });
  const doAlvo = estado.revisoes.filter((r) => r.questao_id === id && r.alvo === alvo);
  if (doAlvo.some((r) => r.situacao === 'pedida' || (r.situacao === 'liberada' && !r.atendida_em))) return mensagemDoPedido({ situacao: 'ja_pedida' });
  if (doAlvo.some((r) => r.situacao === 'mantida') && !estado.podeRepetir) return mensagemDoPedido({ situacao: 'ja_decidida' });
  const nova: PedidoRevisao = { id: novoId(), questao_id: id, alvo, situacao: 'pedida', pedida_em: agora(), recado: null, atendida_em: null };
  publicar({ revisoes: [nova, ...estado.revisoes] });
  gravarLocal();
  return null;
}

/** Aprendizado escrito pela própria pessoa. */
export async function anotarAprendizado(materia: string, texto: string, questao?: string): Promise<void> {
  const dados = { materia: materia.trim(), texto: texto.trim(), questoes: questao ? [questao] : [], origem: 'voce' as const };
  if (!dados.texto) return;
  if (!supabase) {
    publicar({ aprendizados: [{ ...dados, id: novoId(), assunto_id: null, fonte: null, criado_em: agora() }, ...estado.aprendizados] });
    return gravarLocal();
  }
  const { data, error } = await supabase.from('aprendizados').insert(dados).select('*').single();
  falha(error);
  publicar({ aprendizados: [data as Aprendizado, ...estado.aprendizados] });
}

export async function excluirAprendizado(id: string): Promise<void> {
  if (supabase) falha((await supabase.from('aprendizados').delete().eq('id', id)).error);
  publicar({ aprendizados: estado.aprendizados.filter((a) => a.id !== id) });
  if (!supabase) gravarLocal();
}

const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => void ouvintes.delete(f);
};

/** Questões, aprendizados e pedidos de revisão da conta atual. Carrega na primeira vez que alguém usa. */
export function useQuestoes() {
  const e = useSyncExternalStore(assinar, () => estado);
  useEffect(() => {
    ligarConta();
    void usuarioAtual().then((u) => {
      if (u === pedidoPara) return;
      pedidoPara = u;
      void carregar();
    });
  }, []);
  const novas = e.questoes.filter((q) => estadoDe(q) === 'nova').length;
  return { ...e, novas, recarregar: carregar, modoLocal };
}
