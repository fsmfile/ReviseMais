import { describe, expect, it } from 'vitest';
import { lerChegadaDoLink, MSG_LINK_VENCIDO, salvarNovaSenha, tokenDoLink, type ErroDoAuth } from './linkDeSenha';

/** Um token_hash inventado: 56 letras hexadecimais minúsculas, como o do Supabase. */
const T = '0123456789abcdef'.repeat(3) + 'c0ffee00';

describe('lerChegadaDoLink', () => {
  it('link de nova senha', () => {
    expect(lerChegadaDoLink('#access_token=x&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery')).toBe('nova_senha');
  });
  it('sem o # também vale', () => {
    expect(lerChegadaDoLink('access_token=x&type=recovery')).toBe('nova_senha');
  });
  it('recovery sem access_token não é nova senha', () => {
    expect(lerChegadaDoLink('#type=recovery')).toBeNull();
  });
  it('outro tipo de link (cadastro) é ignorado', () => {
    expect(lerChegadaDoLink('#access_token=x&type=signup')).toBeNull();
  });
  it('link vencido (otp_expired)', () => {
    expect(
      lerChegadaDoLink('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'),
    ).toBe('link_vencido');
  });
  it('só error=access_denied também é link vencido', () => {
    expect(lerChegadaDoLink('#error=access_denied')).toBe('link_vencido');
  });
  it('rotas do app e vazio são null', () => {
    expect(lerChegadaDoLink('#/questao/abc')).toBeNull();
    expect(lerChegadaDoLink('#/hoje')).toBeNull();
    expect(lerChegadaDoLink('')).toBeNull();
  });
  it('o link da administração (token_hash) também é nova senha', () => {
    expect(lerChegadaDoLink(`#token_hash=${T}&type=recovery`)).toBe('nova_senha');
    expect(lerChegadaDoLink(`token_hash=${T}&type=recovery`)).toBe('nova_senha');
  });
  it('token_hash fora do formato ou sem type=recovery não é nova senha', () => {
    expect(lerChegadaDoLink(`#token_hash=${T}`)).toBeNull();
    expect(lerChegadaDoLink(`#token_hash=${T}&type=signup`)).toBeNull();
    expect(lerChegadaDoLink(`#token_hash=${T.toUpperCase()}&type=recovery`)).toBeNull();
    expect(lerChegadaDoLink('#token_hash=abc&type=recovery')).toBeNull();
  });
  it('a mensagem do aviso', () => {
    expect(MSG_LINK_VENCIDO).toBe('Este link venceu ou já foi usado. Peça um link novo.');
  });
});

describe('tokenDoLink', () => {
  it('o token_hash do link da administração, com ou sem o #, em qualquer ordem', () => {
    expect(tokenDoLink(`#token_hash=${T}&type=recovery`)).toBe(T);
    expect(tokenDoLink(`token_hash=${T}&type=recovery`)).toBe(T);
    expect(tokenDoLink(`#type=recovery&token_hash=${T}`)).toBe(T);
  });
  it('de 40 a 128 letras hexadecimais minúsculas', () => {
    expect(tokenDoLink(`#token_hash=${'a'.repeat(40)}&type=recovery`)).toBe('a'.repeat(40));
    expect(tokenDoLink(`#token_hash=${'f'.repeat(128)}&type=recovery`)).toBe('f'.repeat(128));
    expect(tokenDoLink(`#token_hash=${'a'.repeat(39)}&type=recovery`)).toBeNull();
    expect(tokenDoLink(`#token_hash=${'a'.repeat(129)}&type=recovery`)).toBeNull();
    expect(tokenDoLink(`#token_hash=${T.toUpperCase()}&type=recovery`)).toBeNull();
    expect(tokenDoLink(`#token_hash=${T.slice(0, -1)}g&type=recovery`)).toBeNull();
    expect(tokenDoLink('#token_hash=&type=recovery')).toBeNull();
  });
  it('sem type=recovery, ou outro link: null', () => {
    expect(tokenDoLink(`#token_hash=${T}`)).toBeNull();
    expect(tokenDoLink(`#token_hash=${T}&type=signup`)).toBeNull();
    expect(tokenDoLink('#access_token=x&type=recovery')).toBeNull();
    expect(tokenDoLink('#error=access_denied&error_code=otp_expired')).toBeNull();
    expect(tokenDoLink('#/hoje')).toBeNull();
    expect(tokenDoLink('')).toBeNull();
  });
});

