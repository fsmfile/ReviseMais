import { useRef, useState } from 'react';
import { supabase } from '../lib/backend';
import { conferirSenhas, MARCADOR_NOVA_SENHA, mensagemDaSenha } from '../lib/novaSenha';

/** Tela de quem chegou pelo link de nova senha (gerado pela administração ou por "Esqueci a senha"). */
export function NovaSenha({ email, aoTerminar }: { email?: string; aoTerminar: () => void }) {
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState(false);
  // O estado só atualiza no próximo ciclo: o ref segura o toque duplo.
  const emEnvio = useRef(false);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emEnvio.current || !supabase) return;
    const problema = conferirSenhas(nova, repetida);
    if (problema) return setErro(problema);
    setErro(null);
    emEnvio.current = true;
    setEnviando(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: nova });
      if (error) return setErro(mensagemDaSenha(error));
      sessionStorage.removeItem(MARCADOR_NOVA_SENHA);
      setFeito(true);
    } catch (x) {
      setErro(mensagemDaSenha({ message: x instanceof Error ? x.message : String(x) }));
    } finally {
      emEnvio.current = false;
      setEnviando(false);
    }
  };

  if (feito)
    return (
      <div className="tela-login">
        <div className="cartao">
          <h1>Nova senha</h1>
          <p className="ok-texto" role="status">
            {mensagemDaSenha(null)}
          </p>
          <button type="button" onClick={aoTerminar}>
            Continuar
          </button>
        </div>
      </div>
    );

  return (
    <div className="tela-login">
      <form className="cartao" onSubmit={salvar}>
        <h1>Nova senha</h1>
        <p className="suave">Você entrou pelo link de nova senha. Escolha a senha nova da sua conta (ela vale também no Tô Advogando).</p>
        {email && <p className="pequeno suave">{email}</p>}
        <label>
          Nova senha (mínimo 6 caracteres)
          <input type="password" autoComplete="new-password" required value={nova} onChange={(e) => setNova(e.target.value)} />
        </label>
        <label>
          Repita a nova senha
          <input type="password" autoComplete="new-password" required value={repetida} onChange={(e) => setRepetida(e.target.value)} />
        </label>
        {erro && (
          <p className="erro-texto" role="alert">
            {erro}
          </p>
        )}
        <button type="submit" disabled={enviando}>
          {enviando ? 'Salvando…' : 'Salvar a nova senha'}
        </button>
        <p className="pequeno">
          <button type="button" className="link" onClick={aoTerminar}>
            Agora não
          </button>
        </p>
      </form>
    </div>
  );
}
