/** A Política de Privacidade é uma só para os três apps e mora no site do Tô Advogando (privacidade.html). */
export const URL_PRIVACIDADE = 'https://toadvogando.com.br/privacidade';

/** Na mesma aba de propósito: o "Voltar" da página volta pelo histórico, e numa aba nova ele abriria o Tô Advogando. */
export function LinkPrivacidade() {
  return (
    <a className="link-privacidade" href={URL_PRIVACIDADE}>
      Política de Privacidade
    </a>
  );
}
