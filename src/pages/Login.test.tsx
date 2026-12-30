// A Política de Privacidade (uma só para os três apps) precisa estar à vista de quem cria a conta e de quem já entrou.
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const ENDERECO = 'https://toadvogando.com.br/privacidade';

describe('Política de Privacidade', () => {
  beforeAll(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {}, key: () => null, length: 0 });
  });

  it('a tela de entrar e criar conta tem o link', async () => {
    const { Login } = await import('./Login');
    expect(renderToStaticMarkup(<Login />)).toMatch(new RegExp(`<a[^>]*href="${ENDERECO}"[^>]*>Política de Privacidade</a>`));
  });

  it('o rodapé do menu, no PC e no celular, tem o link', () => {
    const app = readFileSync('src/App.tsx', 'utf8');
    expect(app.match(/<LinkPrivacidade \/>/g)).toHaveLength(2);
  });
});
