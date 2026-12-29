// Mentor de foco em ação: percebe quando a pessoa sai do app com o cronômetro rodando,
// conversa quando ela volta e lembra das pausas longas. Fica montado em todas as telas.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { casosDoAssunto, pausadoPeloEscritorio, useCatalogoAdvogando, type CatalogoAdvogando } from '../lib/advogando';
import { cronometro, decorridoSeg, pausaDeDescanso, ultimaVezNaTela, useCronometro, type EstadoCronometro } from '../lib/cronometro';
import { tempoRodando } from '../lib/diarioCronometro';
import { relogio as relogioDoCronometro } from '../lib/tempo';
import { hoje } from '../lib/datas';
import { contarAFazer } from '../lib/revisoes';
import { duracaoFalada, falar, type Contexto, type Nivel, type Situacao } from '../lib/foco/falas';
import { desconta, gravarEstado, lerConfig, lerEstado, NIVEIS, recadoDaPausaVale, ROTULO_MOTIVO, useConfigMentor, vezesNoDia, type Ausencia } from '../lib/foco/mentor';
import { appsUsados, type Motivo } from '../lib/foco/sensor';
import { agendarChamado, avisoPeloServidor, cancelarChamado, prepararAvisos, type Recado as RecadoDeFora } from '../lib/foco/avisos';
import {
  iniciarEco,
  jaCobradaNoOutro,
  lerEco,
  mesaDoEscritorio,
  publicarResumo,
  registrarCobranca,
  tempoNoOutroApp,
  useEco,
  type Eco,
} from '../lib/ecossistema';
import { href } from '../lib/rota';
import { useDados } from '../lib/store';
import type { Dados } from '../lib/types';
import { expressaoDoMentor, identidadeDoAviso, NOME_DO_PAPEL } from '../lib/mascote/expressoes';
import type { Papel } from '../lib/mascote/rosto';
import { Fala } from './Fala';
import { Modal } from './Modal';

const minuscula = (s: string) => (s.length > 1 && s[1] === s[1].toLowerCase() ? s[0].toLowerCase() + s.slice(1) : s);

/** O que o mentor sabe para falar: matéria, revisões de hoje, cliente do Advogando, tempo de hoje. */
export function montarContexto(c: EstadoCronometro | null, dados: Dados, cat: CatalogoAdvogando, extra: Contexto = {}): Contexto {
  const ref = hoje();
  const pend = contarAFazer(dados, ref).total;
  const ctx: Contexto = { pend, ...extra };
  if (!c) return ctx;
  ctx.materia = c.materia;
  const a = c.assunto_id ? dados.assuntos.find((x) => x.id === c.assunto_id) : undefined;
  const d = a ? dados.disciplinas.find((x) => x.id === a.disciplina_id) : undefined;
  const casos = a && d ? casosDoAssunto(a, d, cat) : [];
  if (a && casos.length) {
    ctx.assunto = minuscula(a.nome);
    ctx.cliente = casos[0].titulo;
  }
  ctx.hojeSeg = dados.sessoes.filter((s) => s.data === ref).reduce((t, s) => t + s.duracao_seg, 0) + decorridoSeg(c);
  return ctx;
}

/** No modo integrado, o cobrador é o Sócio do escritório, e ele sabe o que está na mesa de lá. */
function comMesa(ctx: Contexto, eco: Eco): Contexto {
  return eco.integrado ? { ...ctx, mesa: mesaDoEscritorio(eco.resumoAdvogando) } : ctx;
}

/** Rigor que vale agora: o do ecossistema (se a pessoa ligou os dois apps) ou o deste app. */
export function nivelEfetivo(eco: Eco, local: 0 | Nivel): 0 | Nivel {
  return eco.disponivel && eco.integrado ? (eco.nivel as 0 | Nivel) : local;
}

/** Nome do cobrador: Mentor de foco, ou o Sócio (modo integrado com o Advogando). */
export function nomeDoCobrador(eco: Eco): string {
  return eco.disponivel && eco.integrado ? 'Sócio' : 'Mentor';
}

/** Quem fala no rosto: o Sócio (modo integrado com o Advogando) ou o Mentor. */
export function papelDoCobrador(eco: Eco): Papel {
  return nomeDoCobrador(eco) === 'Sócio' ? 'socio' : 'mentor';
}

