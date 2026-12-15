// Pedido de revisão da questão negada ou da pergunta negada (supabase/migrations/0012_protocolo_revisao.sql, tabela
// pedidos_revisao e RPC pedir_revisao). Só lógica pura: o selo, o botão e a mensagem que a tela mostra.
// A pessoa nunca vê a marca nem o motivo do Monitor: vê só "Negada" e, depois da revisão, o recado do dono.
// (Não confundir com `Revisao` de types.ts: aquela é a revisão espaçada do estudo.)
import { estadoDe, NOME_MONITOR, ROTULO_ESTADO, type Questao } from './questoes';

export type AlvoRevisao = 'questao' | 'pergunta';

/** Uma linha de `pedidos_revisao`, só com o que o app lê. */
export interface PedidoRevisao {
  id: string;
  questao_id: string;
  alvo: AlvoRevisao;
  situacao: 'pedida' | 'liberada' | 'mantida';
  pedida_em: string;
  /** Recado do dono quando mantém a negação (texto; a tela nunca trata como HTML). */
  recado: string | null;
  /** Quando o Monitor gravou a resposta da revisão liberada. */
  atendida_em: string | null;
}

export interface SituacaoDaQuestao {
  selo: string;
  /** Classe do selo: aguardando, nova, lida, negada ou em-revisao. */
  classe: string;
  /** Alvo do botão "Pedir revisão" (null = sem botão). */
  pedir: AlvoRevisao | null;
  textoDoBotao: string | null;
  recado: string | null;
  /** A pessoa ainda pode editar (pendente e sem nenhuma revisão; é o que a trava do banco aceita). */
  editavel: boolean;
}

/** A pergunta foi negada pelo Monitor (`pergunta_fora_do_estudo: true`, só true conta, como em lerComentarioMonitor). */
export function perguntaNegada(comentario: unknown): boolean {
  return !!comentario && typeof comentario === 'object' && (comentario as Record<string, unknown>).pergunta_fora_do_estudo === true;
}

/** A questão inteira negada ou a comentada com a pergunta negada (filtro "Negadas"). */
export function questaoNegada(q: Pick<Questao, 'status' | 'comentario_monitor'>): boolean {
  return q.status === 'nao_comentada' || (q.status === 'comentada' && perguntaNegada(q.comentario_monitor));
}

const instante = (iso: unknown) => {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? -Infinity : t;
};

/** A revisão mais recente da questão naquele alvo (é a que vale), ou null. */
export function ultimaRevisao(questaoId: string, alvo: AlvoRevisao, revisoes: PedidoRevisao[]): PedidoRevisao | null {
  let ultima: PedidoRevisao | null = null;
  for (const r of revisoes) {
    if (!r || r.questao_id !== questaoId || r.alvo !== alvo) continue;
    if (!ultima || instante(r.pedida_em) > instante(ultima.pedida_em)) ultima = r;
  }
  return ultima;
}

/**
 * A última revisão da pergunta desta questão é liberada: a pergunta voltou para o Monitor (ainda negada até ele responder), então a
 * tela não diz mais que o Monitor não respondeu (o selo já diz que ela aguarda o Monitor).
 */
export function perguntaLiberada(questaoId: string, revisoes: PedidoRevisao[]): boolean {
  return ultimaRevisao(questaoId, 'pergunta', revisoes)?.situacao === 'liberada';
}

const SEM_BOTAO = { pedir: null, textoDoBotao: null } as const;
const botao = (alvo: AlvoRevisao) => ({ pedir: alvo, textoDoBotao: alvo === 'questao' ? 'Pedir revisão' : 'Pedir revisão da pergunta' });

/** Selo, botão e recado da questão, pela revisão mais recente de cada alvo. */
export function situacaoDaQuestao(
  q: Pick<Questao, 'id' | 'status' | 'lida_em' | 'comentario_monitor'>,
  revisoes: PedidoRevisao[],
  podeRepetir: boolean,
): SituacaoDaQuestao {
  if (q.status === 'pendente') {
    // A trava do banco congela o texto quando existe qualquer revisão da questão (de qualquer alvo e situação).
    const temRevisao = revisoes.some((r) => r?.questao_id === q.id);
    return { selo: ROTULO_ESTADO.aguardando, classe: 'aguardando', ...SEM_BOTAO, recado: null, editavel: !temRevisao };
  }
  if (q.status === 'nao_comentada') {
    const r = ultimaRevisao(q.id, 'questao', revisoes);
    if (!r) return { selo: ROTULO_ESTADO.nao_comentada, classe: 'negada', ...botao('questao'), recado: null, editavel: false };
    if (r.situacao === 'mantida')
      return { selo: 'Negada · revisão concluída', classe: 'negada', ...(podeRepetir ? botao('questao') : SEM_BOTAO), recado: r.recado || null, editavel: false };
    // Pedida, ou liberada que o Monitor ainda não atendeu (a liberação devolve a questão a pendente).
    return { selo: 'Revisão pedida · aguardando', classe: 'em-revisao', ...SEM_BOTAO, recado: null, editavel: false };
  }
  if (q.status === 'comentada' && perguntaNegada(q.comentario_monitor)) {
    const r = ultimaRevisao(q.id, 'pergunta', revisoes);
    if (!r) return { selo: 'Comentada · pergunta negada', classe: 'negada', ...botao('pergunta'), recado: null, editavel: false };
    if (r.situacao === 'mantida')
      return {
        selo: 'Comentada · pergunta negada · revisão concluída',
        classe: 'negada',
        ...(podeRepetir ? botao('pergunta') : SEM_BOTAO),
        recado: r.recado || null,
        editavel: false,
      };
    if (r.situacao === 'liberada') return { selo: `Comentada · pergunta aguardando ${NOME_MONITOR}`, classe: 'em-revisao', ...SEM_BOTAO, recado: null, editavel: false };
    return { selo: 'Comentada · revisão da pergunta pedida', classe: 'em-revisao', ...SEM_BOTAO, recado: null, editavel: false };
  }
  const e = estadoDe(q);
  return { selo: ROTULO_ESTADO[e], classe: e, ...SEM_BOTAO, recado: null, editavel: false };
}

/** O que dizer à pessoa depois de tocar em "Pedir revisão" (resposta da RPC pedir_revisao). null = pediu. */
export function mensagemDoPedido(r: { situacao: string; limite?: number }): string | null {
  switch (r.situacao) {
    case 'pedida':
      return null;
    case 'limite':
      if (r.limite === 0) return 'Os pedidos de revisão estão fechados no momento.';
      if (typeof r.limite === 'number' && Number.isFinite(r.limite) && r.limite > 0)
        return `Você já pediu ${r.limite} ${r.limite === 1 ? 'revisão' : 'revisões'} hoje.`;
      break;
    case 'ja_pedida':
      return 'A revisão já foi pedida.';
    case 'ja_decidida':
      return 'A revisão desta questão já foi concluída.';
    case 'nao_negada':
    case 'invalida':
      return 'Esta questão não pode ter revisão agora. Atualize a página.';
  }
  return 'Não consegui pedir a revisão. Tente de novo.';
}
