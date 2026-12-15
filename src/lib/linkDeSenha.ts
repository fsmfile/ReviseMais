/**
 * Arquivo compartilhado: EstudeMais `src/lib/linkDeSenha.ts` e Tô Advogando `src/link-de-senha.ts` (AdvogandoGame). Mude nos dois.
 * Puro: não toca em `location`, `history` nem `sessionStorage`. Quem chama passa o `location.hash`.
 */

export type ChegadaDoLink = 'nova_senha' | 'link_vencido' | null;

export const MSG_LINK_VENCIDO = 'Este link venceu ou já foi usado. Peça um link novo.';

/** Lê o hash do endereço (com ou sem o `#`) e diz se a pessoa chegou por um link de nova senha ou por um link vencido. */
export function lerChegadaDoLink(hash: string): ChegadaDoLink {
  const p = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  if (p.get('type') === 'recovery' && p.get('access_token')) return 'nova_senha';
  if (p.get('error_code') === 'otp_expired' || p.get('error') === 'access_denied') return 'link_vencido';
  return null;
}
