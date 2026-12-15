import type { ChegadaDoLink } from './linkDeSenha';

/** Marcador de aba (sem dado nenhum): segura a tela Nova senha se a página recarregar sozinha. */
export const MARCADOR_NOVA_SENHA = 'nova-senha';

const MIN_SENHA = 6;

/** Nada é aparado: espaço faz parte da senha. */
export function conferirSenhas(nova: string, repetida: string): string | null {
  if (nova.length < MIN_SENHA) return `A senha precisa ter pelo menos ${MIN_SENHA} caracteres.`;
  if (nova !== repetida) return 'As duas senhas não são iguais.';
  return null;
}

export function mensagemDaSenha(erro: { message: string; code?: string } | null): string {
  if (!erro) return 'Senha alterada.';
  const m = (erro.message ?? '').toLowerCase();
  const c = erro.code ?? '';
  if (c === 'same_password' || m.includes('different from the old')) return 'A nova senha precisa ser diferente da antiga.';
  if (c === 'weak_password' || m.includes('at least')) return `A senha precisa ter pelo menos ${MIN_SENHA} caracteres.`;
  if (c === 'session_not_found' || c === 'reauthentication_needed' || m.includes('session missing') || m.includes('not authenticated'))
    return 'O link venceu. Peça um link novo.';
  if (m.includes('fetch') || m.includes('network')) return 'Sem conexão com o servidor. Verifique a internet.';
  return `Não deu certo: ${erro.message}`;
}

/**
 * Qual tela abre. `comLink`: chegou pelo link da administração (`#token_hash=…`) e ainda não salvou nem saiu: a tela Nova senha abre
 * mesmo sem sessão, porque o link só é usado no "Salvar a nova senha".
 */
export function telaDaConta(p: {
  modoLocal: boolean;
  sessao: boolean | undefined;
  recuperando: boolean;
  comLink?: boolean;
}): 'carregando' | 'login' | 'nova_senha' | 'app' {
  if (p.modoLocal) return 'app';
  if (p.sessao === undefined) return 'carregando';
  if (p.comLink) return 'nova_senha';
  if (!p.sessao) return 'login';
  return p.recuperando ? 'nova_senha' : 'app';
}

/**
 * O aviso de link vencido sai ao entrar de verdade (`SIGNED_IN` sem sessão antes) e ao sair. O Supabase também manda `SIGNED_IN`
 * quando só recupera a sessão que já havia (voltar à aba, por exemplo): aí o aviso fica.
 */
export function avisoSaiNoEvento(evento: string, haviaSessao: boolean): boolean {
  return evento === 'SIGNED_OUT' || (evento === 'SIGNED_IN' && !haviaSessao);
}

export function recuperandoNoInicio(chegada: ChegadaDoLink, marcador: string | null): boolean {
  return chegada === 'nova_senha' || (chegada === null && marcador === '1');
}
