import { useEffect, useState, useSyncExternalStore } from 'react';
import type { TipoEstudo } from './types';
import { anotar, descontosAtivos, novoIdEvento, refazerDiario, type EventoCronometro, type TipoEvento } from './diarioCronometro';
import { lerEstado as lerEstadoDoMentor, ROTULO_MOTIVO } from './foco/mentor';
import type { Motivo } from './foco/sensor';

/** Estado do cronômetro, guardado no aparelho: continua contando com o app fechado. */
export interface EstadoCronometro {
  plano_id: string | null;
  disciplina_id: string | null;
  assunto_id: string | null;
  materia: string;
  tipo: TipoEstudo;
  /** Quando começou (primeiro play). */
  iniciadoEm: string;
  /** Momento (ms) do último play; null = pausado. */
  rodandoDesde: number | null;
  /** Tempo já acumulado antes do último play (ms). */
  acumuladoMs: number;
  /** Quando foi pausado (ms), para o Mentor de foco saber há quanto tempo. */
  pausadoEm?: number | null;
  /** Pausa para almoço ou janta: o Mentor fica quieto até `ate` (ms). */
  refeicao?: { tipo: 'almoco' | 'janta'; ate: number } | null;
  /** Tocou em Concluir e está preenchendo o resumo: o relógio para, mas não é pausa de descanso (o mentor não cobra). */
  concluindo?: boolean;
  /** O relógio rodava quando tocou em Concluir: o Voltar do resumo volta a contar; senão, volta à pausa de antes. */
  voltarRodando?: boolean;
  /** Registro de tudo que mexeu neste cronômetro (src/lib/diarioCronometro.ts). Começado antes de 02/12/2026: sem registro. */
  diario?: EventoCronometro[];
}

/** Pausa de descanso de verdade (a que o mentor pode cobrar): parado, com hora de pausa, e não é a conclusão da sessão. */
export function pausaDeDescanso(e: EstadoCronometro | null): e is EstadoCronometro & { pausadoEm: number } {
  return !!e && !e.rodandoDesde && typeof e.pausadoEm === 'number' && !e.concluindo;
}

const CHAVE = 'revisemais:cronometro';
/** Última vez (ms) que alguma janela do app estava à vista com um cronômetro aberto (o mentor mede a saída por ela). */
const CHAVE_VISTO = 'revisemais:cronometro-visto';
const ouvintes = new Set<() => void>();
const ouvintesDoRegistro = new Set<(ev: EventoCronometro, e: EstadoCronometro) => void>();

function ler(): EstadoCronometro | null {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) ?? 'null');
  } catch {
    return null;
  }
}

let atual = ler();
let brutoAtual: string | null = null;
try {
  brutoAtual = localStorage.getItem(CHAVE);
} catch {
  /* sem armazenamento */
}

/**
 * Antes de mudar o cronômetro, relê o que está guardado no aparelho: outra janela (app instalado e aba ao
 * mesmo tempo, aba congelada pelo celular) pode ter mudado e a cópia desta página estar velha. Gravar a
 * cópia velha por cima apagaria o tempo da outra.
 */
function fresco(): EstadoCronometro | null {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (bruto !== brutoAtual) {
      brutoAtual = bruto;
      atual = bruto ? JSON.parse(bruto) : null;
      ouvintes.forEach((f) => f());
    }
  } catch {
    /* sem armazenamento: vale a cópia da memória */
  }
  return atual;
}

type Anotacao = { tipo: TipoEvento } & Partial<Omit<EventoCronometro, 'tipo' | 'em' | 'seg' | 'rodando'>>;

/** Grava o estado e, se houver, anota o que aconteceu no registro (com o relógio depois da mudança). */
/**
 * Registro de um cronômetro começado antes desta versão (sem `diario`): refaz os descontos do mentor guardados no
 * aparelho, para aparecerem na tela e poderem ser devolvidos. Feito na primeira anotação, seja ela qual for.
 */
function registroDe(e: EstadoCronometro): { diario: EventoCronometro[]; refeitos: EventoCronometro[] } {
  if (e.diario) return { diario: e.diario, refeitos: [] };
  const rotulo = (m?: string) => (m && m in ROTULO_MOTIVO ? ROTULO_MOTIVO[m as Motivo].rotulo : 'sem resposta');
  const refeitos = refazerDiario(e.iniciadoEm, e.materia, lerEstadoDoMentor().ausencias, rotulo);
  return { diario: refeitos, refeitos };
}

