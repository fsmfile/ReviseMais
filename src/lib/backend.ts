import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Dados, Tabela } from './types';
import { lerChegadaDoLink, tokenDoLink } from './linkDeSenha';
import { MARCADOR_NOVA_SENHA } from './novaSenha';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Build de manutenção (VITE_MANUTENCAO=1): o app só mostra o aviso e não fala com o banco. */
export const emManutencao = import.meta.env.VITE_MANUTENCAO === '1';

/**
 * Como a pessoa chegou: pelo link de nova senha, por um link vencido ou de outro jeito. Lido do endereço aqui,
 * **antes** do createClient, porque o Supabase limpa o `#...` ao processar o link.
 */
export const chegadaDoLink = lerChegadaDoLink(typeof location === 'undefined' ? '' : location.hash);
/**
 * O token do link de nova senha que a administração gera (`#token_hash=…&type=recovery`), só em memória: nunca é guardado nem
 * impresso. Abrir a página não o usa (o Supabase ignora esse #, sem access_token nem error); só o "Salvar a nova senha" o usa. O # fica
 * no endereço até a senha ser salva ou a pessoa sair da tela Nova senha: assim a recarga (versão nova do app) reabre a tela sem
 * guardar nada.
 */
let tokenDoLinkDeSenha = tokenDoLink(typeof location === 'undefined' ? '' : location.hash);
if (typeof sessionStorage !== 'undefined' && typeof history !== 'undefined') {
  if (chegadaDoLink === 'nova_senha' && tokenDoLinkDeSenha === null) {
    // Link do "Esqueci a senha": só o marcador, nunca o token. O hash fica: o Supabase precisa dele.
    sessionStorage.setItem(MARCADOR_NOVA_SENHA, '1');
  } else if (chegadaDoLink === 'link_vencido') {
    sessionStorage.removeItem(MARCADOR_NOVA_SENHA);
    // O aviso não pode voltar ao recarregar e a rota não deve ver o `#error=...`.
    history.replaceState(history.state, '', location.pathname + location.search);
  }
}

