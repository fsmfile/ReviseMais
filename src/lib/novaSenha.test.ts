import { describe, expect, it } from 'vitest';
import { avisoSaiNoEvento, conferirSenhas, MARCADOR_NOVA_SENHA, mensagemDaSenha, recuperandoNoInicio, telaDaConta } from './novaSenha';

describe('conferirSenhas', () => {
  it('menos de 6 caracteres', () => {
    expect(conferirSenhas('12345', '12345')).toBe('A senha precisa ter pelo menos 6 caracteres.');
    expect(conferirSenhas('', '')).toBe('A senha precisa ter pelo menos 6 caracteres.');
  });
  it('diferentes', () => {
    expect(conferirSenhas('senha-nova', 'senha-nova2')).toBe('As duas senhas não são iguais.');
  });
  it('certas', () => {
    expect(conferirSenhas('123456', '123456')).toBeNull();
  });
  it('nada é aparado', () => {
    expect(conferirSenhas('12345 ', '12345 ')).toBeNull();
    expect(conferirSenhas('      ', '      ')).toBeNull();
    expect(conferirSenhas('abcdef', 'abcdef ')).toBe('As duas senhas não são iguais.');
  });
});

describe('mensagemDaSenha', () => {
  it('sucesso', () => expect(mensagemDaSenha(null)).toBe('Senha alterada.'));
  it('igual à antiga', () => {
    const m = 'A nova senha precisa ser diferente da antiga.';
    expect(mensagemDaSenha({ message: 'x', code: 'same_password' })).toBe(m);
    expect(mensagemDaSenha({ message: 'New password should be different from the old password.' })).toBe(m);
  });
  it('fraca', () => {
    const m = 'A senha precisa ter pelo menos 6 caracteres.';
    expect(mensagemDaSenha({ message: 'x', code: 'weak_password' })).toBe(m);
    expect(mensagemDaSenha({ message: 'Password should be at least 6 characters.' })).toBe(m);
  });
  it('link venceu', () => {
    const m = 'O link venceu. Peça um link novo.';
    expect(mensagemDaSenha({ message: 'x', code: 'session_not_found' })).toBe(m);
    expect(mensagemDaSenha({ message: 'x', code: 'reauthentication_needed' })).toBe(m);
    expect(mensagemDaSenha({ message: 'Auth session missing!' })).toBe(m);
    expect(mensagemDaSenha({ message: 'User not authenticated' })).toBe(m);
  });
  it('sem rede', () => {
    const m = 'Sem conexão com o servidor. Verifique a internet.';
    expect(mensagemDaSenha({ message: 'Failed to fetch' })).toBe(m);
    expect(mensagemDaSenha({ message: 'Network request failed' })).toBe(m);
  });
  it('outro erro', () => {
    expect(mensagemDaSenha({ message: 'Algo estranho' })).toBe('Não deu certo: Algo estranho');
  });
});

describe('telaDaConta', () => {
  it('carregando', () => expect(telaDaConta({ modoLocal: false, sessao: undefined, recuperando: false })).toBe('carregando'));
  it('sem sessão: login', () => expect(telaDaConta({ modoLocal: false, sessao: false, recuperando: false })).toBe('login'));
  it('sem sessão, mesmo recuperando: login', () => expect(telaDaConta({ modoLocal: false, sessao: false, recuperando: true })).toBe('login'));
  it('sessão recuperando: nova senha', () => expect(telaDaConta({ modoLocal: false, sessao: true, recuperando: true })).toBe('nova_senha'));
  it('sessão normal: app', () => expect(telaDaConta({ modoLocal: false, sessao: true, recuperando: false })).toBe('app'));
  it('modo local: app', () => {
    expect(telaDaConta({ modoLocal: true, sessao: false, recuperando: false })).toBe('app');
    expect(telaDaConta({ modoLocal: true, sessao: undefined, recuperando: true })).toBe('app');
  });
  it('link da administração (token_hash): nova senha mesmo sem sessão', () => {
    expect(telaDaConta({ modoLocal: false, sessao: false, recuperando: false, comLink: true })).toBe('nova_senha');
    expect(telaDaConta({ modoLocal: false, sessao: true, recuperando: false, comLink: true })).toBe('nova_senha');
  });
  it('link da administração: carregando enquanto a sessão não é lida; no modo local, o app', () => {
    expect(telaDaConta({ modoLocal: false, sessao: undefined, recuperando: false, comLink: true })).toBe('carregando');
    expect(telaDaConta({ modoLocal: true, sessao: false, recuperando: false, comLink: true })).toBe('app');
  });
  it('sem o link, nada muda', () => {
    expect(telaDaConta({ modoLocal: false, sessao: false, recuperando: false, comLink: false })).toBe('login');
    expect(telaDaConta({ modoLocal: false, sessao: true, recuperando: false, comLink: false })).toBe('app');
  });
});

describe('avisoSaiNoEvento (o aviso de link vencido)', () => {
  it('sai ao entrar de verdade (não havia sessão) e ao sair', () => {
    expect(avisoSaiNoEvento('SIGNED_IN', false)).toBe(true);
    expect(avisoSaiNoEvento('SIGNED_OUT', true)).toBe(true);
    expect(avisoSaiNoEvento('SIGNED_OUT', false)).toBe(true);
  });
  it('fica quando o Supabase só recupera a sessão que já havia (voltar à aba, renovar o token)', () => {
    expect(avisoSaiNoEvento('SIGNED_IN', true)).toBe(false);
    expect(avisoSaiNoEvento('TOKEN_REFRESHED', true)).toBe(false);
    expect(avisoSaiNoEvento('INITIAL_SESSION', false)).toBe(false);
    expect(avisoSaiNoEvento('INITIAL_SESSION', true)).toBe(false);
    expect(avisoSaiNoEvento('USER_UPDATED', true)).toBe(false);
    expect(avisoSaiNoEvento('PASSWORD_RECOVERY', false)).toBe(false);
  });
});

describe('recuperandoNoInicio', () => {
  it('chegou pelo link', () => expect(recuperandoNoInicio('nova_senha', null)).toBe(true));
  it('recarregou com o marcador', () => expect(recuperandoNoInicio(null, '1')).toBe(true));
  it('nada', () => expect(recuperandoNoInicio(null, null)).toBe(false));
  it('link vencido ganha do marcador', () => expect(recuperandoNoInicio('link_vencido', '1')).toBe(false));
  it('o marcador', () => expect(MARCADOR_NOVA_SENHA).toBe('nova-senha'));
});
