import { useEffect, useMemo, useRef, useState } from 'react';
import { lerInteiro } from '../components/Campos';
import { cronometro, useCronometro, useDecorrido, type EstadoCronometro } from '../lib/cronometro';
import { curtoRevisao, formatarData, hoje } from '../lib/datas';
import { href, ir } from '../lib/rota';
import { useDados, useIndices } from '../lib/store';
import { planosAtivos } from '../lib/concursos';
import { duracaoDoFormulario, formatarDuracao, relogio, TIPOS_ESTUDO } from '../lib/tempo';
import { descontosAtivos, textoDoEvento } from '../lib/diarioCronometro';
import type { TipoEstudo } from '../lib/types';
import { recadoDoMentor, montarContexto, nivelEfetivo, nomeDoCobrador, papelDoCobrador } from '../components/Mentor';
import { Rosto } from '../components/Rosto';
import { useEco } from '../lib/ecossistema';
import { useCatalogoAdvogando } from '../lib/advogando';
import { duracaoFalada, falar } from '../lib/foco/falas';
import { mudarConfig, NIVEIS, refeicaoDoHorario, REFEICOES, useConfigMentor } from '../lib/foco/mentor';

/** Escolha de plano → disciplina → assunto (opcional) e tipo de estudo. */
export interface Escolha {
  plano_id: string | null;
  disciplina_id: string | null;
  assunto_id: string | null;
  materiaLivre: string;
  tipo: TipoEstudo;
}

export function useEscolhaInicial(assuntoId?: string): Escolha {
  const { dados } = useDados();
  const { contexto } = useIndices();
  const c = assuntoId ? contexto(assuntoId) : null;
  if (c) return { plano_id: c.plano.id, disciplina_id: c.disciplina.id, assunto_id: c.assunto.id, materiaLivre: '', tipo: 'teoria' };
  const primeiro = planosAtivos(dados.planos)[0];
  return { plano_id: primeiro?.id ?? null, disciplina_id: null, assunto_id: null, materiaLivre: '', tipo: 'teoria' };
}