const SITUACAO_DO_MOTIVO: Record<Motivo, Situacao> = {
  redes: 'motivoRedes',
  mensagens: 'motivoMensagens',
  video: 'motivoVideo',
  jogos: 'motivoJogos',
  pausa: 'motivoPausa',
  estudando: 'motivoEstudando',
  outro: 'motivoOutro',
};

export interface Recado {
  texto: string;
  /** Situação do recado: define a expressão do rosto (src/lib/mascote/expressoes.ts). Sem ela, rosto sério. */
  situacao?: Situacao;
  /** Mostra o botão de continuar o cronômetro. */
  continuar?: boolean;
  /** Recado sobre uma pausa (o pausadoEm dela): some quando essa pausa acaba. */
  pausa?: number;
}

let mostrarRecado: ((r: Recado) => void) | null = null;
/** Outras telas pedem um recado do mentor (ex.: "bom almoço!"). */
export function recadoDoMentor(r: Recado) {
  mostrarRecado?.(r);
}

interface Retorno {
  ausencia: Ausencia;
  /** Registro do cronômetro na volta: o desconto mede só o tempo em que o relógio contou de fato. */
  diario?: EstadoCronometro['diario'];
  /** Desconto anotado no registro do cronômetro (para devolver) e o relógio antes e depois dele (s). */
  desconto?: { id: string; antesSeg: number; depoisSeg: number };
  fala: string;
  resposta?: string;
  /** Situação da resposta (o que a pessoa estava fazendo): define a expressão do rosto dela. */
  situacaoResposta?: Situacao;
  ctx: Contexto;
}