function gravar(e: EstadoCronometro | null, anotacao?: Anotacao, anterior: EstadoCronometro | null = atual): EventoCronometro | null {
  let ev: EventoCronometro | null = null;
  let refeitos: EventoCronometro[] = [];
  const base = e ?? anterior;
  if (anotacao && base) {
    const agora = Date.now();
    const r = registroDe(base);
    refeitos = r.refeitos.filter((x) => x.tipo === 'descontou');
    ev = {
      id: novoIdEvento(),
      em: agora,
      seg: decorridoSeg(base, agora),
      rodando: !!e?.rodandoDesde,
      ...anotacao,
      ...(r.refeitos.length && !anotacao.origem ? { origem: `registro refeito ao atualizar o app: ${refeitos.length} desconto(s) do mentor` } : {}),
    };
    if (e) e = { ...e, diario: anotar(e.diario ?? r.diario, ev) };
  }
  atual = e;
  try {
    if (e) localStorage.setItem(CHAVE, (brutoAtual = JSON.stringify(e)));
    else {
      localStorage.removeItem(CHAVE);
      brutoAtual = null;
    }
  } catch {
    /* sem armazenamento: segue só em memória */
  }
  ouvintes.forEach((f) => f());
  if (ev && base) {
    const comRegistro = e ?? { ...base, diario: anotar(base.diario ?? refeitos, ev) };
    // Descontos refeitos também vão para o banco, antes do evento que os refez.
    for (const x of [...refeitos, ev]) ouvintesDoRegistro.forEach((f) => f(x, comRegistro));
  }
  return ev;
}

// Outra aba/janela mexeu no cronômetro.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (ev) => {
    if (ev.key === CHAVE) fresco();
  });

export const cronometro = {
  /** Só um estudo por vez: não começa outro enquanto houver cronômetro (rodando ou pausado). */
  iniciar(cfg: Pick<EstadoCronometro, 'plano_id' | 'disciplina_id' | 'assunto_id' | 'materia' | 'tipo'>): boolean {
    if (fresco()) return false;
    gravar({ ...cfg, iniciadoEm: new Date().toISOString(), rodandoDesde: Date.now(), acumuladoMs: 0, diario: [] }, { tipo: 'iniciou' });
    return true;
  },
  /** `origem`: de onde veio o toque (barra, advogando...), só para o registro. */
  pausar(origem?: string) {
    fresco();
    if (!atual?.rodandoDesde) return;
    const agora = Date.now();
    gravar(
      { ...atual, acumuladoMs: atual.acumuladoMs + (agora - atual.rodandoDesde), rodandoDesde: null, pausadoEm: agora, refeicao: null, concluindo: false },
      { tipo: 'pausou', origem },
    );
  },
  /** Concluir: para o relógio enquanto a pessoa preenche o resumo (não conta como pausa para o mentor). */
  pausarParaConcluir() {
    // Já no resumo (toque repetido, recarga): não esquece como o relógio estava antes.
    fresco();
    if (!atual || atual.concluindo) return;
    const agora = Date.now();
    const acumuladoMs = atual.acumuladoMs + (atual.rodandoDesde ? agora - atual.rodandoDesde : 0);
    gravar(
      {
        ...atual,
        acumuladoMs,
        rodandoDesde: null,
        pausadoEm: atual.rodandoDesde ? agora : (atual.pausadoEm ?? agora),
        concluindo: true,
        voltarRodando: !!atual.rodandoDesde,
      },
      { tipo: 'concluindo' },
    );
  },
  /**
   * Voltar do resumo sem salvar: o relógio fica como estava antes do Concluir. Rodava: volta a contar de onde parou.
   * Estava pausado (ou na refeição): continua pausado, na mesma pausa (o mentor conta a pausa desde o começo dela).
   */
  voltarDaConclusao() {
    fresco();
    if (!atual?.concluindo) return;
    if (atual.voltarRodando)
      gravar({ ...atual, rodandoDesde: Date.now(), pausadoEm: null, refeicao: null, concluindo: false, voltarRodando: false }, { tipo: 'voltouDoResumo' });
    else gravar({ ...atual, concluindo: false, voltarRodando: false }, { tipo: 'voltouDoResumo' });
  },
  /** Pausa para almoço ou janta: o Mentor de foco não cobra até o fim do tempo combinado. */
  pausarParaRefeicao(tipo: 'almoco' | 'janta', minutos: number) {
    fresco();
    if (!atual?.rodandoDesde) return;
    const agora = Date.now();
    gravar(
      {
        ...atual,
        acumuladoMs: atual.acumuladoMs + (agora - atual.rodandoDesde),
        rodandoDesde: null,
        pausadoEm: agora,
        refeicao: { tipo, ate: agora + minutos * 60000 },
        concluindo: false,
      },
      { tipo: 'refeicao', origem: `${tipo === 'almoco' ? 'almoço' : 'janta'}, ${minutos} min` },
    );
  },
  retomar(origem?: string) {
    fresco();
    if (!atual || atual.rodandoDesde) return;
    gravar({ ...atual, rodandoDesde: Date.now(), pausadoEm: null, refeicao: null, concluindo: false, voltarRodando: false }, { tipo: 'retomou', origem });
  },
  /**
   * Tira do tempo contado (ex.: os minutos fora do app); nunca deixa negativo. Fica no registro e pode ser
   * devolvido (`devolver`) até a sessão ser salva. Devolve o desconto anotado (com quanto saiu de fato).
   */
  descontar(ms: number, origem: string): { id: string; ms: number; antesSeg: number; depoisSeg: number } | null {
    fresco();
    if (!atual || ms <= 0) return null;
    const agora = Date.now();
    const antesMs = atual.acumuladoMs + (atual.rodandoDesde ? agora - atual.rodandoDesde : 0);
    const total = Math.max(0, antesMs - ms);
    const ev = gravar(
      { ...atual, acumuladoMs: total, rodandoDesde: atual.rodandoDesde ? agora : null },
      { tipo: 'descontou', antesSeg: Math.floor(antesMs / 1000), ms: antesMs - total, pedidoMs: ms, origem },
    );
    return ev ? { id: ev.id, ms: antesMs - total, antesSeg: ev.antesSeg!, depoisSeg: ev.seg } : null;
  },
  /** Devolve um desconto do registro (uma vez só). Devolve quanto voltou (ms); 0 se já tinha voltado ou não existe. */
  devolver(idDoDesconto: string, origem?: string): number {
    fresco();
    if (!atual) return 0;
    const d = descontosAtivos(atual.diario).find((x) => x.id === idDoDesconto);
    if (!d?.ms) return 0;
    const antesSeg = decorridoSeg(atual);
    gravar({ ...atual, acumuladoMs: atual.acumuladoMs + d.ms }, { tipo: 'devolveu', antesSeg, ms: d.ms, ref: d.id, origem });
    return d.ms;
  },
  /** Estado atual, fora do React (para os ouvintes de saída e volta do app). */
  estado(): EstadoCronometro | null {
    return atual;
  },
  /** A sessão foi salva com `duracaoSeg`: o cronômetro acaba (o registro guarda o que foi gravado). */
  salvou(duracaoSeg: number) {
    fresco();
    if (!atual) return;
    gravar(null, { tipo: 'salvou', ms: duracaoSeg * 1000 });
  },
  descartar() {
    gravar(null, fresco() ? { tipo: 'descartou' } : undefined);
  },
};