describe('salvarNovaSenha', () => {
  const VENCIDO: ErroDoAuth = { name: 'AuthApiError', message: 'Email link is invalid or has expired', code: 'otp_expired' };
  const SEM_REDE: ErroDoAuth = { name: 'AuthRetryableFetchError', message: 'Failed to fetch' };
  const IGUAL: ErroDoAuth = { name: 'AuthApiError', message: 'New password should be different from the old password.', code: 'same_password' };
  /** O Supabase de mentira: anota a ordem do que foi chamado. */
  function falso(verificou: { sessao: boolean; erro: ErroDoAuth | null }, trocou: ErroDoAuth | null = null) {
    const passos: string[] = [];
    return {
      passos,
      p: (token: string | null) => ({
        token,
        verificar: async (t: string) => {
          passos.push(`verificar ${t === T ? 'T' : t}`);
          return verificou;
        },
        trocar: async () => {
          passos.push('trocar');
          return trocou;
        },
        esquecerToken: () => passos.push('esquecer'),
      }),
    };
  }

  it('sem token (o link do "Esqueci a senha"): só troca a senha', async () => {
    const f = falso({ sessao: true, erro: null });
    expect(await salvarNovaSenha(f.p(null))).toEqual({ fim: 'feito' });
    expect(f.passos).toEqual(['trocar']);
  });
  it('com token: verifica, esquece o token (o link foi gasto) e só então troca a senha', async () => {
    const f = falso({ sessao: true, erro: null });
    expect(await salvarNovaSenha(f.p(T))).toEqual({ fim: 'feito' });
    expect(f.passos).toEqual(['verificar T', 'esquecer', 'trocar']);
  });
  it('link vencido ou já usado: vencido, o token é esquecido e nenhuma senha é mandada', async () => {
    const f = falso({ sessao: false, erro: VENCIDO });
    expect(await salvarNovaSenha(f.p(T))).toEqual({ fim: 'vencido' });
    expect(f.passos).toEqual(['verificar T', 'esquecer']);
  });
  it('verificar sem erro mas sem sessão também é vencido, sem senha', async () => {
    const f = falso({ sessao: false, erro: null });
    expect(await salvarNovaSenha(f.p(T))).toEqual({ fim: 'vencido' });
    expect(f.passos).toEqual(['verificar T', 'esquecer']);
  });
  it('sem rede (o pedido não chegou): erro, o token fica para tentar de novo e nenhuma senha é mandada', async () => {
    const f = falso({ sessao: false, erro: SEM_REDE });
    expect(await salvarNovaSenha(f.p(T))).toEqual({ fim: 'erro', erro: SEM_REDE });
    expect(f.passos).toEqual(['verificar T']);
  });
  it('verificou e a troca falhou (senha igual): erro com o do Supabase; o token já foi esquecido, o próximo toque só troca', async () => {
    const f = falso({ sessao: true, erro: null }, IGUAL);
    expect(await salvarNovaSenha(f.p(T))).toEqual({ fim: 'erro', erro: IGUAL });
    expect(f.passos).toEqual(['verificar T', 'esquecer', 'trocar']);
    const g = falso({ sessao: true, erro: null });
    expect(await salvarNovaSenha(g.p(null))).toEqual({ fim: 'feito' });
    expect(g.passos).toEqual(['trocar']);
  });
});
