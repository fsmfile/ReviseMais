import { useRef, useState } from 'react';
import { esquecerTokenDoLink, supabase, tirarLinkDoEndereco, tokenDoLinkAtual } from '../lib/backend';
import { MSG_LINK_VENCIDO, salvarNovaSenha } from '../lib/linkDeSenha';
import { conferirSenhas, MARCADOR_NOVA_SENHA, mensagemDaSenha } from '../lib/novaSenha';

/**
 * Tela de quem chegou pelo link de nova senha (gerado pela administração ou por "Esqueci a senha"). Pelo link da administração, o
 * link só é usado no "Salvar a nova senha" (verifyOtp). Link vencido sem login: o aviso e "Ir para o login" (sem sessão, nenhuma
 * senha pode ser salva).
 */
export function NovaSenha({ email, comSessao, aoTerminar }: { email?: string; comSessao: boolean; aoTerminar: () => void }) {
  const [nova, setNova] = useState('');
  const [repetida, setRepetida] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [feito, setFeito] = useState(false);
  const [vencido, setVencido] = useState(false);
  // O estado só atualiza no próximo ciclo: o ref segura o toque duplo.
  const emEnvio = useRef(false);
  const semComoSalvar = vencido && !comSessao;

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    const sb = supabase;
    if (emEnvio.current || !sb || semComoSalvar) return;
    const problema = conferirSenhas(nova, repetida);
    if (problema) return setErro(problema);
    setErro(null);
    emEnvio.current = true;
    setEnviando(true);
    try {
      const fim = await salvarNovaSenha({
        token: tokenDoLinkAtual(),
        verificar: async (token_hash) => {
          const { data, error } = await sb.auth.verifyOtp({ token_hash, type: 'recovery' });
          return { sessao: !!data.session, erro: error };
        },
        trocar: async () => (await sb.auth.updateUser({ password: nova })).error,
        esquecerToken: esquecerTokenDoLink,
      });
      if (fim.fim === 'vencido') {
        tirarLinkDoEndereco();
        setVencido(true);
        return setErro(MSG_LINK_VENCIDO);
      }
      if (fim.fim === 'erro') return setErro(mensagemDaSenha(fim.erro));
      sessionStorage.removeItem(MARCADOR_NOVA_SENHA);
      tirarLinkDoEndereco();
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
        <button type="submit" disabled={enviando || semComoSalvar}>
          {enviando ? 'Salvando…' : 'Salvar a nova senha'}
        </button>
        <p className="pequeno">
          <button type="button" className="link" onClick={aoTerminar}>
            {semComoSalvar ? 'Ir para o login' : 'Agora não'}
          </button>
        </p>
      </form>
    </div>
  );
}