/** Chegou pelo link da administração e ainda não salvou nem saiu. */
export const temLinkDeSenha = () => tokenDoLinkDeSenha !== null;
/** O token, para o verifyOtp do "Salvar a nova senha" (e só para ele). */
export const tokenDoLinkAtual = () => tokenDoLinkDeSenha;
/** O verifyOtp respondeu: o token não vale mais (o link foi gasto ou venceu). */
export function esquecerTokenDoLink(): void {
  tokenDoLinkDeSenha = null;
}
/** Tira do endereço o # do link da administração (só ele: uma rota do app fica). */
export function tirarLinkDoEndereco(): void {
  if (tokenDoLink(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
}
/** Saiu da tela Nova senha: o token é esquecido e sai do endereço. Se não foi usado, o link continua sem uso até vencer. */
export function esquecerLinkDeSenha(): void {
  esquecerTokenDoLink();
  tirarLinkDoEndereco();
}

export const supabase: SupabaseClient | null = url && chave && !emManutencao ? createClient(url, chave) : null;
export const supabaseChave = chave ?? '';
export const modoLocal = !supabase;
export const supabaseUrl = url ?? '';

type Linha = { id: string } & Record<string, unknown>;

export interface Backend {
  carregar(): Promise<Dados>;
  inserir(tabela: Tabela, linhas: Linha[]): Promise<void>;
  atualizar(tabela: Tabela, id: string, patch: Record<string, unknown>): Promise<void>;
  excluir(tabela: Tabela, ids: string[]): Promise<void>;
  /** `nome`: nome do arquivo na pasta da pessoa (padrão: o id do plano, que é o edital). */
  enviarPdf(planoId: string, arquivo: File, nome?: string): Promise<string | null>;
  urlPdf(caminho: string): Promise<string | null>;
  excluirPdf(caminho: string): Promise<void>;
}

const TABELAS: Tabela[] = ['planos', 'disciplinas', 'assuntos', 'estudos', 'revisoes', 'sessoes', 'assuntos_distintos'];

/** Tabelas criadas em migrações posteriores: se ainda não existirem no Supabase, o app funciona sem elas. */
const OPCIONAIS = new Set<Tabela>(['sessoes', 'assuntos_distintos']);
export const tabelasFaltando = new Set<Tabela>();
/** Mesclar assuntos precisa da migração 0007 (coluna assuntos.mesclado_em e tabela assuntos_distintos, criadas juntas). */
export function mesclagemDisponivel(faltando: ReadonlySet<string> = tabelasFaltando): boolean {
  return !faltando.has('assuntos_distintos');
}
/** Colunas de migrações posteriores que ainda não existem no Supabase (ex.: 'encerrado_em', da 0011). */
export const colunasFaltando = new Set<string>();
/** Encerrar concurso precisa da migração 0011 (colunas encerrado_em, resultado e revisoes_guardadas em planos). */
export function encerramentoDisponivel(faltando: ReadonlySet<string> = colunasFaltando): boolean {
  return !faltando.has('encerrado_em');
}
const LOTE = 500;

function lotes<T>(l: T[], n = LOTE): T[][] {
  const r: T[][] = [];
  for (let i = 0; i < l.length; i += n) r.push(l.slice(i, i + n));
  return r;
}

function numeros<T>(tabela: Tabela, linhas: T[]): T[] {
  // numeric do Postgres chega como string
  if (tabela !== 'estudos' && tabela !== 'revisoes') return linhas;
  return linhas.map((l) => {
    const x = l as Record<string, unknown>;
    return { ...x, percentual: x.percentual == null ? null : Number(x.percentual) } as T;
  });
}

function backendSupabase(sb: SupabaseClient): Backend {
  const falhou = (e: { message: string } | null) => {
    if (e) throw new Error(e.message);
  };
  return {
    async carregar() {
      const dados = {} as Dados;
      for (const t of TABELAS) {
        const todas: unknown[] = [];
        // O Supabase devolve no máximo 1000 linhas por consulta: pagina.
        for (let de = 0; ; de += 1000) {
          const { data, error } = await sb.from(t).select('*').order('created_at').range(de, de + 999);
          if (error && OPCIONAIS.has(t)) {
            tabelasFaltando.add(t);
            break;
          }
          falhou(error);
          todas.push(...(data ?? []));
          if (!data || data.length < 1000) break;
        }
        (dados as unknown as Record<string, unknown[]>)[t] = numeros(t, todas);
      }
      // O select('*') traz a coluna mesmo vazia: sem ela, a migração 0011 não foi aplicada.
      if (dados.planos.length && !('encerrado_em' in dados.planos[0])) colunasFaltando.add('encerrado_em');
      return dados;
    },
    async inserir(t, linhas) {
      for (const l of lotes(linhas)) falhou((await sb.from(t).insert(l)).error);
    },
    async atualizar(t, id, patch) {
      falhou((await sb.from(t).update(patch).eq('id', id)).error);
    },
    async excluir(t, ids) {
      for (const l of lotes(ids, 200)) falhou((await sb.from(t).delete().in('id', l)).error);
    },
    async enviarPdf(planoId, arquivo, nome = planoId) {
      const { data } = await sb.auth.getUser();
      if (!data.user) return null;
      const ext = arquivo.type === 'application/pdf' || !arquivo.type ? 'pdf' : (arquivo.type.split('/')[1] ?? 'bin').replace('jpeg', 'jpg');
      const caminho = `${data.user.id}/${nome}.${ext}`;
      falhou((await sb.storage.from('editais').upload(caminho, arquivo, { upsert: true, contentType: arquivo.type || 'application/pdf' })).error);
      return caminho;
    },
    async urlPdf(caminho) {
      const { data, error } = await sb.storage.from('editais').createSignedUrl(caminho, 3600);
      falhou(error);
      return data?.signedUrl ?? null;
    },
    async excluirPdf(caminho) {
      await sb.storage.from('editais').remove([caminho]);
    },
  };
}

/** Modo local: guarda tudo no navegador (útil para testar antes de configurar o Supabase). */
function backendLocal(): Backend {
  const CHAVE = 'revisemais:dados';
  const ler = (): Dados => {
    try {
      const j = JSON.parse(localStorage.getItem(CHAVE) ?? 'null');
      if (j) return { sessoes: [], assuntos_distintos: [], ...j };
    } catch {
      /* ignora */
    }
    return { planos: [], disciplinas: [], assuntos: [], estudos: [], revisoes: [], sessoes: [], assuntos_distintos: [] };
  };
  const gravar = (d: Dados) => localStorage.setItem(CHAVE, JSON.stringify(d));
  const pdfs = new Map<string, string>();
  return {
    async carregar() {
      return ler();
    },
    async inserir(t, linhas) {
      const d = ler();
      (d[t] as unknown as Linha[]).push(...linhas);
      gravar(d);
    },
    async atualizar(t, id, patch) {
      const d = ler();
      (d as unknown as Record<string, Linha[]>)[t] = (d[t] as unknown as Linha[]).map((l) => (l.id === id ? { ...l, ...patch } : l));
      gravar(d);
    },
    async excluir(t, ids) {
      const d = ler();
      const s = new Set(ids);
      (d as unknown as Record<string, Linha[]>)[t] = (d[t] as unknown as Linha[]).filter((l) => !s.has(l.id));
      gravar(d);
    },
    async enviarPdf(planoId, arquivo, nome = planoId) {
      // No modo local o PDF fica disponível só nesta sessão do navegador.
      pdfs.set(nome, URL.createObjectURL(arquivo));
      return `local:${nome}`;
    },
    async urlPdf(caminho) {
      return pdfs.get(caminho.replace('local:', '')) ?? null;
    },
    async excluirPdf() {},
  };
}

export const backend: Backend = supabase ? backendSupabase(supabase) : backendLocal();

export function novoId(): string {
  return crypto.randomUUID();
}
