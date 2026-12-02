// Registro do cronômetro no banco (tabela cronometro_eventos, migração 0009): o dono confere uma reclamação
// ("zerou o tempo") vendo o que aconteceu no aparelho da pessoa, sem depender da memória dela.
// Cada evento entra numa fila no aparelho e sobe quando dá (com conta, rede e a tabela). Sem a tabela
// (migração ainda não aplicada), a fila espera até 1000 eventos e sobe na primeira abertura depois.
import { supabase } from './backend';
import { ouvirRegistro, type EstadoCronometro } from './cronometro';
import type { EventoCronometro } from './diarioCronometro';

const CHAVE_FILA = 'revisemais:cronometro-envio';
const LIMITE_FILA = 1000;
const LOTE = 200;

export interface LinhaEvento {
  id: string;
  sessao: string;
  materia: string;
  em: string;
  tipo: string;
  seg: number;
  rodando: boolean;
  antes_seg: number | null;
  ms: number | null;
  pedido_ms: number | null;
  origem: string | null;
  ref: string | null;
  aparelho: string;
  versao: string;
}

function aparelho(): string {
  try {
    const instalado = matchMedia('(display-mode: standalone)').matches ? 'app instalado' : 'navegador';
    return `${instalado} · ${navigator.userAgent}`.slice(0, 300);
  } catch {
    return '';
  }
}

export function linhaDoEvento(ev: EventoCronometro, e: EstadoCronometro, versao: string, quem = aparelho()): LinhaEvento {
  return {
    id: ev.id,
    sessao: e.iniciadoEm,
    materia: e.materia,
    em: new Date(ev.em).toISOString(),
    tipo: ev.tipo,
    seg: ev.seg,
    rodando: ev.rodando,
    antes_seg: ev.antesSeg ?? null,
    ms: ev.ms != null ? Math.round(ev.ms) : null,
    pedido_ms: ev.pedidoMs != null ? Math.round(ev.pedidoMs) : null,
    origem: ev.origem ?? null,
    ref: ev.ref ?? null,
    aparelho: quem,
    versao,
  };
}

function lerFila(): LinhaEvento[] {
  try {
    return JSON.parse(localStorage.getItem(CHAVE_FILA) ?? '[]');
  } catch {
    return [];
  }
}

function gravarFila(l: LinhaEvento[]) {
  try {
    if (l.length) localStorage.setItem(CHAVE_FILA, JSON.stringify(l.slice(-LIMITE_FILA)));
    else localStorage.removeItem(CHAVE_FILA);
  } catch {
    /* sem armazenamento: o evento fica só no registro da tela */
  }
}

let semTabela = false;
let enviando = false;
let espera: ReturnType<typeof setTimeout> | null = null;

function agendar(ms = 2000) {
  if (espera) clearTimeout(espera);
  espera = setTimeout(() => void enviar(), ms);
}

async function enviar(): Promise<void> {
  if (!supabase || semTabela || enviando) return;
  const fila = lerFila();
  if (!fila.length) return;
  enviando = true;
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return; // sem conta: espera o login
    const lote = fila.slice(0, LOTE);
    // O id é do evento: reenviar (duas abas, rede que caiu no meio) não duplica.
    const { error } = await supabase.from('cronometro_eventos').upsert(lote, { onConflict: 'id', ignoreDuplicates: true });
    if (error) {
      if (/relation .* does not exist|schema cache|Could not find the table/i.test(error.message)) semTabela = true;
      return;
    }
    const foram = new Set(lote.map((l) => l.id));
    const resto = lerFila().filter((l) => !foram.has(l.id));
    gravarFila(resto);
    if (resto.length) agendar(500);
  } catch {
    /* sem rede: tenta no próximo evento ou na próxima abertura */
  } finally {
    enviando = false;
  }
}

let ligado = false;
/** Liga o envio (uma vez, ao abrir o app). No modo local (sem Supabase) o registro fica só na tela. */
export function iniciarEnvioDoCronometro(versao: string) {
  if (ligado || !supabase) return;
  ligado = true;
  ouvirRegistro((ev, e) => {
    gravarFila([...lerFila(), linhaDoEvento(ev, e, versao)]);
    // Saindo do app: tenta já (o celular pode congelar a página); senão, junta alguns eventos antes de enviar.
    agendar(ev.tipo === 'saiuDoApp' ? 0 : 2000);
  });
  agendar(3000);
}