/** Para o envio ao servidor (src/lib/cronometroServidor.ts): cada evento anotado, com o estado já com o registro. */
export function ouvirRegistro(f: (ev: EventoCronometro, e: EstadoCronometro) => void): () => void {
  ouvintesDoRegistro.add(f);
  return () => ouvintesDoRegistro.delete(f);
}

/** Última vez que alguma janela do app estava à vista com o cronômetro aberto (null: não se sabe). */
export function ultimaVezNaTela(): number | null {
  try {
    const v = Number(localStorage.getItem(CHAVE_VISTO));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

// Saída e volta do app ficam no registro (com o mentor ligado ou não), e a janela à vista marca presença,
// para a saída de uma janela não contar o tempo em que a pessoa estudava em outra (PWA e aba ao mesmo tempo).
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    const e = fresco();
    if (e) gravar(e, { tipo: document.visibilityState === 'hidden' ? 'saiuDoApp' : 'voltouAoApp' });
  });
  // Depois de os módulos carregarem (o envio ao servidor já está ouvindo). Num cronômetro começado antes do
  // registro, esta primeira anotação também refaz os descontos do mentor (`registroDe`).
  setTimeout(() => {
    const e = fresco();
    if (e) gravar(e, { tipo: 'abriuOApp' });
  }, 0);
  setInterval(() => {
    if (!atual || document.visibilityState !== 'visible') return;
    try {
      localStorage.setItem(CHAVE_VISTO, String(Date.now()));
    } catch {
      /* sem armazenamento: o mentor mede a saída só por esta janela */
    }
  }, 15000);
}

export function decorridoSeg(e: EstadoCronometro, agora = Date.now()): number {
  return Math.floor((e.acumuladoMs + (e.rodandoDesde ? agora - e.rodandoDesde : 0)) / 1000);
}

export function useCronometro(): EstadoCronometro | null {
  return useSyncExternalStore(
    (f) => {
      ouvintes.add(f);
      return () => ouvintes.delete(f);
    },
    () => atual,
  );
}

/** Segundos decorridos, atualizados a cada segundo enquanto roda. */
export function useDecorrido(e: EstadoCronometro | null): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!e?.rodandoDesde) return;
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, [e?.rodandoDesde]);
  return e ? decorridoSeg(e) : 0;
}
