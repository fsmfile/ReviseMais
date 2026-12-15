import { describe, expect, it } from 'vitest';
import { lerChegadaDoLink, MSG_LINK_VENCIDO } from './linkDeSenha';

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
  it('a mensagem do aviso', () => {
    expect(MSG_LINK_VENCIDO).toBe('Este link venceu ou já foi usado. Peça um link novo.');
  });
});
