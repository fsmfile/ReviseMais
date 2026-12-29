// O que o aplicar precisa para um problema num arquivo não travar o Monitor (docs/MONITOR.md):
//   - arquivo estragado sai do caminho, renomeado para .invalido (nunca apagado);
//   - enquanto um arquivo é gravado, há uma marca de mesmo nome em monitor/aplicando/. Se o aplicar parar no meio (limite de tempo,
//     rede, PC desligado), a marca fica, e rodar de novo completa os aprendizados e o aviso sem repetir nada.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lit } from './api.ts';

/** O `--retomar` só pega marca parada há mais que isto: antes, o aplicar que a fez ainda pode estar rodando (limite de 10 min). */
export const RETOMAR_DEPOIS_MS = 10 * 60_000;
/** Depois de tantas vezes, o `--retomar` desiste; o arquivo fica, e o próximo `aplicar --todos` ainda tenta. */
export const MAX_VEZES = 5;

export interface Andamento {
  /** Quantas vezes o arquivo começou a ser gravado. */
  vezes: number;
  /** Questões deste arquivo cujo aviso no celular já saiu. */
  avisadas: string[];
}

const PASTA = join('monitor', 'aplicando');

/** A marca do arquivo, ou null se ele nunca foi começado. */
export function lerAndamento(nome: string): Andamento | null {
  if (!existsSync(join(PASTA, nome))) return null;
  try {
    const a = JSON.parse(readFileSync(join(PASTA, nome), 'utf8')) as Partial<Andamento>;
    return { vezes: Number(a.vezes) || 1, avisadas: Array.isArray(a.avisadas) ? a.avisadas : [] };
  } catch {
    return { vezes: 1, avisadas: [] }; // marca cortada ao meio: o arquivo foi começado mesmo assim
  }
}

export function gravarAndamento(nome: string, andamento: Andamento): void {
  mkdirSync(PASTA, { recursive: true });
  writeFileSync(join(PASTA, nome), JSON.stringify(andamento));
}

export const apagarAndamento = (nome: string): void => rmSync(join(PASTA, nome), { force: true });

/** Os arquivos de comentários que ficaram pela metade e já podem ser tentados de novo. */
export function paraRetomar(agora = Date.now()): string[] {
  if (!existsSync(PASTA)) return [];
  return readdirSync(PASTA).flatMap((nome) => {
    const arquivo = join('monitor', 'comentarios', nome);
    if (!existsSync(arquivo)) {
      apagarAndamento(nome);
      return [];
    }
    const parada = agora - statSync(join(PASTA, nome)).mtimeMs;
    return parada >= RETOMAR_DEPOIS_MS && lerAndamento(nome)!.vezes < MAX_VEZES ? [arquivo] : [];
  });
}

/** Tira o arquivo do caminho sem apagar, e devolve o nome novo. */
export function separarEstragado(arquivo: string): string {
  let destino = `${arquivo}.invalido`;
  if (existsSync(destino)) destino = `${arquivo}.${Date.now()}.invalido`;
  renameSync(arquivo, destino);
  return destino;
}

const daPessoa = (questao_id: string, user_id: string) =>
  `select lida_em from public.questoes where id = ${lit(questao_id)} and user_id = ${lit(user_id)} and status = 'comentada'`;

/** A questão já tem exatamente este comentário? (Foi gravada por uma execução que parou no meio.) */
export const sqlJaGravada = (questao_id: string, user_id: string, comentario: Record<string, unknown>): string =>
  `${daPessoa(questao_id, user_id)} and comentario_monitor = ${lit(comentario)}::jsonb`;

/** O mesmo, no modo só a pergunta. */
export const sqlJaRespondida = (questao_id: string, user_id: string, resposta: unknown): string =>
  `${daPessoa(questao_id, user_id)} and comentario_monitor->'resposta_pergunta' = ${lit(resposta)}::jsonb`;