/** `quieto`: a pessoa está cadastrando uma questão; o recado espera ela sair da tela para não cobrir os campos. */
export function Mentor({ quieto = false }: { quieto?: boolean }) {
  const config = useConfigMentor();
  const eco = useEco();
  const { dados } = useDados();
  const cat = useCatalogoAdvogando();
  const crono = useCronometro();
  const [retorno, setRetorno] = useState<Retorno | null>(null);
  const [recado, setRecado] = useState<Recado | null>(null);
  const base = useRef({ dados, cat });
  base.current = { dados, cat };
  const esperando = useRef(quieto);
  esperando.current = quieto;
  const conferirPausa = useRef<(() => void) | null>(null);
  const nivel = nivelEfetivo(eco, config.nivel) || null;

  // Modo integrado: presença e resumo para o Advogando (mesmo com o cobrador desligado).
  useEffect(() => iniciarEco(), []);
  // Avisos no celular: inscrição e acesso à mão para a hora de sair do app.
  useEffect(() => void prepararAvisos(), []);
  // Revisões a fazer por assunto: muda com revisões e também com mesclagens (assuntos).
  const revisoesHoje = useMemo(
    () => contarAFazer({ assuntos: dados.assuntos, estudos: dados.estudos, revisoes: dados.revisoes }, hoje()).total,
    [dados.assuntos, dados.estudos, dados.revisoes],
  );
  useEffect(() => {
    publicarResumo({
      revisoesHoje,
      cronometro: crono ? { materia: crono.materia, rodando: !!crono.rodandoDesde } : null,
    });
  }, [revisoesHoje, crono, eco.integrado]);

  useEffect(() => {
    mostrarRecado = (r) => setRecado(r);
    return () => {
      mostrarRecado = null;
    };
  }, []);

  // Recado de pausa só vale enquanto aquela pausa continua (retomou pelo botão grande, concluiu, descartou: some).
  useEffect(() => {
    if (recado?.pausa != null && !recadoDaPausaVale(recado.pausa, crono)) setRecado(null);
  }, [crono, recado]);

  useEffect(() => {
    // Recado que pede ação (continuar o cronômetro) fica até a pessoa responder; os outros somem sozinhos.
    if (!recado || recado.continuar || quieto) return;
    const id = setTimeout(() => setRecado(null), 15000);
    return () => clearTimeout(id);
  }, [recado, quieto]);

  // Saiu do cadastro: se a pausa ficou longa enquanto isso, fala agora, sem esperar a próxima conferência.
  const estavaQuieto = useRef(quieto);
  useEffect(() => {
    if (estavaQuieto.current && !quieto) conferirPausa.current?.();
    estavaQuieto.current = quieto;
  }, [quieto]);

  const contexto = useCallback((c: EstadoCronometro | null, extra: Contexto = {}) => comMesa(montarContexto(c, base.current.dados, base.current.cat, extra), lerEco()), []);

  useEffect(() => {
    if (!nivel) return;
    const n = nivel as Nivel;
    let avisos: ReturnType<typeof setTimeout>[] = [];
    const cancelarAvisos = () => {
      avisos.forEach(clearTimeout);
      avisos = [];
    };

    /** No computador, a notificação chega enquanto a pessoa está em outra aba ou janela. */
    const agendarAvisos = (c: EstadoCronometro) => {
      if (!lerConfig().notificar || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const tol = NIVEIS[n].tolerancia;
      for (const minutos of [tol, tol * 3])
        avisos.push(
          setTimeout(() => {
            const corpo = falar('fora', n, contexto(c, { min: minutos }));
            const quem = papelDoCobrador(lerEco());
            const id = identidadeDoAviso(quem, expressaoDoMentor('fora', n));
            navigator.serviceWorker
              ?.getRegistration()
              .then((r) => {
                if (r) return r.showNotification(id.titulo, { body: corpo, tag: 'mentor', icon: id.icon, badge: id.badge });
                new Notification(id.titulo, { body: corpo, icon: id.icon });
              })
              .catch(() => {});
          }, minutos * 60000),
        );
    };

    /** O recado que deve chegar enquanto a pessoa está fora, e quando (null: nada a cobrar). */
    const recadoDeFora = (c: EstadoCronometro): RecadoDeFora | null => {
      const agora = Date.now();
      const papel = papelDoCobrador(lerEco());
      const titulo = NOME_DO_PAPEL[papel];
      const url = './#/estudar';
      if (c.rodandoDesde) {
        const tol = NIVEIS[n].tolerancia;
        return { titulo, papel, expressao: expressaoDoMentor('fora', n), texto: falar('fora', n, contexto(c, { min: tol })), avisarEm: agora + tol * 60000, url };
      }
      // Pausado: só cobra a pausa longa (ou o fim da refeição), nunca a ida ao Advogando nem a conclusão da sessão, e só uma vez.
      if (!pausaDeDescanso(c) || pausadoPeloEscritorio() || lerEstado().avisouPausa === c.pausadoEm) return null;
      if (c.refeicao) {
        const em = c.refeicao.ate + 2 * 60000;
        const fim = c.refeicao.tipo === 'almoco' ? 'almocoFim' : 'jantaFim';
        return em > agora ? { titulo, papel, expressao: expressaoDoMentor(fim, n), texto: falar(fim, n, contexto(c, { min: 2 })), avisarEm: em, url } : null;
      }
      const em = c.pausadoEm + NIVEIS[n].pausa * 60000;
      return em > agora ? { titulo, papel, expressao: expressaoDoMentor('pausaLonga', n), texto: falar('pausaLonga', n, contexto(c, { min: NIVEIS[n].pausa })), avisarEm: em, url } : null;
    };

    /** Saiu do app: com o aparelho inscrito, o servidor chama na hora certa (mesmo com o app congelado); senão, o próprio app (computador). */
    const chamarDeFora = (c: EstadoCronometro) => {
      if (!lerConfig().notificar) return;
      const r = recadoDeFora(c);
      if (r && avisoPeloServidor() && agendarChamado(r)) return;
      if (c.rodandoDesde) agendarAvisos(c);
    };

    const verificarPausa = async () => {
      if (esperando.current) return;
      const c = cronometro.estado();
      if (!pausaDeDescanso(c)) return;
      // Pausado porque foi atender no Advogando: é estudo, não se cobra.
      if (pausadoPeloEscritorio()) return;
      const st = lerEstado();
      if (st.avisouPausa === c.pausadoEm) return;
      const agora = Date.now();
      // Modo integrado: a pausa foi passada no escritório? Também não se cobra.
      if ((await tempoNoOutroApp(c.pausadoEm, agora)) >= 0.6) {
        gravarEstado({ ...lerEstado(), avisouPausa: c.pausadoEm });
        return;
      }
      if (c.refeicao) {
        if (agora < c.refeicao.ate + 2 * 60000) return;
        const fim = c.refeicao.tipo === 'almoco' ? 'almocoFim' : 'jantaFim';
        setRecado({ texto: falar(fim, n, contexto(c, { min: (agora - c.refeicao.ate) / 60000 })), situacao: fim, continuar: true, pausa: c.pausadoEm });
      } else {
        const min = (agora - c.pausadoEm) / 60000;
        if (min < NIVEIS[n].pausa) return;
        setRecado({ texto: falar('pausaLonga', n, contexto(c, { min })), situacao: 'pausaLonga', continuar: true, pausa: c.pausadoEm });
      }
      gravarEstado({ ...st, avisouPausa: c.pausadoEm });
    };

    const aoVoltar = async () => {
      const st = lerEstado();
      const c = cronometro.estado();
      if (st.saiuEm) {
        // Saiu desta janela, mas estava à vista em outra (app instalado e aba ao mesmo tempo)? A saída começa
        // na última vez que alguma janela estava à vista.
        const inicio = Math.max(st.saiuEm, ultimaVezNaTela() ?? 0);
        const fim = Date.now();
        gravarEstado({ ...st, saiuEm: null, sessao: null });
        const min = (fim - inicio) / 60000;
        if (c && c.rodandoDesde && c.iniciadoEm === st.sessao && min >= NIVEIS[n].tolerancia) {
          // Modo integrado: estava no Advogando? É estudo (elogio, sem desconto). Já cobrado lá? Não cobra de novo.
          const noOutro = await tempoNoOutroApp(inicio, fim);
          if (noOutro >= 0.6) {
            setRecado({ texto: falar('estudouNoOutro', n, contexto(c, { min: min * noOutro })), situacao: 'estudouNoOutro' });
            return;
          }
          if (await jaCobradaNoOutro(inicio, fim)) return;
          registrarCobranca(inicio, fim);
          const dia = hoje();
          const vez = vezesNoDia(st.ausencias, dia) + 1;
          const uso = await appsUsados(inicio, fim);
          const ausencia: Ausencia = { id: crypto.randomUUID(), dia, inicio, fim, materia: c.materia, app: uso?.app, descontadoMs: 0 };
          const ctx = contexto(c, { min, vez, app: uso?.app });
          const fala = falar('voltou', n, ctx);
          gravarEstado({ ...lerEstado(), ausencias: [...lerEstado().ausencias, ausencia] });
          const r: Retorno = { ausencia, fala, ctx, diario: c.diario };
          setRetorno(uso?.categoria ? responderCom(r, uso.categoria, n) : r);
          return;
        }
      }
      void verificarPausa();
    };

    const aoMudar = () => {
      if (document.visibilityState === 'hidden') {
        const c = cronometro.estado();
        if (c?.rodandoDesde) gravarEstado({ ...lerEstado(), saiuEm: Date.now(), sessao: c.iniciadoEm });
        if (c) chamarDeFora(c);
      } else {
        cancelarAvisos();
        cancelarChamado();
        void aoVoltar();
      }
    };

    document.addEventListener('visibilitychange', aoMudar);
    conferirPausa.current = () => void verificarPausa();
    // O celular pode fechar a página enquanto a pessoa está fora: confere ao abrir.
    void aoVoltar();
    const relogio = setInterval(() => document.visibilityState === 'visible' && void verificarPausa(), 30000);
    return () => {
      document.removeEventListener('visibilitychange', aoMudar);
      conferirPausa.current = null;
      clearInterval(relogio);
      cancelarAvisos();
      cancelarChamado();
    };
  }, [nivel, contexto]);

  /**
   * Aplica a resposta: desconta o tempo (se não era estudo) e o mentor reage. Desconta só o que o relógio
   * contou durante a saída (pelo registro do cronômetro); o desconto fica anotado e pode ser devolvido aqui
   * ou na tela do cronômetro até a sessão ser salva.
   */
  function responderCom(r: Retorno, motivo: Motivo, n: Nivel): Retorno {
    const { inicio, fim } = r.ausencia;
    const pedido = desconta(motivo) ? (tempoRodando(r.diario, inicio, fim) ?? fim - inicio) : 0;
    const d = pedido ? cronometro.descontar(pedido, `mentor: ${ROTULO_MOTIVO[motivo].rotulo}`) : null;
    const desconto = d ? { id: d.id, antesSeg: d.antesSeg, depoisSeg: d.depoisSeg } : undefined;
    const ausencia = { ...r.ausencia, motivo, descontadoMs: d?.ms ?? 0 };
    const st = lerEstado();
    gravarEstado({ ...st, ausencias: st.ausencias.map((a) => (a.id === ausencia.id ? ausencia : a)) });
    return { ...r, ausencia, desconto, resposta: falar(SITUACAO_DO_MOTIVO[motivo], n, r.ctx), situacaoResposta: SITUACAO_DO_MOTIVO[motivo] };
  }

  const naoDescontar = () => {
    if (!retorno?.desconto) return;
    cronometro.devolver(retorno.desconto.id, 'mentor: não descontar');
    const ausencia = { ...retorno.ausencia, descontadoMs: 0 };
    const st = lerEstado();
    gravarEstado({ ...st, ausencias: st.ausencias.map((a) => (a.id === ausencia.id ? ausencia : a)) });
    setRetorno({ ...retorno, ausencia, desconto: undefined });
  };

  const perfil = nivel ? NIVEIS[nivel as Nivel] : null;
  const papel = papelDoCobrador(eco);
  const fechar = () => setRetorno(null);

  return (
    <>
      {recado && perfil && !quieto && (
        <div className="recado-mentor" role="status">
          <Fala papel={papel} expressao={recado.situacao ? expressaoDoMentor(recado.situacao, nivel as Nivel) : 'neutro'}>
            {recado.texto}
          </Fala>
          <button className="icone mini" aria-label="Fechar recado" onClick={() => setRecado(null)}>
            ×
          </button>
          {recado.continuar && cronometro.estado() && !cronometro.estado()!.rodandoDesde && (
            <div className="recado-continuar">
              <button
                className="pequeno"
                onClick={() => {
                  cronometro.retomar('recado do mentor');
                  setRecado(null);
                }}
              >
                ▶ Continuar
              </button>
            </div>
          )}
        </div>
      )}
      {retorno && perfil && (
        <Modal titulo={`${perfil.icone} ${nomeDoCobrador(eco)} ${perfil.nome.toLowerCase()}`} aoFechar={fechar}>
          <div className="retorno-mentor">
            <Fala papel={papel} expressao={expressaoDoMentor('voltou', nivel as Nivel)}>
              {retorno.fala}
            </Fala>
            {!retorno.resposta ? (
              <>
                <p className="suave pequeno">Onde você estava? O tempo fora só continua contando se era estudo.</p>
                <div className="motivos">
                  {(Object.keys(ROTULO_MOTIVO) as Motivo[]).map((m) => (
                    <button key={m} className="secundario motivo" onClick={() => setRetorno(responderCom(retorno, m, nivel as Nivel))}>
                      <span aria-hidden="true">{ROTULO_MOTIVO[m].icone}</span> {ROTULO_MOTIVO[m].rotulo}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                {retorno.ausencia.app && (
                  <p className="suave pequeno">
                    Visto pelo app: {retorno.ausencia.app}, {duracaoFalada((retorno.ausencia.fim - retorno.ausencia.inicio) / 60000)}.
                  </p>
                )}
                <Fala className="resposta" papel={papel} expressao={expressaoDoMentor(retorno.situacaoResposta ?? 'motivoOutro', nivel as Nivel)}>
                  {retorno.resposta}
                </Fala>
                <p className="pequeno desconto-mentor">
                  {retorno.ausencia.descontadoMs && retorno.desconto ? (
                    <>
                      ⏱ Tirei {duracaoFalada(retorno.ausencia.descontadoMs / 60000)} do cronômetro: ele foi de{' '}
                      <strong>{relogioDoCronometro(retorno.desconto.antesSeg)}</strong> para <strong>{relogioDoCronometro(retorno.desconto.depoisSeg)}</strong>.{' '}
                      <button className="link" onClick={naoDescontar}>
                        Devolver (era estudo)
                      </button>
                    </>
                  ) : (
                    '⏱ O tempo fora continua contando como estudo.'
                  )}
                </p>
                <div className="acoes">
                  <button onClick={fechar}>Continuar estudando</button>
                  <a className="botao secundario" href={href({ tela: 'foco' })} onClick={fechar}>
                    Ajustar o {nomeDoCobrador(eco) === 'Sócio' ? 'sócio' : 'mentor'}
                  </a>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
