// Quantas questões o Monitor comenta por mês no plano da pessoa (migração 020 do Tô Advogando, docs/PLANOS.md de lá). Só vale com a
// cobrança ligada: desligada, o banco devolve null e nada muda. A mesma conta decide o que o PC exporta (scripts/monitor/cota.ts) e o
// que a tela diz, para as duas nunca discordarem.
import { DO_MONITOR } from './questoes';

export interface CotaDoMonitor {
  /** As do plano. */
  garantidas: number;
  /** As a mais, enquanto houver folga (temporário). */
  bonus: number;
  usadas: number;
  restam: number;
  /** Primeiro dia do mês seguinte, em Brasília (AAAA-MM-DD). */
  volta_em: string;
}

const inteiro = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** O que a função do banco devolve. null = sem limite (ou ilegível: a tela não inventa limite). */
export function lerCota(dado: unknown): CotaDoMonitor | null {
  if (!dado || typeof dado !== 'object') return null;
  const c = dado as Partial<Record<keyof CotaDoMonitor, unknown>>;
  if (!inteiro(c.garantidas) || !inteiro(c.bonus) || !inteiro(c.usadas) || !inteiro(c.restam)) return null;
  if (typeof c.volta_em !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(c.volta_em)) return null;
  return { garantidas: c.garantidas, bonus: c.bonus, usadas: c.usadas, restam: c.restam, volta_em: c.volta_em };
}

export interface NaVez {
  id: string;
  criada_em: string;
  /** O dono mandou comentar (revisão liberada): vai sempre, e não ocupa a vaga de outra. */
  liberada?: boolean;
}

/** As pendentes de UMA pessoa que ficam para o mês seguinte: as que passam do que resta, na ordem de cadastro. */
export function passouDaCota(pendentes: readonly NaVez[], cota: CotaDoMonitor | null): Set<string> {
  if (!cota) return new Set();
  const naOrdem = pendentes.filter((q) => !q.liberada).sort((a, b) => Date.parse(a.criada_em) - Date.parse(b.criada_em) || (a.id < b.id ? -1 : 1));
  return new Set(naOrdem.slice(cota.restam).map((q) => q.id));
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const total = (c: CotaDoMonitor) => c.garantidas + c.bonus;
const SEM_COMENTARIOS = `O seu plano não inclui comentários ${DO_MONITOR}.`;

/** A linha em cima da lista de questões. */
export function linhaDaCota(c: CotaDoMonitor): string {
  if (!total(c)) return SEM_COMENTARIOS;
  const conta = `Comentários ${DO_MONITOR} neste mês: ${Math.min(c.usadas, total(c))} de ${total(c)}`;
  return c.bonus ? `${conta} (${c.garantidas} do seu plano e ${c.bonus} de bônus temporário).` : `${conta}.`;
}

/** Dentro da questão que ficou para depois: por quê e quando a fila volta a andar. */
export function avisoDaCota(c: CotaDoMonitor): string {
  if (!total(c)) return `${SEM_COMENTARIOS} A questão continua guardada aqui, com tudo o que você escreveu.`;
  const usados =
    total(c) === 1
      ? 'O comentário deste mês já foi usado ou vai para uma questão que você cadastrou antes desta.'
      : `Os ${total(c)} comentários deste mês já foram usados ou vão para questões que você cadastrou antes desta.`;
  return `${usados} Ela espera a vez na fila, que volta a andar em 1º de ${MESES[Number(c.volta_em.slice(5, 7)) - 1]}.`;
}

/** O selo da questão que ficou para depois, no lugar de "Aguardando o Monitor". */
export const seloDaCota = (c: CotaDoMonitor): string => (total(c) ? 'Aguardando o próximo mês' : 'Guardada');
