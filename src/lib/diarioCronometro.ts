// Registro do cronômetro: cada mudança no tempo fica anotada com o relógio depois dela, o de antes (nos
// descontos) e quem pediu. Relato de 02/12/2026: "zerou o tempo do cronômetro, ela nem lembra o tempo que
// estava". Um desconto (do mentor ou do Advogando) levava o relógio a zero sem deixar rastro nem jeito de
// desfazer. Com o registro, a tela mostra o que aconteceu, todo desconto pode ser devolvido até salvar a
// sessão e o dono confere no banco (tabela cronometro_eventos, src/lib/cronometroServidor.ts).

export type TipoEvento =
  | 'iniciou'
  | 'pausou'
  | 'retomou'
  | 'refeicao'
  | 'concluindo'
  | 'voltouDoResumo'
  | 'descontou'
  | 'devolveu'
  | 'saiuDoApp'
  | 'voltouAoApp'
  | 'abriuOApp'
  | 'salvou'
  | 'descartou';

export interface EventoCronometro {
  id: string;
  /** Quando (ms). */
  em: number;
  tipo: TipoEvento;
  /** Tempo no relógio depois do evento (s). */
  seg: number;
  /** O relógio está contando depois do evento? */
  rodando: boolean;
  /** Desconto e devolução: tempo no relógio antes (s). */
  antesSeg?: number;
  /** Desconto e devolução: quanto saiu ou voltou de fato (ms). Salvou: a duração gravada na sessão (ms). */
  ms?: number;
  /** Desconto: quanto foi pedido (ms); pode ser mais do que havia no relógio. */
  pedidoMs?: number;
  /** Quem pediu ("mentor: Redes sociais", "advogando: <caso>", "barra"...). */
  origem?: string;
  /** Devolução: id do desconto devolvido. */
  ref?: string;
  /** Refeito ao atualizar o app (cronômetro começado antes do registro): o relógio daquela hora não é conhecido. */
  estimado?: boolean;
}

/** Eventos guardados por sessão: o começo e os descontos nunca saem (dá para devolver até o fim). */
export const LIMITE_DIARIO = 300;
const FIXOS = new Set<TipoEvento>(['iniciou', 'descontou', 'devolveu']);

export function anotar(diario: EventoCronometro[] | undefined, ev: EventoCronometro): EventoCronometro[] {
  const l = [...(diario ?? []), ev];
  while (l.length > LIMITE_DIARIO) {
    const i = l.findIndex((x) => !FIXOS.has(x.tipo));
    if (i < 0) break;
    l.splice(i, 1);
  }
  return l;
}

/** Descontos que ainda não foram devolvidos, do mais antigo ao mais novo. */
export function descontosAtivos(diario: EventoCronometro[] | undefined): EventoCronometro[] {
  const l = diario ?? [];
  const devolvidos = new Set(l.filter((x) => x.tipo === 'devolveu' && x.ref).map((x) => x.ref));
  return l.filter((x) => x.tipo === 'descontou' && (x.ms ?? 0) > 0 && !devolvidos.has(x.id));
}

/**
 * Quanto (ms) o relógio contou dentro de [desde, ate], pelo registro. `soFora`: só enquanto o app estava fora
 * da tela (saiu e ainda não voltou). Qualquer outro evento prova que a pessoa estava no app (todos acontecem
 * com a tela à vista). Sem registro (cronômetro começado antes desta versão): null, ninguém sabe.
 */
export function tempoRodando(diario: EventoCronometro[] | undefined, desde: number, ate: number, opcoes: { soFora?: boolean } = {}): number | null {
  // Eventos refeitos não dizem se o relógio rodava: conta só a partir do primeiro evento de verdade.
  const l = (diario ?? []).filter((x) => !x.estimado).sort((a, b) => a.em - b.em);
  if (!l.length) return null;
  let total = 0;
  let rodando = false;
  let fora = false;
  let de = l[0].em;
  const somar = (fim: number) => {
    if (!rodando || (opcoes.soFora && !fora)) return;
    total += Math.max(0, Math.min(fim, ate) - Math.max(de, desde));
  };
  for (const ev of l) {
    somar(ev.em);
    de = ev.em;
    rodando = ev.rodando;
    fora = ev.tipo === 'saiuDoApp';
  }
  somar(ate);
  return total;
}

const ROTULO: Record<TipoEvento, string> = {
  iniciou: 'Começou',
  pausou: 'Pausou',
  retomou: 'Continuou',
  refeicao: 'Pausa para refeição',
  concluindo: 'Abriu o resumo para salvar',
  voltouDoResumo: 'Voltou do resumo sem salvar',
  descontou: 'Tirou tempo',
  devolveu: 'Devolveu tempo',
  saiuDoApp: 'Saiu do app (ou a tela apagou)',
  voltouAoApp: 'Voltou ao app',
  abriuOApp: 'Abriu o app',
  salvou: 'Salvou a sessão',
  descartou: 'Descartou a sessão',
};

/** Texto de uma linha do registro, sem a hora e o relógio (a tela mostra os dois ao lado). */
export function textoDoEvento(ev: EventoCronometro, duracao: (seg: number) => string): string {
  const quem = ev.origem ? ` (${ev.origem})` : '';
  if ((ev.tipo === 'descontou' || ev.tipo === 'devolveu') && ev.ms != null) return `${ROTULO[ev.tipo]}: ${duracao(ev.ms / 1000)}${quem}`;
  if (ev.tipo === 'salvou' && ev.ms != null) return `${ROTULO.salvou} com ${duracao(ev.ms / 1000)}`;
  return ROTULO[ev.tipo] + quem;
}

/** Saída que o mentor guardou (src/lib/foco/mentor.ts, `Ausencia`): o que importa para refazer o registro. */
export interface SaidaDoMentor {
  id: string;
  inicio: number;
  fim: number;
  materia: string;
  motivo?: string;
  descontadoMs: number;
}

/**
 * Cronômetro começado antes do registro (sem `diario`): refaz o que dá a partir das saídas que o mentor guardou
 * no aparelho, para o tempo que ele tirou aparecer na tela e poder ser devolvido (relato de 02/12/2026: o relógio
 * zerou numa sessão começada antes desta versão). Nunca devolve mais do que o tempo desde o começo até a volta.
 */
export function refazerDiario(iniciadoEm: string, materia: string, saidas: SaidaDoMentor[], rotulo: (motivo?: string) => string): EventoCronometro[] {
  const ini = Date.parse(iniciadoEm);
  const l: EventoCronometro[] = [{ id: novoIdEvento(), em: ini, tipo: 'iniciou', seg: 0, rodando: true, estimado: true }];
  saidas
    .filter((a) => a.inicio >= ini && a.materia === materia && a.descontadoMs > 0)
    .sort((a, b) => a.fim - b.fim)
    .forEach((a) => {
      const ms = Math.max(0, Math.min(a.descontadoMs, a.fim - ini));
      if (ms) l.push({ id: a.id, em: a.fim, tipo: 'descontou', seg: 0, rodando: true, ms, pedidoMs: a.descontadoMs, origem: `mentor: ${rotulo(a.motivo)}`, estimado: true });
    });
  return l;
}

export function novoIdEvento(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
  }
}
