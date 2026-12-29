import { NOME_MONITOR, NOME_MONITOR_CAP } from '../lib/questoes';
import type { Interpretacao, Rascunho } from '../lib/rascunhoQuestao';
import { separarTexto } from '../lib/textoLivre';

/** Embaixo do campo único: como o app leu o texto, ou o aviso de que o Monitor vai separar. */
export function PreviaQuestao({ i, r, aoMudar }: { i: Interpretacao; r: Rascunho; aoMudar: (p: Partial<Rascunho>) => void }) {
  if (!r.texto.trim()) return null;
  if (!i.separada)
    return (
      <div className="qst-previa">
        <p role="status">Pode cadastrar assim. {NOME_MONITOR_CAP} separa o enunciado e as alternativas quando comentar.</p>
        {r.deixarParaOMonitor && separarTexto(r.texto).segura && (
          <button type="button" className="link" onClick={() => aoMudar({ deixarParaOMonitor: false })}>
            Quero ver a separação do app
          </button>
        )}
      </div>
    );
  return (
    <div className="qst-previa separada">
      <h3 role="status">Separei assim</h3>
      <p className="qst-enunciado">{i.enunciado}</p>
      <ul className="qst-alternativas">
        {i.alternativas.map((a) => (
          <li key={a.letra}>
            <span className="qst-letra">{a.letra}</span>
            <span className="qst-alt-texto">{a.texto}</span>
          </li>
        ))}
      </ul>
      {/* Certo ou Errado escolhido no botão: é ela quem disse, não há separação para desfazer. */}
      {r.formato !== 'certo_errado' && (
        <button
          type="button"
          className="link"
          // O C e o E de certo ou errado não são as alternativas C e E.
          onClick={() => aoMudar({ deixarParaOMonitor: true, ...(i.formato === 'certo_errado' ? { marcada: '', gabarito: '' } : {}) })}
        >
          Separou errado? Deixe para {NOME_MONITOR}
        </button>
      )}
    </div>
  );
}
