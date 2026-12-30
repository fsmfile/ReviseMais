import { useMemo, useRef, useState } from 'react';
import { Icone } from '../components/Icone';
import { href } from '../lib/rota';
import { Rosto } from '../components/Rosto';
import { acertou, agruparPorMateria, estadoDe, NOME_MONITOR, NOME_MONITOR_CAP, type Questao } from '../lib/questoes';
import { linhaDaCota, passouDaCota, seloDaCota, type CotaDoMonitor } from '../lib/cotaMonitor';
import { questaoNegada, situacaoDaQuestao, type AlvoRevisao, type PedidoRevisao } from '../lib/pedidosRevisao';
import { anotarAprendizado, excluirAprendizado, pedirRevisao, useQuestoes } from '../lib/questoesStore';

const fmtData = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
export const dataCurta = (iso: string) => fmtData.format(new Date(iso));

export function Abas({ ativa }: { ativa: 'questoes' | 'caderno' }) {
  const { novas, aprendizados } = useQuestoes();
  return (
    <nav className="qst-abas" aria-label="Minhas questões">
      <a href={href({ tela: 'questoes' })} className={ativa === 'questoes' ? 'ativa' : ''} aria-current={ativa === 'questoes' ? 'page' : undefined}>
        Questões
        {novas > 0 && <span className="contador">{novas}</span>}
      </a>
      <a href={href({ tela: 'caderno' })} className={ativa === 'caderno' ? 'ativa' : ''} aria-current={ativa === 'caderno' ? 'page' : undefined}>
        Meu caderno
        {aprendizados.length > 0 && <span className="qst-qtd">{aprendizados.length}</span>}
      </a>
    </nav>
  );
}

/** As pendentes que ficam para o mês seguinte pela cota do plano (a mesma conta que o Monitor faz no PC). Vazio sem limite. */
export function esperamOMesSeguinte(questoes: Questao[], revisoes: PedidoRevisao[], cota: CotaDoMonitor | null): Set<string> {
  const liberadas = new Set(revisoes.filter((r) => r.alvo === 'questao' && r.situacao === 'liberada' && !r.atendida_em).map((r) => r.questao_id));
  return passouDaCota(
    questoes.filter((q) => q.status === 'pendente').map((q) => ({ id: q.id, criada_em: q.criada_em, liberada: liberadas.has(q.id) })),
    cota,
  );
}

/** `espera`: a cota, só na questão que passou dela. */
export function SeloEstado({ q, revisoes, podeRepetir, espera }: { q: Pick<Questao, 'id' | 'status' | 'lida_em' | 'comentario_monitor'>; revisoes: PedidoRevisao[]; podeRepetir: boolean; espera: CotaDoMonitor | null }) {
  const s = situacaoDaQuestao(q, revisoes, podeRepetir);
  return <span className={`qst-selo ${s.classe}`}>{espera ? seloDaCota(espera) : s.selo}</span>;
}

/** Botão "Pedir revisão" (da questão ou da pergunta): desligado enquanto envia, com a mensagem embaixo dele. */
export function PedirRevisao({ id, alvo, texto, classe = '' }: { id: string; alvo: AlvoRevisao; texto: string; classe?: string }) {
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<string | null>(null);
  // Dois toques antes de a tela redesenhar o botão desligado: o segundo não faz nada.
  const enviandoAgora = useRef(false);
  const pedir = async () => {
    if (enviandoAgora.current) return;
    enviandoAgora.current = true;
    setEnviando(true);
    setMensagem(null);
    const m = await pedirRevisao(id, alvo);
    enviandoAgora.current = false;
    setMensagem(m);
    setEnviando(false);
  };
  return (
    <div className="qst-pedir">
      <button className={classe} onClick={pedir} disabled={enviando}>
        <Icone nome="historico" tamanho={16} /> {texto}
      </button>
      {mensagem && (
        <p className="erro-texto" role="alert">
          {mensagem}
        </p>
      )}
    </div>
  );
}

export function ResultadoMarcado({ q }: { q: Pick<Questao, 'marcada' | 'gabarito'> }) {
  const a = acertou(q);
  if (!q.gabarito) return <span className="suave pequeno">{q.marcada ? `Você marcou ${q.marcada} · resposta certa ainda não informada` : 'Resposta certa ainda não informada'}</span>;
  if (a === null) return <span className="suave pequeno">Resposta certa: {q.gabarito}</span>;
  return a ? <span className="qst-acertou">Você acertou ({q.gabarito})</span> : <span className="qst-errou">Você marcou {q.marcada} · certa: {q.gabarito}</span>;
}

