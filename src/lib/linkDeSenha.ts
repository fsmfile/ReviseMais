/**
 * Arquivo compartilhado: EstudeMais `src/lib/linkDeSenha.ts` e Tô Advogando `src/link-de-senha.ts` (AdvogandoGame). Mude nos dois.
 * Puro: não toca em `location`, `history` nem `sessionStorage`. Quem chama passa o `location.hash` e as funções do Supabase.
 */

export type ChegadaDoLink = 'nova_senha' | 'link_vencido' | null;

export const MSG_LINK_VENCIDO = 'Este link venceu ou já foi usado. Peça um link novo.';

/** O token_hash do link da administração: hexadecimal minúsculo (o Supabase manda 56 letras). */
const TOKEN_HASH = /^[0-9a-f]{40,128}$/;

const lerHash = (hash: string) => new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

/**
 * O token do link de nova senha que a administração gera (`<app>#token_hash=…&type=recovery`), ou null. Abrir o link não gasta o
 * token (o # nunca vai ao servidor, nem na prévia do WhatsApp): ele só é usado quando a pessoa toca em "Salvar a nova senha".
 */
export function tokenDoLink(hash: string): string | null {
  const p = lerHash(hash);
  const token = p.get('token_hash');
  return p.get('type') === 'recovery' && token !== null && TOKEN_HASH.test(token) ? token : null;
}

/** Lê o hash do endereço (com ou sem o `#`) e diz se a pessoa chegou por um link de nova senha ou por um link vencido. */
export function lerChegadaDoLink(hash: string): ChegadaDoLink {
  const p = lerHash(hash);
  if (p.get('type') === 'recovery' && (p.get('access_token') || tokenDoLink(hash))) return 'nova_senha';
  if (p.get('error_code') === 'otp_expired' || p.get('error') === 'access_denied') return 'link_vencido';
  return null;
}

/** Um erro do Supabase, como o supabase-js devolve (só o que as telas usam). */
export interface ErroDoAuth {
  name?: string;
  message: string;
  code?: string;
}

/** Como terminou o "Salvar a nova senha". `vencido`: o link venceu ou já foi usado, e nenhuma senha foi mandada. */
export type FimDaNovaSenha = { fim: 'feito' } | { fim: 'vencido' } | { fim: 'erro'; erro: ErroDoAuth };

/**
 * O "Salvar a nova senha", depois de as caixas conferidas. Com o token do link da administração, primeiro `verificar` (o verifyOtp,
 * que gasta o link e cria a sessão da pessoa). Deu certo ou não, o token é esquecido: um link gasto ou vencido não vale de novo. Só a
 * falta de rede (`AuthRetryableFetchError`: o pedido não chegou) guarda o token, para tentar de novo. Link vencido: nenhuma senha é
 * mandada. Depois, `trocar` (o updateUser com a senha nova). Sem token (o link do "Esqueci a senha", ou o toque seguinte a um
 * verificar que deu certo), só `trocar`.
 */
export async function salvarNovaSenha(p: {
  token: string | null;
  verificar: (token_hash: string) => Promise<{ sessao: boolean; erro: ErroDoAuth | null }>;
  trocar: () => Promise<ErroDoAuth | null>;
  esquecerToken: () => void;
}): Promise<FimDaNovaSenha> {
  if (p.token !== null) {
    const v = await p.verificar(p.token);
    if (v.erro?.name === 'AuthRetryableFetchError') return { fim: 'erro', erro: v.erro };
    p.esquecerToken();
    if (v.erro || !v.sessao) return { fim: 'vencido' };
  }
  const erro = await p.trocar();
  return erro ? { fim: 'erro', erro } : { fim: 'feito' };
}