export function SeletorMateria({ valor, aoMudar }: { valor: Escolha; aoMudar: (e: Escolha) => void }) {
  const { dados } = useDados();
  // Concurso encerrado não aparece para escolher (só se já for o escolhido).
  const planos = dados.planos.filter((p) => !p.encerrado_em || p.id === valor.plano_id).sort((a, b) => a.ordem - b.ordem);
  const disciplinas = dados.disciplinas.filter((d) => d.plano_id === valor.plano_id).sort((a, b) => a.ordem - b.ordem);
  const assuntos = dados.assuntos.filter((a) => a.disciplina_id === valor.disciplina_id).sort((a, b) => a.ordem - b.ordem);
  return (
    <>
      <div className="grade-form">
        <label>
          Plano
          <select value={valor.plano_id ?? ''} onChange={(e) => aoMudar({ ...valor, plano_id: e.target.value || null, disciplina_id: null, assunto_id: null })}>
            <option value="">Sem plano</option>
            {planos.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>
        {valor.plano_id ? (
          <label>
            Matéria
            <select value={valor.disciplina_id ?? ''} onChange={(e) => aoMudar({ ...valor, disciplina_id: e.target.value || null, assunto_id: null })}>
              <option value="">Escolha…</option>
              {disciplinas.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.nome}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            Matéria
            <input placeholder="Ex.: Direito Civil" value={valor.materiaLivre} onChange={(e) => aoMudar({ ...valor, materiaLivre: e.target.value })} />
          </label>
        )}
      </div>
      {valor.disciplina_id && assuntos.length > 0 && (
        <label>
          Assunto (opcional)
          <select value={valor.assunto_id ?? ''} onChange={(e) => aoMudar({ ...valor, assunto_id: e.target.value || null })}>
            <option value="">Vários / não especificar</option>
            {assuntos.map((a) => (
              <option key={a.id} value={a.id}>
                {'  '.repeat(a.nivel - 1)}
                {a.codigo ? `${a.codigo} ` : ''}
                {a.nome.length > 90 ? a.nome.slice(0, 87) + '…' : a.nome}
              </option>
            ))}
          </select>
        </label>
      )}
      <fieldset className="tipos-estudo">
        <legend>Tipo de estudo</legend>
        {TIPOS_ESTUDO.map((t) => (
          <button type="button" key={t.tipo} className={`chip ${valor.tipo === t.tipo ? 'sel' : ''}`} aria-pressed={valor.tipo === t.tipo} onClick={() => aoMudar({ ...valor, tipo: t.tipo })}>
            {t.icone} {t.rotulo}
          </button>
        ))}
      </fieldset>
    </>
  );
}

function nomeMateria(e: Escolha, nomeDisc: (id: string) => string | undefined): string {
  return (e.disciplina_id && nomeDisc(e.disciplina_id)) || e.materiaLivre.trim();
}

/**
 * Dados finais de uma sessão (cronometrada ou manual): duração, questões e, se houver assunto,
 * opções de registrar o estudo (agenda revisões) ou concluir a revisão pendente.
 */
function FinalizarSessao({
  escolha,
  segundos,
  manual,
  aoSalvar,
  aoCancelar,
}: {
  escolha: Escolha;
  segundos: number;
  manual?: boolean;
  /** Recebe a duração gravada na sessão (s). */
  aoSalvar: (duracaoSeg: number) => void;
  aoCancelar?: () => void;
}) {
  const { acoes, executar } = useDados();
  const { disciplinas, revisoesPorAssunto, fonteEstudo, idEfetivo } = useIndices();
  const [data, setData] = useState(hoje());
  const inicial = duracaoDoFormulario(segundos);
  const [horas, setHoras] = useState(String(inicial.horas));
  const [minutos, setMinutos] = useState(String(inicial.minutos));
  // Com o resumo aberto o relógio ainda pode mudar (o mentor descontou ou devolveu o tempo fora):
  // a duração acompanha o relógio até a pessoa mexer nela.
  const mexeuNaDuracao = useRef(false);
  useEffect(() => {
    if (mexeuNaDuracao.current) return;
    const d = duracaoDoFormulario(segundos);
    setHoras(String(d.horas));
    setMinutos(String(d.minutos));
  }, [segundos]);
  // Salvar uma vez só: toque repetido (rede lenta) gravava a sessão duas vezes. Se um passo falhar,
  // tentar de novo refaz só o que faltou.
  const [salvando, setSalvando] = useState(false);
  const travado = useRef(false);
  const feito = useRef({ sessao: false, estudo: false, revisao: false });
  const [sessaoGravada, setSessaoGravada] = useState(false);
  const [questoes, setQuestoes] = useState('');
  const [acertos, setAcertos] = useState('');
  const [obs, setObs] = useState('');
  const temAssunto = !!escolha.assunto_id;
  const jaEstudado = temAssunto && !!fonteEstudo(escolha.assunto_id!);
  // Estudo compartilhado: se o assunto só foi estudado em outro plano, o ciclo de revisões é aquele.
  const alvo = temAssunto ? idEfetivo(escolha.assunto_id!) : undefined;
  const revPendente = temAssunto
    ? (revisoesPorAssunto.get(alvo!) ?? []).find((r) => !r.concluida_em && r.data_prevista <= hoje())
    : undefined;
  const [registrarEstudo, setRegistrarEstudo] = useState(
    temAssunto && !jaEstudado && ['teoria', 'videoaula', 'lei_seca', 'resumo'].includes(escolha.tipo),
  );
  const [concluirRev, setConcluirRev] = useState(!!revPendente && escolha.tipo !== 'teoria');
  const [erro, setErro] = useState('');
  const materia = nomeMateria(escolha, (id) => disciplinas.get(id)?.nome);

  const salvar = async () => {
    const dur = (lerInteiro(horas) ?? 0) * 3600 + (lerInteiro(minutos) ?? 0) * 60;
    if (dur <= 0) return setErro('Informe a duração.');
    if (!materia) return setErro('Informe a matéria.');
    const q = lerInteiro(questoes);
    const a = lerInteiro(acertos);
    if (q != null && a != null && a > q) return setErro('Acertos não pode ser maior que o nº de questões.');
    const pct = q && a != null ? Math.round((a / q) * 1000) / 10 : null;
    if (travado.current) return;
    travado.current = true;
    setSalvando(true);
    setErro('');
    const ok = await executar(async () => {
      if (!feito.current.sessao) {
        await acoes.criarSessao({
          plano_id: escolha.plano_id,
          disciplina_id: escolha.disciplina_id,
          assunto_id: escolha.assunto_id,
          materia,
          tipo: escolha.tipo,
          data,
          inicio: manual ? null : new Date(Date.now() - dur * 1000).toISOString(),
          duracao_seg: dur,
          questoes: q,
          acertos: a,
          observacao: obs.trim() || null,
        });
        feito.current.sessao = true;
        setSessaoGravada(true);
      }
      if (temAssunto && registrarEstudo && !feito.current.estudo) {
        await acoes.registrarEstudo({ assunto_id: alvo!, data, percentual: pct, questoes: q, observacao: obs.trim() || null, substituirPendentes: true });
        feito.current.estudo = true;
      }
      if (revPendente && concluirRev && !feito.current.revisao) {
        await acoes.concluirRevisao(revPendente.id, { concluida_em: data, percentual: pct, questoes: q });
        feito.current.revisao = true;
      }
      return true;
    });
    travado.current = false;
    setSalvando(false);
    if (ok) aoSalvar(dur);
    else setErro(feito.current.sessao ? 'A sessão foi salva, mas faltou uma parte. Toque em Salvar sessão de novo.' : 'Não foi possível salvar. Toque em Salvar sessão de novo.');
  };

  return (
    <div className="finalizar">
      <div className="grade-form">
        <label>
          Data
          <input type="date" value={data} max={hoje()} onChange={(e) => setData(e.target.value)} />
        </label>
        <label>
          Horas
          <input
            inputMode="numeric"
            value={horas}
            onChange={(e) => {
              mexeuNaDuracao.current = true;
              setHoras(e.target.value.replace(/\D/g, ''));
            }}
          />
        </label>
        <label>
          Minutos
          <input
            inputMode="numeric"
            value={minutos}
            onChange={(e) => {
              mexeuNaDuracao.current = true;
              setMinutos(e.target.value.replace(/\D/g, ''));
            }}
          />
        </label>
      </div>
      <div className="grade-form">
        <label>
          Questões feitas
          <input inputMode="numeric" placeholder="opcional" value={questoes} onChange={(e) => setQuestoes(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label>
          Acertos
          <input inputMode="numeric" placeholder="opcional" value={acertos} onChange={(e) => setAcertos(e.target.value.replace(/\D/g, ''))} />
        </label>
      </div>
      <label>
        Observações
        <textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} />
      </label>
      {temAssunto && (
        <label className="check">
          <input type="checkbox" checked={registrarEstudo} onChange={(e) => setRegistrarEstudo(e.target.checked)} />
          {jaEstudado ? 'Registrar como novo estudo do assunto (refaz o ciclo de revisões)' : 'Registrar como estudo do assunto (agenda as revisões de 48h, 1 semana, 2 e 6 meses)'}
        </label>
      )}
      {revPendente && (
        <label className="check">
          <input type="checkbox" checked={concluirRev} onChange={(e) => setConcluirRev(e.target.checked)} />
          Concluir a revisão de {curtoRevisao(revPendente.tipo)} prevista para {formatarData(revPendente.data_prevista)}
        </label>
      )}
      {erro && <p className="erro-texto">{erro}</p>}
      <div className="acoes">
        {aoCancelar && (
          <button className="secundario" onClick={aoCancelar} disabled={salvando || sessaoGravada}>
            Voltar
          </button>
        )}
        <button onClick={salvar} disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar sessão'}
        </button>
      </div>
    </div>
  );
}

function CronometroAtivo({ estado }: { estado: EstadoCronometro }) {
  const seg = useDecorrido(estado);
  const { contexto } = useIndices();
  // O resumo aberto vem do cronômetro guardado (não de um estado da tela): recarregar, trocar de tela ou
  // continuar pela barra de baixo deixam a tela e o relógio sempre de acordo.
  const concluindo = estado.concluindo === true;
  const c = estado.assunto_id ? contexto(estado.assunto_id) : null;
  const tipo = TIPOS_ESTUDO.find((t) => t.tipo === estado.tipo);
  const escolha: Escolha = {
    plano_id: estado.plano_id,
    disciplina_id: estado.disciplina_id,
    assunto_id: estado.assunto_id,
    materiaLivre: estado.materia,
    tipo: estado.tipo,
  };

  return (
    <section className="cartao cronometro-cartao">
      <p className="suave pequeno">
        {tipo?.icone} {tipo?.rotulo} · desde {new Date(estado.iniciadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
      </p>
      <h2 className="crono-materia">{estado.materia}</h2>
      {c && <p className="suave">{c.assunto.nome}</p>}
      <div className={`relogio ${estado.rodandoDesde ? '' : 'pausado'}`} role="timer" aria-live="off">
        {relogio(seg)}
      </div>
      {!concluindo && <StatusPausa estado={estado} />}
      {!concluindo && <PainelMentor estado={estado} />}
      {!concluindo ? (
        <div className="acoes centralizado">
          {estado.rodandoDesde ? (
            <button className="secundario grande" onClick={() => cronometro.pausar('tela do cronômetro')}>
              ⏸ Pausar
            </button>
          ) : (
            <button className="secundario grande" onClick={() => cronometro.retomar('tela do cronômetro')}>
              ▶ Continuar
            </button>
          )}
          <button className="grande" onClick={() => cronometro.pausarParaConcluir()}>
            ■ Concluir
          </button>
          <button className="link perigo" onClick={() => confirm('Descartar esta sessão sem salvar o tempo?') && cronometro.descartar()}>
            descartar
          </button>
        </div>
      ) : (
        <FinalizarSessao
          escolha={escolha}
          segundos={Math.max(seg, 60)}
          aoCancelar={() => cronometro.voltarDaConclusao()}
          aoSalvar={(dur) => {
            cronometro.salvou(dur);
            ir({ tela: 'historico' });
          }}
        />
      )}
      <RegistroCronometro estado={estado} />
    </section>
  );
}

const hora = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

/**
 * O que mexeu neste cronômetro (relato de 02/12/2026: "zerou o tempo, ela nem lembra o tempo que estava").
 * Tempo tirado (pelo mentor ou pelo Advogando) fica sempre à vista e pode ser devolvido até salvar a sessão;
 * o registro completo fica recolhido logo abaixo.
 */
function RegistroCronometro({ estado }: { estado: EstadoCronometro }) {
  const diario = estado.diario ?? [];
  if (!diario.length) return null;
  const ativos = descontosAtivos(diario);
  return (
    <div className="registro-crono">
      {ativos.map((d) => (
        <p key={d.id} className="desconto-crono" role="status">
          <span>
            ⏱ Às {hora(d.em)} saiu {formatarDuracao((d.ms ?? 0) / 1000)} deste cronômetro{d.origem ? ` (${d.origem})` : ''}
            {d.antesSeg != null ? `: ele foi de ${relogio(d.antesSeg)} para ${relogio(d.seg)}.` : '.'}
          </span>
          <button className="secundario pequeno" onClick={() => cronometro.devolver(d.id, 'tela do cronômetro')}>
            Devolver
          </button>
        </p>
      ))}
      <details>
        <summary>Registro deste cronômetro</summary>
        <ol className="lista-registro">
          {[...diario].reverse().map((ev) => (
            <li key={ev.id}>
              <span className="registro-hora">{hora(ev.em)}</span>
              <span className="registro-texto">{textoDoEvento(ev, (seg) => formatarDuracao(seg))}</span>
              <span className="registro-relogio">{ev.estimado ? '—' : relogio(ev.seg)}</span>
            </li>
          ))}
        </ol>
      </details>
    </div>
  );
}

/** Pausado: há quanto tempo, que a pausa não conta como estudo e quando o cobrador chama. */
function StatusPausa({ estado }: { estado: EstadoCronometro }) {
  const configLocal = useConfigMentor();
  const eco = useEco();
  const [agora, setAgora] = useState(Date.now());
  const pausado = !estado.rodandoDesde && !estado.refeicao && !estado.concluindo && typeof estado.pausadoEm === 'number';
  useEffect(() => {
    if (!pausado) return;
    setAgora(Date.now());
    const id = setInterval(() => setAgora(Date.now()), 20000);
    return () => clearInterval(id);
  }, [pausado, estado.pausadoEm]);
  if (!pausado) return null;
  const min = (agora - estado.pausadoEm!) / 60000;
  const nivel = nivelEfetivo(eco, configLocal.nivel);
  const quem = nomeDoCobrador(eco) === 'Sócio' ? 'o sócio' : 'o mentor';
  const limite = nivel ? NIVEIS[nivel].pausa : null;
  return (
    <p className="status-pausa suave">
      <Rosto papel={papelDoCobrador(eco)} expressao="sonolento" tamanho={32} />
      <span>
        ⏸ Pausado há {min < 1 ? 'menos de um minuto' : duracaoFalada(min)}. A pausa não conta como estudo.
        {limite != null && min < limite && ` Depois de ${limite} min de pausa, ${quem} chama.`}
      </span>
    </p>
  );
}

/** Convite para o Mentor de foco e pausas para almoço e janta (só no horário). */
function PainelMentor({ estado }: { estado: EstadoCronometro }) {
  const configLocal = useConfigMentor();
  const eco = useEco();
  const config = { ...configLocal, nivel: nivelEfetivo(eco, configLocal.nivel), escolhido: configLocal.escolhido || eco.integrado === true };
  const { dados } = useDados();
  const cat = useCatalogoAdvogando();
  if (!config.escolhido)
    return (
      <div className="convite-mentor">
        <p>
          🎯 <strong>Quer alguém cobrando o seu foco?</strong> O Mentor de foco percebe quando você sai do app com o cronômetro rodando e te chama de volta, do jeito que você
          escolher.
        </p>
        <div className="acoes centralizado">
          <a className="botao pequeno" href={href({ tela: 'foco' })}>
            Escolher meu mentor
          </a>
          <button className="secundario pequeno" onClick={() => mudarConfig({ escolhido: true })}>
            Agora não
          </button>
        </div>
      </div>
    );
  if (!config.nivel) return null;
  if (estado.refeicao) {
    const r = REFEICOES[estado.refeicao.tipo];
    return (
      <p className="status-refeicao">
        {r.icone} Pausa para {r.nome} até {new Date(estado.refeicao.ate).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}. O mentor está quieto.
      </p>
    );
  }
  const tipo = estado.rodandoDesde ? refeicaoDoHorario() : null;
  if (!tipo) return null;
  const r = REFEICOES[tipo];
  const minutos = tipo === 'almoco' ? config.almocoMin : config.jantaMin;
  return (
    <div className="acoes centralizado">
      <button
        className="secundario"
        onClick={() => {
          cronometro.pausarParaRefeicao(tipo, minutos);
          const situacao = tipo === 'almoco' ? 'almocoInicio' : 'jantaInicio';
          recadoDoMentor({ texto: falar(situacao, config.nivel || 1, montarContexto(estado, dados, cat, { lim: minutos })), situacao });
        }}
      >
        {r.icone} Pausa para {r.nome} ({minutos} min)
      </button>
    </div>
  );
}

export function Estudar({ assuntoId }: { assuntoId?: string }) {
  const estado = useCronometro();
  const { acoes } = useDados();
  const { disciplinas, contexto } = useIndices();
  // Chegou aqui querendo estudar outro assunto com um cronômetro já ativo: só um estudo por vez.
  const pedido = assuntoId && estado && estado.assunto_id !== assuntoId ? contexto(assuntoId) : null;
  const inicial = useEscolhaInicial(assuntoId);
  const [escolha, setEscolha] = useState<Escolha>(inicial);
  const [manual, setManual] = useState(false);
  const materia = useMemo(() => nomeMateria(escolha, (id) => disciplinas.get(id)?.nome), [escolha, disciplinas]);

  return (
    <div className="pagina-estudar">
      <h1>Estudar</h1>
      {estado ? (
        <>
          {pedido && (
            <p className="cartao aviso-cronometro" role="alert">
              Você já está estudando <strong>{estado.materia}</strong>. Só é possível estudar uma matéria por vez: conclua ou descarte esta sessão
              para começar <strong>{pedido.disciplina.nome}</strong> › {pedido.assunto.nome}.
            </p>
          )}
          <CronometroAtivo estado={estado} />
        </>
      ) : (
        <>
          <section className="cartao">
            <h2>O que você vai estudar?</h2>
            <SeletorMateria valor={escolha} aoMudar={setEscolha} />
            {!manual ? (
              <div className="acoes">
                <button
                  className="grande"
                  disabled={!materia}
                  onClick={() => {
                    const ok = cronometro.iniciar({
                      plano_id: escolha.plano_id,
                      disciplina_id: escolha.disciplina_id,
                      assunto_id: escolha.assunto_id,
                      materia,
                      tipo: escolha.tipo,
                    });
                    if (!ok) return alert('Já existe um estudo em andamento. Conclua ou descarte antes de começar outra matéria.');
                    // A matéria que começou a ser estudada sobe para o topo do plano.
                    if (escolha.disciplina_id) acoes.disciplinaParaTopo(escolha.disciplina_id).catch(() => {});
                  }}
                >
                  ▶ Iniciar cronômetro
                </button>
                <button className="secundario" disabled={!materia} onClick={() => setManual(true)}>
                  ✎ Lançar tempo manualmente
                </button>
              </div>
            ) : (
              <>
                <h3>Lançar tempo já estudado</h3>
                <FinalizarSessao escolha={escolha} segundos={3600} manual aoCancelar={() => setManual(false)} aoSalvar={() => ir({ tela: 'historico' })} />
              </>
            )}
            {!materia && <p className="pequeno suave">Escolha a matéria para começar.</p>}
          </section>
          <p className="pequeno suave">
            O cronômetro continua contando mesmo se você fechar o app. Veja suas sessões em <a href={href({ tela: 'historico' })}>Histórico</a> e o
            total em <a href={href({ tela: 'tempo' })}>Tempo de estudo</a>.
          </p>
        </>
      )}
    </div>
  );
}

/** Barra fixa no rodapé enquanto há cronômetro ativo (em qualquer tela). `naPagina`: uma linha que rola com a página, sem cobrir nada. */
export function BarraCronometro({ naPagina }: { naPagina?: boolean }) {
  const estado = useCronometro();
  const seg = useDecorrido(estado);
  if (!estado) return null;
  return (
    <div className={`barra-cronometro ${naPagina ? 'na-pagina' : ''}`} role="status">
      <a href={href({ tela: 'estudar' })} className="barra-crono-info">
        <span className={`ponto-vivo ${estado.rodandoDesde ? '' : 'pausado'}`} />
        <strong>{relogio(seg)}</strong>
        <span className="barra-crono-materia">{estado.materia}</span>
      </a>
      {estado.rodandoDesde ? (
        <button className="secundario pequeno" onClick={() => cronometro.pausar('barra')} aria-label="Pausar">
          ⏸
        </button>
      ) : (
        <button className="secundario pequeno" onClick={() => cronometro.retomar('barra')} aria-label="Continuar">
          ▶
        </button>
      )}
      <a className="botao pequeno" href={href({ tela: 'estudar' })}>
        Concluir
      </a>
    </div>
  );
}

