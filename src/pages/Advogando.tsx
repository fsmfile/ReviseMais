import { useMemo, useState } from 'react';
import {
  casosDoAssunto,
  comprovacoes,
  lerResultado,
  MARCA,
  MINIMO_COMPROVADO,
  pausadoPeloEscritorio,
  percentual,
  useCatalogoAdvogando,
  type ResultadoAdvogando as Resultado,
} from '../lib/advogando';
import { tabelasFaltando } from '../lib/backend';
import { cronometro, useCronometro } from '../lib/cronometro';
import { tempoRodando } from '../lib/diarioCronometro';
import { NAO_SALVOU, responderIntegracao, useEco } from '../lib/ecossistema';
import { useConfigMentor } from '../lib/foco/mentor';
import { formatarDuracao } from '../lib/tempo';
import { formatarData, hoje, rotuloRevisao } from '../lib/datas';
import { planosAtivos } from '../lib/concursos';
import { href } from '../lib/rota';
import { useDados, useIndices } from '../lib/store';

/** Folga antes do tempo do caso: abrir o caso, ler o enunciado, voltar para cá. */
const MARGEM_DO_CASO = 10 * 60000;

const CHAVE_FEITOS = 'revisemais:advogando-registrados';

function jaRegistrado(busca: string): boolean {
  try {
    return (JSON.parse(localStorage.getItem(CHAVE_FEITOS) ?? '[]') as string[]).includes(busca);
  } catch {
    return false;
  }
}

function marcarRegistrado(busca: string) {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE_FEITOS) ?? '[]') as string[];
    localStorage.setItem(CHAVE_FEITOS, JSON.stringify([...l, busca].slice(-50)));
  } catch {
    /* ignora */
  }
}

/** Chegada do Advogando: o caso atendido entra no plano como estudo comprovado. */
export function ResultadoAdvogando({ busca }: { busca: string }) {
  const r = useMemo(() => lerResultado(busca), [busca]);
  if (!r)
    return (
      <section className="vazio">
        <h1>Resultado do escritório</h1>
        <p>Este link do Tô Advogando está incompleto. Atenda o caso de novo e toque em “Levar para o EstudeMais”.</p>
        <a className="botao" href={href({ tela: 'hoje' })}>
          Ir para Hoje
        </a>
      </section>
    );
  return <Registrar r={r} busca={busca} />;
}

