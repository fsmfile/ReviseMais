// Sair do EstudeMais não pode derrubar o login da pessoa no Tô Advogando nem no Vade: a conta é uma só, e o padrão do Supabase derruba todos.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const arquivos = (pasta: string): string[] =>
  readdirSync(pasta).flatMap((n) => {
    const p = join(pasta, n);
    return statSync(p).isDirectory() ? arquivos(p) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [p] : [];
  });

describe('todo "sair" é só deste app', () => {
  it('nenhum arquivo chama signOut sem scope: local', () => {
    const chamadas = arquivos('src').flatMap((p) => [...readFileSync(p, 'utf8').matchAll(/\.signOut\(([^)]*)\)/g)].map((m) => `${p.replace(/\\/g, '/')}: ${m[1]}`));
    expect(chamadas.length).toBeGreaterThan(0);
    expect(chamadas.filter((c) => !/scope: 'local'/.test(c))).toEqual([]);
  });
});
