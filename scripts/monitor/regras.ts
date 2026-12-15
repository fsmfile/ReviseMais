// As regras do Monitor que o PC lê do banco (tabela adm_regras, chaves monitor.*; a tela "Regras" da administração).
// Valor que o banco não entrega (ou entrega fora do limite) cai no último valor lido (monitor/regras.json) e depois no padrão.
import { sql } from './api.ts';
import { PADRAO_MONITOR, type RegrasMonitor } from './fila.ts';
import { lerRegras, type Definicao, type Leitura, type Valores } from './regras-pc.ts';

export type ChaveMonitor = 'monitor.ocioso_min' | 'monitor.espera_falha_min' | 'monitor.tentativas_max' | 'monitor.questoes_por_lote';

// Mesmos limites da migração 009 do Tô Advogando. Os padrões são os valores de hoje (PADRAO_MONITOR).
export const REGRAS_MONITOR: Record<ChaveMonitor, Definicao> = {
  'monitor.ocioso_min': { padrao: PADRAO_MONITOR.ociosoMin, minimo: 5, maximo: 1440 },
  'monitor.espera_falha_min': { padrao: PADRAO_MONITOR.esperaMin, minimo: 5, maximo: 1440 },
  'monitor.tentativas_max': { padrao: PADRAO_MONITOR.tentativas, minimo: 1, maximo: 10 },
  'monitor.questoes_por_lote': { padrao: PADRAO_MONITOR.porLote, minimo: 1, maximo: 20 },
};

/** Onde o último valor lido fica (dentro da pasta monitor/, que não vai para o git). */
export const ARQ_REGRAS = 'monitor/regras.json';

export function regrasDoMonitor(v: Valores<ChaveMonitor>): RegrasMonitor {
  return {
    ociosoMin: v['monitor.ocioso_min'] ?? PADRAO_MONITOR.ociosoMin,
    esperaMin: v['monitor.espera_falha_min'] ?? PADRAO_MONITOR.esperaMin,
    tentativas: v['monitor.tentativas_max'] ?? PADRAO_MONITOR.tentativas,
    porLote: v['monitor.questoes_por_lote'] ?? PADRAO_MONITOR.porLote,
  };
}

const consultarBanco = () => sql<{ chave: string; valor: unknown }>(`select chave, valor from public.adm_regras where chave like 'monitor.%'`);

export async function lerRegrasDoMonitor(
  consultar: () => Promise<{ chave: string; valor: unknown }[]> = consultarBanco,
): Promise<{ regras: RegrasMonitor; origem: Leitura<ChaveMonitor>['origem']; problemas: string[] }> {
  const l = await lerRegras(REGRAS_MONITOR, consultar, ARQ_REGRAS);
  return { regras: regrasDoMonitor(l.valores), origem: l.origem, problemas: l.problemas };
}