function Registrar({ r, busca }: { r: Resultado; busca: string }) {
  const { dados, acoes, executar } = useDados();
  const { contexto, estudosPorAssunto, revisoesPorAssunto } = useIndices();
  const cat = useCatalogoAdvogando();
  const pct = percentual(r);
  const caso = cat.casos.find((c) => c.id === r.caso);

  // Assuntos ligados a este caso, em todos os planos ativos; o que veio no link (se existir) vem primeiro.
  const sugestoes = useMemo(() => {
    const ativos = new Set(planosAtivos(dados.planos).map((p) => p.id));
    const disc = new Map(dados.disciplinas.filter((d) => ativos.has(d.plano_id)).map((d) => [d.id, d]));
    const l = dados.assuntos.filter((a) => {
      const d = disc.get(a.disciplina_id);
      return d && casosDoAssunto(a, d, cat).some((c) => c.id === r.caso);
    });
    const veio = r.assunto ? dados.assuntos.find((a) => a.id === r.assunto) : undefined;
    return veio ? [veio, ...l.filter((a) => a.id !== veio.id)] : l;
  }, [dados.planos, dados.assuntos, dados.disciplinas, cat, r.caso, r.assunto]);

  const [escolhido, setEscolhido] = useState<string>(sugestoes[0]?.id ?? '');
  const [feito, setFeito] = useState<string | null>(() => (jaRegistrado(busca) ? 'antes' : null));
  /** Minutos tirados do cronômetro, que rodou durante o atendimento (para o tempo não contar duas vezes). */
  const [descontado, setDescontado] = useState<{ id: string; seg: number } | null>(null);
  const crono = useCronometro();
  const eco = useEco();
  const configMentor = useConfigMentor();
  const [naoLigou, setNaoLigou] = useState(false);
  const ligar = async (sim: boolean) => {
    setNaoLigou(false);
    if (!(await responderIntegracao(sim, configMentor.nivel))) setNaoLigou(true);
  };
  const voltarAoCrono = crono && !crono.rodandoDesde && pausadoPeloEscritorio();
  const alvo = escolhido ? contexto(escolhido) : null;

  // O que acontece ao registrar: conclui a revisão (a do link ou a que já venceu) ou começa o ciclo.
  const plano = useMemo(() => {
    if (!escolhido) return null;
    // Pelo índice: assunto mesclado enxerga as revisões do grupo, mesmo gravadas no assunto de outro plano.
    const pend = (revisoesPorAssunto.get(escolhido) ?? []).filter((x) => !x.concluida_em);
    const doLink = r.revisao ? pend.find((x) => x.id === r.revisao) : undefined;
    const vencida = pend.find((x) => x.data_prevista <= hoje());
    const revisao = doLink ?? vencida;
    const estudado = (estudosPorAssunto.get(escolhido) ?? []).length > 0;
    return { revisao, estudado };
  }, [escolhido, r.revisao, estudosPorAssunto, revisoesPorAssunto]);

  const registrar = async () => {
    if (!alvo || !plano) return;
    const data = r.data > hoje() ? hoje() : r.data;
    const observacao = `${MARCA} ${r.titulo}`;
    const temSessoes = !tabelasFaltando.has('sessoes');
    await executar(async () => {
      if (temSessoes)
        await acoes.criarSessao({
          plano_id: alvo.plano.id,
          disciplina_id: alvo.disciplina.id,
          assunto_id: alvo.assunto.id,
          materia: alvo.disciplina.nome,
          tipo: 'questoes',
          data,
          inicio: null,
          duracao_seg: r.segundos ?? 0,
          questoes: r.total,
          acertos: r.acertos,
          observacao,
        });
      if (plano.revisao) await acoes.concluirRevisao(plano.revisao.id, { concluida_em: data, percentual: pct, questoes: r.total });
      else if (!plano.estudado || !temSessoes)
        await acoes.registrarEstudo({ assunto_id: alvo.assunto.id, data, percentual: pct, questoes: r.total, observacao, substituirPendentes: plano.estudado });
    });
    // O cronômetro do EstudeMais rodou durante o atendimento? Esse tempo já entrou pela sessão do Advogando.
    // Tira só o que o relógio contou com o EstudeMais fora da tela no período do caso (pelo registro do
    // cronômetro). Antes tirava o tempo do caso inteiro só por o relógio estar rodando agora, e zerava o
    // cronômetro de quem começou a estudar depois do caso (relato de 02/12/2026). Sem registro, não tira:
    // melhor contar duas vezes do que apagar estudo.
    const c = cronometro.estado();
    if (temSessoes && r.segundos && c) {
      const agora = Date.now();
      const rodouFora = tempoRodando(c.diario, agora - r.segundos * 1000 - MARGEM_DO_CASO, agora, { soFora: true }) ?? 0;
      const ms = Math.min(r.segundos * 1000, rodouFora);
      const d = ms >= 60000 ? cronometro.descontar(ms, `advogando: ${r.titulo}`) : null;
      if (d) setDescontado({ id: d.id, seg: Math.round(d.ms / 1000) });
    }
    marcarRegistrado(busca);
    setFeito(alvo.assunto.id);
  };

  const comprovado = pct >= MINIMO_COMPROVADO;
  const cabecalho = (
    <div className={`advogando-resultado ${comprovado ? 'ok' : ''}`}>
      <span className="selo-advogando">⚖ Tô Advogando</span>
      <h1>{r.titulo}</h1>
      <p>
        <strong>
          {r.acertos} de {r.total}
        </strong>{' '}
        itens certos ({pct}%)
        {r.segundos ? ` em ${Math.max(1, Math.round(r.segundos / 60))} min` : ''} · {formatarData(r.data)}
      </p>
      <p className="suave">
        {comprovado
          ? 'Cliente bem orientado: o assunto conta como comprovado no escritório.'
          : `Abaixo de ${MINIMO_COMPROVADO}%: o resultado fica registrado, e o assunto ainda não conta como comprovado.`}
      </p>
    </div>
  );

  if (feito) {
    const ctx = feito !== 'antes' ? contexto(feito) : null;
    const prox = ctx
      ? (revisoesPorAssunto.get(ctx.assunto.id) ?? []).find((x) => !x.concluida_em)
      : undefined;
    return (
      <div className="pagina-advogando">
        {cabecalho}
        <section className="cartao">
          <h2>{feito === 'antes' ? 'Este resultado já foi registrado' : 'Registrado no seu plano'}</h2>
          {ctx && (
            <p>
              {ctx.disciplina.nome} › {ctx.assunto.nome}.{' '}
              {prox ? `Próxima: ${rotuloRevisao(prox.tipo).toLowerCase()}, em ${formatarData(prox.data_prevista)}.` : 'Sem revisão pendente.'}
            </p>
          )}
          {descontado && crono && (
            <p className="pequeno">
              ⏱ O cronômetro de {crono.materia} estava rodando durante o atendimento: tirei {formatarDuracao(descontado.seg)} dele, que já entraram pelo escritório.{' '}
              <button
                className="link"
                onClick={() => {
                  cronometro.devolver(descontado.id, 'tela do resultado do Advogando');
                  setDescontado(null);
                }}
              >
                Devolver
              </button>
            </p>
          )}
          {voltarAoCrono && (
            <p className="pequeno">⏸ O cronômetro de {crono!.materia} ficou pausado enquanto você estava no escritório, para o tempo não contar duas vezes.</p>
          )}
          <div className="acoes">
            {voltarAoCrono && (
              <button onClick={() => cronometro.retomar('volta do Advogando')}>▶ Continuar o cronômetro</button>
            )}
            {ctx && (
              <a className={`botao ${voltarAoCrono ? 'secundario' : ''}`} href={href({ tela: 'plano', id: ctx.plano.id, assunto: ctx.assunto.id })}>
                Ver no plano
              </a>
            )}
            <a className="botao secundario" href={href({ tela: 'hoje' })}>
              Revisões de hoje
            </a>
          </div>
        </section>
        {eco.disponivel && eco.integrado === null && (
          <section className="cartao ligar-apps">
            <h2>⚖️ Ligar os dois apps?</h2>
            <p>
              Com o EstudeMais e o Tô Advogando ligados, um cobrador só (o Sócio do escritório) acompanha você nos dois: fala no app que você estiver usando, lembra do que
              está pendente no outro e entende que estudar no escritório não é distração.
            </p>
            <div className="acoes">
              <button onClick={() => void ligar(true)}>Ligar os dois apps</button>
              <button className="secundario" onClick={() => void ligar(false)}>
                Agora não
              </button>
            </div>
            {naoLigou && (
              <p className="erro-texto" role="alert">
                {NAO_SALVOU}
              </p>
            )}
          </section>
        )}
      </div>
    );
  }

  if (!planosAtivos(dados.planos).length)
    return (
      <div className="pagina-advogando">
        {cabecalho}
        <section className="cartao">
          <h2>Falta o seu plano de estudos</h2>
          <p>
            Crie o plano da prova (por exemplo, a partir do edital da OAB). Depois, atenda de novo no Tô Advogando: o resultado entra no assunto certo e as revisões
            ficam agendadas.
          </p>
          <a className="botao" href={href({ tela: 'novo' })}>
            + Criar meu plano
          </a>
        </section>
      </div>
    );

  return (
    <div className="pagina-advogando">
      {cabecalho}
      <section className="cartao">
        <h2>Em qual assunto do seu plano?</h2>
        {sugestoes.length ? (
          <p className="suave">{caso ? `Assuntos do seu edital ligados a “${caso.titulo}”.` : 'Assuntos sugeridos.'}</p>
        ) : (
          <p className="suave">Nenhum assunto do seu plano parece tratar deste caso. Escolha na lista.</p>
        )}
        <select value={escolhido} onChange={(e) => setEscolhido(e.target.value)} aria-label="Assunto do plano">
          <option value="">Escolha o assunto…</option>
          {sugestoes.length > 0 && (
            <optgroup label="Sugeridos">
              {sugestoes.map((a) => {
                const c = contexto(a.id);
                return (
                  <option key={a.id} value={a.id}>
                    {c ? `${c.plano.nome} · ${c.disciplina.nome} › ` : ''}
                    {a.nome}
                  </option>
                );
              })}
            </optgroup>
          )}
          {planosAtivos(dados.planos).map((p) => (
            <optgroup key={p.id} label={p.nome}>
              {dados.disciplinas
                .filter((d) => d.plano_id === p.id)
                .sort((a, b) => a.ordem - b.ordem)
                .flatMap((d) =>
                  dados.assuntos
                    .filter((a) => a.disciplina_id === d.id)
                    .sort((a, b) => a.ordem - b.ordem)
                    .map((a) => (
                      <option key={`${p.id}-${a.id}`} value={a.id}>
                        {d.nome} › {a.nome}
                      </option>
                    )),
                )}
            </optgroup>
          ))}
        </select>
        {alvo && plano && (
          <p className="pequeno">
            {plano.revisao
              ? `Conclui a ${rotuloRevisao(plano.revisao.tipo).toLowerCase()} com ${pct}% e mantém as próximas na agenda.`
              : plano.estudado
                ? 'Entra como prática comprovada no assunto. As revisões agendadas continuam como estão.'
                : 'Primeiro estudo do assunto: agenda as revisões de 48 horas, 1 semana, 2 meses e 6 meses.'}
            {comprovacoes(dados).get(alvo.assunto.id) ? ' O selo de comprovado passa a mostrar este resultado.' : ''}
          </p>
        )}
        <div className="acoes">
          <button disabled={!alvo} onClick={registrar}>
            Registrar no plano
          </button>
          <a className="botao secundario" href={href({ tela: 'hoje' })}>
            Agora não
          </a>
        </div>
      </section>
    </div>
  );
}
