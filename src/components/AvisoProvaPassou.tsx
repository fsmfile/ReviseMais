import { useState } from 'react';
import { encerramentoDisponivel } from '../lib/backend';
import { planosAtivos, provaPassou } from '../lib/concursos';
import { formatarData, hoje, somarDias } from '../lib/datas';
import { useDados } from '../lib/store';
import type { Plano } from '../lib/types';
import { EncerrarConcurso } from './EncerrarConcurso';
import { Fala } from './Fala';

const CHAVE = 'revisemais:encerrar-depois';
const DIAS_DE_SILENCIO = 7;

/** Plano -> até que dia não perguntar de novo ("Agora não"). */
function lerAdiados(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CHAVE) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

/**
 * Na tela Hoje, o Mentor pergunta se pode encerrar o concurso cuja prova já passou (um por vez).
 * "Agora não" cala a pergunta desse plano por uma semana; o botão continua no plano e em "Editar plano".
 */
export function AvisoProvaPassou() {
  const { dados } = useDados();
  const [adiados, setAdiados] = useState(lerAdiados);
  const [encerrando, setEncerrando] = useState<Plano | null>(null);
  const ref = hoje();
  const plano = encerramentoDisponivel() ? planosAtivos(dados.planos).find((p) => provaPassou(p, ref) && !(adiados[p.id] > ref)) : undefined;

  const depois = (id: string) => {
    const novo = { ...adiados, [id]: somarDias(ref, DIAS_DE_SILENCIO) };
    localStorage.setItem(CHAVE, JSON.stringify(novo));
    setAdiados(novo);
  };

  return (
    <>
      {plano && (
        <section className="cartao aviso-repetidos aviso-prova-passou" role="status">
          <Fala papel="mentor" expressao="feliz">
            <p>
              A prova de <strong>{plano.nome}</strong> foi em {formatarData(plano.data_prova)}. Já fez? Posso encerrar o concurso: ele sai das abas,
              as revisões dele param e eu guardo como você estudou e como se saiu.
            </p>
          </Fala>
          <div className="acoes">
            <button onClick={() => setEncerrando(plano)}>Encerrar concurso</button>
            <button className="fantasma" onClick={() => depois(plano.id)}>
              Agora não
            </button>
          </div>
        </section>
      )}
      {encerrando && <EncerrarConcurso plano={encerrando} aoFechar={() => setEncerrando(null)} />}
    </>
  );
}