function SemTabelas() {
  return (
    <div className="aviso-local">
      Para usar as questões, rode no Supabase o arquivo <code>supabase/migrations/0006_questoes.sql</code> (SQL Editor → Run).
    </div>
  );
}

export function Questoes() {
  const { questoes, revisoes, podeRepetir, cota, carregando, erro, semTabelas } = useQuestoes();
  const depois = useMemo(() => esperamOMesSeguinte(questoes, revisoes, cota), [questoes, revisoes, cota]);
  const semComentarios = !!cota && cota.garantidas + cota.bonus === 0;
  const [filtro, setFiltro] = useState<'todas' | 'aguardando' | 'comentadas' | 'negadas'>('todas');
  const visiveis = useMemo(
    () =>
      questoes.filter((q) =>
        filtro === 'todas' ? true : filtro === 'aguardando' ? q.status === 'pendente' : filtro === 'negadas' ? questaoNegada(q) : q.status === 'comentada',
      ),
    [questoes, filtro],
  );
  const aguardando = questoes.filter((q) => q.status === 'pendente').length;
  const comentadas = questoes.filter((q) => q.status === 'comentada').length;
  const negadas = questoes.filter(questaoNegada).length;
  const rotulo = { todas: 'Todas', aguardando: `Aguardando (${aguardando})`, comentadas: `Comentadas (${comentadas})`, negadas: `Negadas (${negadas})` };

  return (
    <div className="pagina-questoes">
      <div className="painel-topo">
        <h1>Minhas questões</h1>
        <a className="botao" href={href({ tela: 'questao-nova' })}>
          <Icone nome="mais" tamanho={18} /> Cadastrar questão
        </a>
      </div>
      <Abas ativa="questoes" />
      {semTabelas && <SemTabelas />}
      {erro && (
        <p className="erro-texto" role="alert">
          {erro}
        </p>
      )}
      {cota && !carregando && <p className="suave pequeno">{linhaDaCota(cota)}</p>}
      {carregando ? (
        <div className="carregando">Carregando suas questões…</div>
      ) : !questoes.length ? (
        <section className="cartao qst-vazio">
          <div className="qst-vazio-topo">
            <Rosto papel="monitor" expressao="neutro" tamanho={48} />
            <h2>Sua primeira questão</h2>
          </div>
          <p>
            Fez um simulado e uma questão te ensinou algo? Cadastre aqui: o enunciado, as alternativas, o que você marcou, a resposta certa e o que você estudou
            sobre ela.
            {!semComentarios && (
              <>
                {' '}
                {NOME_MONITOR_CAP} (como o monitor da faculdade: ajuda, mas não é professor) confere a resposta nas fontes, comenta o que você escreveu e guarda o
                que você aprendeu no seu caderno.
              </>
            )}
          </p>
          {!semComentarios && (
            <p className="suave pequeno">O comentário não chega na hora: {NOME_MONITOR} passa pelas questões de tempos em tempos e avisa no celular quando comentar.</p>
          )}
          <a className="botao" href={href({ tela: 'questao-nova' })}>
            Cadastrar questão
          </a>
        </section>
      ) : (
        <>
          <div className="qst-filtros" role="group" aria-label="Filtrar">
            {(['todas', 'aguardando', 'comentadas', 'negadas'] as const).map((f) => (
              <button key={f} className={`chip ${filtro === f ? 'sel' : ''}`} onClick={() => setFiltro(f)} aria-pressed={filtro === f}>
                {rotulo[f]}
              </button>
            ))}
          </div>
          {!visiveis.length && <p className="suave">Nenhuma questão neste filtro.</p>}
          <ul className="qst-lista">
            {visiveis.map((q) => {
              const s = situacaoDaQuestao(q, revisoes, podeRepetir);
              return (
                // O botão fica fora do link do cartão (um <a> não leva botão dentro), na mesma <li>.
                <li key={q.id} className={s.pedir ? 'qst-com-acao' : undefined}>
                  <a className={`cartao qst-item ${estadoDe(q) === 'nova' ? 'nova' : ''}`} href={href({ tela: 'questao', id: q.id })}>
                    <span className="qst-item-topo">
                      <strong>
                        {estadoDe(q) === 'nova' && <Rosto papel="monitor" expressao="pensando" tamanho={28} className="qst-item-rosto" />}
                        <span>
                          {q.protocolo && <span className="qst-protocolo">{q.protocolo} · </span>}
                          {q.materia}
                        </span>
                      </strong>
                      <SeloEstado q={q} revisoes={revisoes} podeRepetir={podeRepetir} espera={depois.has(q.id) ? cota : null} />
                    </span>
                    <span className="qst-trecho">{q.enunciado}</span>
                    <span className="qst-item-pe suave pequeno">
                      <ResultadoMarcado q={q} />
                      <span>
                        {[q.banca, q.prova].filter(Boolean).join(' · ')}
                        {(q.banca || q.prova) && ' · '}
                        {dataCurta(q.criada_em)}
                      </span>
                    </span>
                  </a>
                  {s.pedir && s.textoDoBotao && <PedirRevisao id={q.id} alvo={s.pedir} texto={s.textoDoBotao} classe="secundario" />}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

export function Caderno() {
  const { aprendizados, questoes, carregando, semTabelas } = useQuestoes();
  const grupos = useMemo(() => agruparPorMateria(aprendizados), [aprendizados]);
  const materias = useMemo(() => [...new Set([...questoes.map((q) => q.materia), ...aprendizados.map((a) => a.materia)].filter(Boolean))].sort(), [questoes, aprendizados]);
  const [materia, setMateria] = useState('');
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState<string | null>(null);

  const anotar = async () => {
    if (!texto.trim()) return setErro('Escreva o que você aprendeu.');
    setErro(null);
    try {
      await anotarAprendizado(materia, texto);
      setTexto('');
    } catch {
      setErro('Não consegui guardar. Tente de novo.');
    }
  };

  return (
    <div className="pagina-questoes">
      <div className="painel-topo">
        <h1>Meu caderno</h1>
      </div>
      <Abas ativa="caderno" />
      {semTabelas && <SemTabelas />}
      <p className="suave">
        Aqui ficam as ideias curtas e exatas que você aprendeu. {NOME_MONITOR_CAP} acrescenta as que saem das suas questões, sem repetir o que já está aqui.
      </p>
      <section className="cartao qst-anotar">
        <h2>Anotar um aprendizado</h2>
        <label>
          Matéria
          <input list="qst-materias" value={materia} onChange={(e) => setMateria(e.target.value)} placeholder="ex.: Direito Constitucional" />
        </label>
        <datalist id="qst-materias">
          {materias.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <label>
          O que você aprendeu
          <textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Uma ideia curta e exata. ex.: O prazo do mandado de segurança é decadencial: 120 dias." />
        </label>
        {erro && <p className="erro-texto">{erro}</p>}
        <div className="acoes">
          <button onClick={anotar}>Guardar no caderno</button>
        </div>
      </section>
      {carregando ? (
        <div className="carregando">Carregando o caderno…</div>
      ) : !grupos.length ? (
        <p className="suave">O caderno está vazio. Cadastre uma questão ou anote o primeiro aprendizado acima.</p>
      ) : (
        grupos.map(([nome, lista]) => (
          <section key={nome} className="qst-grupo">
            <h2>
              {nome} <span className="qst-qtd">{lista.length}</span>
            </h2>
            <ul className="qst-aprendizados">
              {lista.map((a) => (
                <li key={a.id} className="cartao">
                  <p>{a.texto}</p>
                  <p className="pequeno suave qst-aprend-pe">
                    <span className={`qst-origem ${a.origem}`}>{a.origem === 'monitor' ? NOME_MONITOR_CAP : 'Você'}</span>
                    {a.fonte && <span>Fonte: {a.fonte}</span>}
                    {a.questoes[0] && questoes.some((q) => q.id === a.questoes[0]) && (
                      <a href={href({ tela: 'questao', id: a.questoes[0] })}>Ver a questão</a>
                    )}
                    <button className="link perigo" onClick={() => void excluirAprendizado(a.id)} aria-label="Apagar este aprendizado">
                      Apagar
                    </button>
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
