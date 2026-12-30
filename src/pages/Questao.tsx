import { useEffect, useState } from 'react';
import { href, ir } from '../lib/rota';
import { AVISO_IA, DO_MONITOR, aguardaSeparacao, estadoDe, lerComentarioMonitor, NOME_MONITOR, NOME_MONITOR_CAP, type ComentarioMonitor, type Questao as TQuestao, type RespostaPergunta } from '../lib/questoes';
import { excluirQuestao, marcarLida, useQuestoes } from '../lib/questoesStore';
import { avisoDaCota, seloDaCota } from '../lib/cotaMonitor';
import { perguntaLiberada, perguntaNegada, situacaoDaQuestao, ultimaRevisao, type AlvoRevisao, type PedidoRevisao, type SituacaoDaQuestao } from '../lib/pedidosRevisao';
import { Fala } from '../components/Fala';
import { Rosto } from '../components/Rosto';
import { AvisoDoMonitor } from '../components/AvisoDoMonitor';
import { expressaoDoMonitor } from '../lib/mascote/expressoes';
import { dataCurta, esperamOMesSeguinte, PedirRevisao, ResultadoMarcado, SeloEstado } from './Questoes';

const seguro = (url?: string) => (url && /^https?:\/\//i.test(url) ? url : undefined);

/** Dentro do cartão negado (da questão ou da pergunta): o estado da revisão, o recado do dono (como texto) e o botão. */
function RevisaoDoAlvo({ id, alvo, s, revisoes }: { id: string; alvo: AlvoRevisao; s: SituacaoDaQuestao; revisoes: PedidoRevisao[] }) {
  const temRevisao = !!ultimaRevisao(id, alvo, revisoes);
  return (
    <>
      {temRevisao && (
        <p className="qst-revisao-estado">
          <span className={`qst-selo ${s.classe}`}>{s.selo}</span>
        </p>
      )}
      {s.recado && <p className="qst-recado">Recado: {s.recado}</p>}
      {s.pedir === alvo && s.textoDoBotao && <PedirRevisao id={id} alvo={alvo} texto={s.textoDoBotao} />}
    </>
  );
}

export function Questao({ id }: { id: string }) {
  const { questoes, aprendizados, revisoes, podeRepetir, cota, carregando } = useQuestoes();
  const q = questoes.find((x) => x.id === id);
  const [apagando, setApagando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // Abrir a questão comentada tira a marca de "nova".
  useEffect(() => {
    if (q && estadoDe(q) === 'nova') void marcarLida(q.id);
  }, [q?.id, q?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (carregando && !q) return <div className="carregando">Carregando…</div>;
  if (!q)
    return (
      <div className="vazio">
        <h1>Questão não encontrada</h1>
        <a className="botao" href={href({ tela: 'questoes' })}>
          Voltar para Minhas questões
        </a>
      </div>
    );

  const meus = aprendizados.filter((a) => a.questoes.includes(q.id));
  const comentario = q.status === 'comentada' ? lerComentarioMonitor(q.comentario_monitor) : null;
  const s = situacaoDaQuestao(q, revisoes, podeRepetir);
  /** A cota do mês, só quando esta questão passou dela. */
  const espera = esperamOMesSeguinte(questoes, revisoes, cota).has(q.id) ? cota : null;
  const apagar = async () => {
    try {
      await excluirQuestao(q.id);
      ir({ tela: 'questoes' });
    } catch {
      setErro('Não consegui apagar. Tente de novo.');
    }
  };

  return (
    <div className="pagina-questoes pagina-questao">
      <p>
        <a href={href({ tela: 'questoes' })}>← Minhas questões</a>
      </p>
      <div className="painel-topo">
        <h1>{q.materia}</h1>
        <SeloEstado q={q} revisoes={revisoes} podeRepetir={podeRepetir} espera={espera} />
      </div>
      <p className="suave pequeno">
        {[q.banca, q.prova].filter(Boolean).join(' · ')}
        {(q.banca || q.prova) && ' · '}cadastrada em {dataCurta(q.criada_em)}
        {q.protocolo && (
          <>
            {' · '}
            <span className="qst-protocolo">{q.protocolo}</span>
          </>
        )}
      </p>

      <section className="cartao">
        <h2>Questão</h2>
        <p className="qst-enunciado">{q.enunciado}</p>
        {q.status === 'pendente' && aguardaSeparacao(q) && (
          <p className="qst-previa">{NOME_MONITOR_CAP} vai separar o enunciado e as alternativas quando comentar.</p>
        )}
        <ul className="qst-alternativas">
          {q.alternativas.map((a) => {
            const certa = a.letra === q.gabarito;
            const marcou = a.letra === q.marcada;
            return (
              <li key={a.letra} className={`${certa ? 'certa' : ''} ${marcou && !certa ? 'errada' : ''}`}>
                <span className="qst-letra">{a.letra}</span>
                <span className="qst-alt-texto">{a.texto}</span>
                <span className="qst-alt-marca">
                  {certa && <strong className="qst-acertou">Resposta certa</strong>}
                  {marcou && <span className={certa ? 'qst-acertou' : 'qst-errou'}>{certa ? ' · você marcou' : 'Você marcou'}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        <p>
          <ResultadoMarcado q={q} />
        </p>
        {!q.marcada && <p className="suave pequeno">Você não disse o que marcou.</p>}
        {q.texto_livre && q.texto_livre.trim() !== q.enunciado.trim() && (
          <details className="qst-original">
            <summary>Ver o texto que você escreveu</summary>
            <p className="qst-texto">{q.texto_livre}</p>
          </details>
        )}
      </section>

      <section className="cartao">
        <h2>O que você estudou e aprendeu</h2>
        {q.comentario ? <p className="qst-texto">{q.comentario}</p> : <p className="suave">Você não escreveu nada aqui.</p>}
        {q.status === 'pendente' && (
          <div className="acoes">
            {s.editavel && (
              <a className="botao secundario" href={href({ tela: 'questao-editar', id: q.id })}>
                Editar
              </a>
            )}
            {apagando ? (
              <>
                <button className="perigo" onClick={apagar}>
                  Apagar de vez
                </button>
                <button className="secundario" onClick={() => setApagando(false)}>
                  Cancelar
                </button>
              </>
            ) : (
              <button className="secundario" onClick={() => setApagando(true)}>
                Apagar
              </button>
            )}
          </div>
        )}
        {erro && <p className="erro-texto">{erro}</p>}
      </section>

      {q.pergunta && (
        <section className="cartao qst-pergunta">
          <h2>Sua pergunta</h2>
          <p className="qst-texto">{q.pergunta}</p>
          {q.status === 'pendente' && !espera && <p className="suave pequeno">{NOME_MONITOR_CAP} responde junto com o comentário da questão.</p>}
          {comentario?.resposta_pergunta && <RespostaDaPergunta r={comentario.resposta_pergunta} />}
          {q.status === 'nao_comentada' && <p className="suave pequeno">{NOME_MONITOR_CAP} não respondeu, porque a questão não é de estudo.</p>}
          {comentario?.pergunta_fora_do_estudo && !perguntaLiberada(q.id, revisoes) && (
            <p className="suave pequeno">Esta pergunta não é sobre estudo, então {NOME_MONITOR} não respondeu.</p>
          )}
          {q.status === 'comentada' && comentario && !comentario.resposta_pergunta && !comentario.pergunta_fora_do_estudo && (
            <p className="suave pequeno">{NOME_MONITOR_CAP} não respondeu a esta pergunta. Ela será retomada na próxima rodada.</p>
          )}
          {q.status === 'comentada' && perguntaNegada(q.comentario_monitor) && <RevisaoDoAlvo id={q.id} alvo="pergunta" s={s} revisoes={revisoes} />}
        </section>
      )}

      {espera ? (
        <section className="cartao qst-aguardando">
          <h2>{seloDaCota(espera)}</h2>
          <p>
            {avisoDaCota(espera)}
            {s.editavel && ' Você ainda pode editar.'}
          </p>
        </section>
      ) : q.status === 'pendente' ? (
        <section className="cartao qst-aguardando">
          <h2>Aguardando {NOME_MONITOR}</h2>
          <p>
            {NOME_MONITOR_CAP} passa pelas questões de tempos em tempos, confere a resposta nas fontes oficiais e comenta o que você escreveu. Quando comentar,
            a marca <strong>nova</strong> aparece na lista.{s.editavel && ' Até lá você ainda pode editar.'}
          </p>
          <AvisoDoMonitor />
        </section>
      ) : q.status === 'nao_comentada' ? (
        <section className="cartao qst-negada">
          <h2>Comentário {DO_MONITOR}</h2>
          <p className="suave">Isto não parece uma questão de estudo, então {NOME_MONITOR} não comentou.</p>
          <RevisaoDoAlvo id={q.id} alvo="questao" s={s} revisoes={revisoes} />
        </section>
      ) : comentario ? (
        <ComentarioDoMonitor c={comentario} q={q} />
      ) : (
        <section className="cartao">
          <h2>Comentário {DO_MONITOR}</h2>
          <p className="suave">Não consegui ler este comentário. Ele será refeito na próxima rodada.</p>
        </section>
      )}

      {meus.length > 0 && (
        <section className="cartao">
          <h2>O que você aprendeu com esta questão</h2>
          <ul className="qst-aprendizados sem-cartao">
            {meus.map((a) => (
              <li key={a.id}>
                <p>{a.texto}</p>
                {a.fonte && <p className="pequeno suave">Fonte: {a.fonte}</p>}
              </li>
            ))}
          </ul>
          <a href={href({ tela: 'caderno' })}>Ver meu caderno</a>
        </section>
      )}
    </div>
  );
}

function ComentarioDoMonitor({ c, q }: { c: ComentarioMonitor; q: TQuestao }) {
  const { questoes } = useQuestoes();
  const ro = c.resposta_oficial;
  const eu = c.sobre_o_que_voce_escreveu;
  return (
    <section className="cartao qst-monitor" aria-label={`Comentário ${DO_MONITOR}`}>
      <header className="qst-cabeca">
        <Rosto papel="monitor" expressao={expressaoDoMonitor('comentou')} tamanho={48} />
        <div>
          <h2>Comentário {DO_MONITOR}</h2>
          <p className="qst-ia pequeno">
            Comentário {DO_MONITOR} · {AVISO_IA}
            {q.comentada_em && <> · {dataCurta(q.comentada_em)}</>}
          </p>
        </div>
      </header>

      <div className={`qst-conferencia ${ro.confere === true ? 'ok' : ro.confere === false ? 'diferente' : 'duvida'}`}>
        {ro.confere === true && c.gabarito_do_monitor && (
          <p>
            <strong>Você não informou a resposta certa.</strong> {NOME_MONITOR_CAP} encontrou {ro.letra}.
          </p>
        )}
        {ro.confere === true && !c.gabarito_do_monitor && (
          <p>
            <strong>A resposta certa confere com as fontes</strong>
            {ro.letra && <> ({ro.letra})</>}.
          </p>
        )}
        {ro.confere === false && (
          <p>
            <strong>Atenção: a resposta que você informou não bate com as fontes.</strong>
            {ro.letra && <> {NOME_MONITOR_CAP} encontrou {ro.letra}.</>} Veja a explicação e confira o gabarito oficial da prova (pode ter havido anulação ou recurso).
          </p>
        )}
        {ro.confere === 'duvida' && (
          <p>
            <strong>{NOME_MONITOR_CAP} não conseguiu fechar a resposta com segurança.</strong> Confira o gabarito oficial da prova.
          </p>
        )}
        {ro.observacao && <p>{ro.observacao}</p>}
      </div>

      {c.alternativas.length > 0 && (
        <>
          <h3>Alternativa por alternativa</h3>
          <ul className="qst-explica">
            {c.alternativas.map((a) => (
              <li key={a.letra} className={a.correta ? 'certa' : ''}>
                <span className="qst-letra">{a.letra}</span>
                <span>
                  <strong>{a.correta ? 'Correta. ' : 'Errada. '}</strong>
                  {a.explicacao}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {(eu.acertou.length > 0 || eu.ajustar.length > 0 || eu.faltou.length > 0) && (
        <>
          <h3>Sobre o que você escreveu</h3>
          <Bloco titulo="O que está certo" itens={eu.acertou} classe="ok" />
          <Bloco titulo="O que ajustar" itens={eu.ajustar} classe="ajustar" />
          <Bloco titulo="O que faltou" itens={eu.faltou} classe="faltou" />
        </>
      )}

      {c.complemento.length > 0 && (
        <>
          <h3>Para completar</h3>
          <ul className="qst-itens">
            {c.complemento.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
        </>
      )}

      {c.parecidas.some((p) => questoes.some((x) => x.id === p.questao_id)) && (
        <>
          <h3>Parecidas, entre as suas</h3>
          <ul className="qst-itens">
            {c.parecidas
              .filter((p) => questoes.some((x) => x.id === p.questao_id))
              .map((p) => {
                const o = questoes.find((x) => x.id === p.questao_id)!;
                return (
                  <li key={p.questao_id}>
                    <a href={href({ tela: 'questao', id: o.id })}>{o.enunciado.slice(0, 80)}…</a> {p.motivo && <span className="suave">({p.motivo})</span>}
                  </li>
                );
              })}
          </ul>
        </>
      )}

      {c.duvida && (
        <p className="qst-duvida">
          <strong>Ponto em dúvida:</strong> {c.duvida}
        </p>
      )}

      <h3>Fontes conferidas</h3>
      <ul className="qst-itens qst-fontes">
        {c.fontes.map((f, i) => (
          <li key={i}>
            {seguro(f.url) ? (
              <a href={seguro(f.url)} target="_blank" rel="noreferrer noopener">
                {f.referencia}
              </a>
            ) : (
              f.referencia
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function RespostaDaPergunta({ r }: { r: RespostaPergunta }) {
  return (
    <div className="qst-resposta">
      <h3>Resposta {DO_MONITOR}</h3>
      <Fala papel="monitor" expressao={expressaoDoMonitor(r.relacionada ? 'respostaRelacionada' : 'respostaForaDoAssunto')}>
        {!r.relacionada && (
          <p className="qst-fora">
            <strong>Este ponto é de outro assunto e não aparece nesta questão.</strong> {r.por_que}
          </p>
        )}
        {r.relacionada && r.por_que && <p className="suave">{r.por_que}</p>}
        <p className="qst-texto">{r.resposta}</p>
      </Fala>
      {r.fontes && r.fontes.length > 0 && (
        <ul className="qst-itens qst-fontes">
          {r.fontes.map((f, i) => (
            <li key={i}>
              {seguro(f.url) ? (
                <a href={seguro(f.url)} target="_blank" rel="noreferrer noopener">
                  {f.referencia}
                </a>
              ) : (
                f.referencia
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="qst-ia pequeno">{AVISO_IA}</p>
    </div>
  );
}

function Bloco({ titulo, itens, classe }: { titulo: string; itens: string[]; classe: string }) {
  if (!itens.length) return null;
  return (
    <div className={`qst-bloco ${classe}`}>
      <strong>{titulo}</strong>
      <ul className="qst-itens">
        {itens.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}
